/** Suppliers, purchase orders, goods received and what is owed for them. */
import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import { minus, positive, total } from '../finance/shared.js'
import { phone, text } from '../org/places.js'
import { money, once, reason, requestId } from '../sales/shared.js'
import { PLACE_NAME, PLACE_SCOPE, activeItem, moveStock, quantity, stockPlace, type Place } from './inventory.js'

const STATUSES = ['Draft', 'Ordered', 'Part received', 'Received', 'Cancelled'] as const, oncePerItem = (v: { itemId: string }[]) => new Set(v.map((l) => l.itemId)).size === v.length
const supplier = z.object({ name: text(120), contact: text(120), mobile: phone, email: z.union([z.literal(''), z.email()]).default(''), gstin: z.string().trim().max(20).default(''), category: z.string().trim().max(80).default(''), status: z.enum(['Active', 'Inactive']).default('Active') })
const payment = z.object({ amount: positive, ref: text(100), requestId })
const purchase = z.object({ supplierId: z.string().min(1), placeId: z.string().min(1), expectedOn: z.iso.date('Enter a date.'), emergency: z.boolean().default(false), reason: z.string().trim().max(500).default(''), lines: z.array(z.object({ itemId: z.string().min(1), qty: quantity, unitCost: money })).min(1, 'Add at least one item.').max(100).refine(oncePerItem, 'Add each item once.'), place: z.boolean().default(false), requestId })
const receipt = z.object({ lines: z.array(z.object({ itemId: z.string().min(1), qty: quantity })).min(1, 'Enter the quantity received.').max(100).refine(oncePerItem, 'Add each item once.'), supplierInvoice: text(60), note: z.string().trim().max(500).default(''), requestId })
const query = z.object({ ...page, status: z.enum(STATUSES).optional() }), listQuery = z.object(page)
interface Purchase { id: string; code: string; supplierId: string; placeId: string; cityId: string | null; status: (typeof STATUSES)[number]; lines: { itemId: string; name: string; qty: number; unitCost: number; received: number }[] }

const SUPPLIER = 'SELECT s.id, s.code, s.name, s.contact, s.mobile, s.email, s.gstin, s.category, s.payable, s.status'
const PURCHASE = `SELECT p.id, p.code, p.supplier_id AS "supplierId", s.name AS "supplierName", p.place_id AS "placeId", ${PLACE_NAME} AS "placeName", l.city_id AS "cityId", p.status, p.expected_on AS "expectedOn", p.emergency, p.reason, p.created_by AS "createdBy", p.created_at AS "createdAt", p.ordered_at AS "orderedAt",
  (SELECT json_agg(json_build_object('itemId', x.item_id, 'name', i.name, 'unit', i.unit, 'qty', x.qty, 'unitCost', x.unit_cost, 'received', x.received) ORDER BY i.name) FROM purchase_lines x JOIN items i ON i.id = x.item_id WHERE x.purchase_id = p.id) AS lines, (SELECT round(sum(x.qty * x.unit_cost), 2) FROM purchase_lines x WHERE x.purchase_id = p.id) AS total`
const FROM = `FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN locations l ON l.id = p.location_id WHERE ${PLACE_SCOPE}`

@Injectable()
export class PurchasingService {
  constructor(@Inject(Db) private readonly db: Db) {}
  suppliers = async (q: z.infer<typeof listQuery>) => paged(await this.db.many(`${SUPPLIER}, count(*) OVER () AS total_rows FROM suppliers s WHERE $1 = '' OR strpos(lower(s.code || ' ' || s.name || ' ' || s.contact), lower($1)) > 0 ORDER BY s.name LIMIT $2 OFFSET $3`, [q.q, q.limit, q.offset]))
  async supplier(id: string, sql: Sql = this.db) {
    const s = await sql.one<{ payable: number; code: string }>(`${SUPPLIER} FROM suppliers s WHERE s.id = $1`, [id])
    if (!s) throw new NotFoundException('Supplier not found.')
    return { ...s, payments: await sql.many('SELECT id, amount, ref, by, at FROM supplier_payments WHERE supplier_id = $1 ORDER BY at DESC, id LIMIT 200', [id]) }
  }
  saveSupplier(me: Me, s: z.infer<typeof supplier>, id?: string) {
    return this.db.tx(async (sql) => {
      const v = [s.name, s.contact, s.mobile, s.email, s.gstin, s.category, s.status], row = id
        ? await sql.one<{ id: string; code: string }>('UPDATE suppliers SET name = $1, contact = $2, mobile = $3, email = $4, gstin = $5, category = $6, status = $7 WHERE id = $8 RETURNING id, code', [...v, id])
        : await sql.one<{ id: string; code: string }>('INSERT INTO suppliers (name, contact, mobile, email, gstin, category, status) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, code', v)
      if (!row) throw new NotFoundException('Supplier not found.')
      await audit(sql, me, 'Stock', id ? 'Supplier updated' : 'Supplier added', row.code, { after: `${s.name}, ${s.status}` })
      return this.supplier(row.id, sql)
    })
  }
  /** Records a bank payment already made. No money is moved from here. */
  paySupplier(me: Me, id: string, p: z.infer<typeof payment>) {
    return this.db.tx(async (sql) => {
      await once(sql, me, p.requestId, async () => {
        await sql.many('SELECT id FROM suppliers WHERE id = $1 FOR UPDATE', [id])
        const s = await this.supplier(id, sql)
        rule(p.amount <= s.payable, `Only ₹${s.payable} is owed to this supplier.`)
        await sql.many('UPDATE suppliers SET payable = payable - $2 WHERE id = $1', [id, p.amount])
        await sql.many('INSERT INTO supplier_payments (supplier_id, amount, ref, by) VALUES ($1, $2, $3, $4)', [id, p.amount, p.ref, me.name])
        await audit(sql, me, 'Financial', 'Supplier paid', s.code, { before: `₹${s.payable} owed`, after: `₹${minus(s.payable, p.amount)} owed`, reason: p.ref })
        return id
      })
      return this.supplier(id, sql)
    })
  }

  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${PURCHASE}, count(*) OVER () AS total_rows ${FROM} AND ($4 = '' OR strpos(lower(p.code || ' ' || s.name), lower($4)) > 0) AND ($5::text IS NULL OR p.status = $5) ORDER BY p.created_at DESC, p.id LIMIT $6 OFFSET $7`, [...scopeOf(me), q.q, q.status ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db, lock = '') {
    const p = await sql.one<Purchase>(`${PURCHASE} ${FROM} AND p.id = $4 ${lock}`, [...scopeOf(me), id])
    if (!p) throw new NotFoundException('Purchase order not found.')
    return p
  }
  create(me: Me, p: z.infer<typeof purchase>) {
    return this.db.tx(async (sql) => this.get(me, await once(sql, me, p.requestId, async () => {
      const at = await stockPlace(sql, me, p.placeId)
      rule(at.type !== 'Spoke', 'Spokes request stock from their Hub. They do not purchase from suppliers.')
      rule(!p.emergency || (at.type === 'Hub' && p.reason), 'An emergency purchase is local: choose a Hub and enter the reason.')
      rule(await sql.one(`SELECT 1 FROM suppliers WHERE id = $1 AND status = 'Active'`, [p.supplierId]), 'Choose an active supplier.')
      for (const l of p.lines) await activeItem(sql, l.itemId)
      const row = (await sql.one<{ id: string; code: string }>(`INSERT INTO purchase_orders (supplier_id, place_id, status, expected_on, emergency, reason, created_by, ordered_at) VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $8 THEN now() END) RETURNING id, code`, [p.supplierId, p.placeId, p.place ? 'Ordered' : 'Draft', p.expectedOn, p.emergency, p.reason, me.name, p.place]))!
      for (const l of p.lines) await sql.many('INSERT INTO purchase_lines (purchase_id, item_id, qty, unit_cost) VALUES ($1, $2, $3, $4)', [row.id, l.itemId, l.qty, l.unitCost])
      await audit(sql, me, 'Stock', p.place ? 'Purchase order placed' : 'Purchase order drafted', row.code, { reason: p.reason, after: `₹${total(p.lines.map((l) => l.qty * l.unitCost))}`, cityId: at.cityId })
      return row.id
    }), sql))
  }
  private change(me: Me, id: string, work: (sql: Sql, p: Purchase, at: Place) => Promise<unknown>) {
    return this.db.tx(async (sql) => {
      const p = await this.get(me, id, sql, 'FOR UPDATE OF p')
      await work(sql, p, await stockPlace(sql, me, p.placeId))
      return this.get(me, id, sql)
    })
  }
  place = (me: Me, id: string) => this.change(me, id, async (sql, p) => {
    rule(p.status === 'Draft', 'This purchase order is already placed.')
    await sql.many(`UPDATE purchase_orders SET status = 'Ordered', ordered_at = now() WHERE id = $1`, [id])
    await audit(sql, me, 'Stock', 'Purchase order placed', p.code, { cityId: p.cityId })
  })
  /** What has already arrived stays in stock and is still owed. */
  cancel = (me: Me, id: string, why: string) => this.change(me, id, async (sql, p) => {
    rule(p.status !== 'Received' && p.status !== 'Cancelled', 'This purchase order is already finished.')
    await sql.many(`UPDATE purchase_orders SET status = 'Cancelled' WHERE id = $1`, [id])
    await audit(sql, me, 'Stock', p.status === 'Part received' ? 'Rest of purchase order cancelled' : 'Purchase order cancelled', p.code, { before: p.status, reason: why, cityId: p.cityId })
  })
  receive = (me: Me, id: string, r: z.infer<typeof receipt>) => this.change(me, id, async (sql, _, at) => {
    await once(sql, me, r.requestId, async () => {
      const p = await this.get(me, id, sql)
      rule(p.status === 'Ordered' || p.status === 'Part received', p.status === 'Draft' ? 'Place the order before receiving goods.' : 'Nothing more is expected on this order.')
      const amounts: number[] = []
      for (const l of [...r.lines].sort((a, b) => (a.itemId < b.itemId ? -1 : 1))) {
        const line = p.lines.find((x) => x.itemId === l.itemId)
        rule(line, 'One of these items is not on this order.')
        rule(l.qty <= minus(line.qty, line.received), `Only ${minus(line.qty, line.received)} of ${line.name} is still expected.`)
        await sql.many('UPDATE purchase_lines SET received = received + $3 WHERE purchase_id = $1 AND item_id = $2', [id, l.itemId, l.qty])
        await moveStock(sql, me, at, l.itemId, l.qty, 'Goods receipt', p.code, line.unitCost)
        amounts.push(l.qty * line.unitCost)
      }
      const amount = total(amounts), g = (await sql.one<{ id: string; code: string }>('INSERT INTO goods_receipts (purchase_id, supplier_invoice, lines, amount, note, received_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, code', [id, r.supplierInvoice, JSON.stringify(r.lines), amount, r.note, me.name]))!
      await sql.many(`UPDATE purchase_orders SET status = CASE WHEN EXISTS (SELECT 1 FROM purchase_lines WHERE purchase_id = $1 AND received < qty) THEN 'Part received' ELSE 'Received' END WHERE id = $1`, [id])
      await sql.many('UPDATE suppliers SET payable = payable + $2 WHERE id = $1', [p.supplierId, amount])
      await audit(sql, me, 'Stock', 'Goods received', g.code, { after: `₹${amount} on ${p.code}`, reason: r.supplierInvoice, cityId: p.cityId })
      return g.id
    })
  })
  receipts = async (me: Me, q: z.infer<typeof listQuery>) => paged(await this.db.many(`SELECT g.id, g.code, g.purchase_id AS "purchaseId", p.code AS "purchaseCode", s.name AS "supplierName", p.place_id AS "placeId", ${PLACE_NAME} AS "placeName", g.supplier_invoice AS "supplierInvoice", g.lines, g.amount, g.note, g.received_by AS "receivedBy", g.received_at AS "receivedAt", count(*) OVER () AS total_rows
    FROM goods_receipts g JOIN purchase_orders p ON p.id = g.purchase_id JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN locations l ON l.id = p.location_id WHERE ${PLACE_SCOPE} AND ($4 = '' OR strpos(lower(g.code || ' ' || p.code || ' ' || g.supplier_invoice || ' ' || s.name), lower($4)) > 0) ORDER BY g.received_at DESC, g.id LIMIT $5 OFFSET $6`, [...scopeOf(me), q.q, q.limit, q.offset]))
}

@Controller()
export class PurchasingController {
  constructor(@Inject(PurchasingService) private readonly purchasing: PurchasingService) {}
  @Can('Procurement', 'view') @Get('suppliers')
  suppliers(@Query(new Valid(listQuery)) q: z.infer<typeof listQuery>) { return this.purchasing.suppliers(q) }
  @Can('Procurement', 'view') @Get('suppliers/:id')
  supplier(@Param('id') id: string) { return this.purchasing.supplier(id) }
  @Can('Procurement', 'approve') @Post('suppliers')
  add(@CurrentUser() me: Me, @Body(new Valid(supplier)) b: z.infer<typeof supplier>) { return this.purchasing.saveSupplier(me, b) }
  @Can('Procurement', 'approve') @Put('suppliers/:id')
  edit(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(supplier)) b: z.infer<typeof supplier>) { return this.purchasing.saveSupplier(me, b, id) }
  @Can('Procurement', 'approve') @Post('suppliers/:id/payments')
  pay(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(payment)) b: z.infer<typeof payment>) { return this.purchasing.paySupplier(me, id, b) }
  @Can('Procurement', 'view') @Get('purchase-orders')
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.purchasing.list(me, q) }
  @Can('Procurement', 'view') @Get('purchase-orders/:id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.purchasing.get(me, id) }
  @Can('Procurement', 'create') @Post('purchase-orders')
  create(@CurrentUser() me: Me, @Body(new Valid(purchase)) b: z.infer<typeof purchase>) { return this.purchasing.create(me, b) }
  @Can('Procurement', 'edit') @Post('purchase-orders/:id/place') @HttpCode(200)
  place(@CurrentUser() me: Me, @Param('id') id: string) { return this.purchasing.place(me, id) }
  @Can('Procurement', 'edit') @Post('purchase-orders/:id/cancel') @HttpCode(200)
  cancel(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reason)) b: { reason: string }) { return this.purchasing.cancel(me, id, b.reason) }
  @Can('Procurement', 'edit') @Post('purchase-orders/:id/receive') @HttpCode(200)
  receive(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(receipt)) b: z.infer<typeof receipt>) { return this.purchasing.receive(me, id, b) }
  @Can('Procurement', 'view') @Get('goods-receipts')
  receipts(@CurrentUser() me: Me, @Query(new Valid(listQuery)) q: z.infer<typeof listQuery>) { return this.purchasing.receipts(me, q) }
}
