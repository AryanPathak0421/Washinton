/** Items and stock at Central Stores, Hubs and Spokes. Every change of quantity goes through moveStock(). */
import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, atPlace, isCompanyWide, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { text } from '../org/places.js'
import { once, requestId } from '../sales/shared.js'

export const CENTRAL = 'central', CATEGORIES = ['Detergent', 'Chemical', 'Packaging', 'Consumable', 'Spare'] as const
const TYPES = ['Goods receipt', 'Transfer in', 'Transfer out', 'Consumption', 'Count correction', 'Damaged', 'Expired', 'Missing'] as const, REQUEST = ['Requested', 'Approved', 'Dispatched', 'Received', 'Rejected'] as const
const signed = z.number().min(-999_999).max(999_999).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use at most two decimals.')
export const quantity = signed.refine((v) => v > 0, 'Enter a quantity.')
const item = z.object({ name: text(80), category: z.enum(CATEGORIES), unit: text(20), status: z.enum(['Active', 'Inactive']).default('Active') })
/** A count correction can go up or down. Everything else takes stock away. */
const change = z.object({ itemId: z.string().min(1), placeId: z.string().min(1), type: z.enum(['Consumption', 'Count correction', 'Damaged', 'Expired', 'Missing']), qty: signed.refine((v) => v !== 0, 'Enter a quantity.'), reason: text(500), requestId })
  .refine((c) => c.type === 'Count correction' || c.qty > 0, { message: 'Enter the quantity as a positive number.', path: ['qty'] })
const minimum = z.object({ itemId: z.string().min(1), placeId: z.string().min(1), minQty: signed.refine((v) => v >= 0, 'Enter zero or more.') })
const request = z.object({ itemId: z.string().min(1), toId: z.string().min(1), qty: quantity, note: z.string().trim().max(500).default(''), requestId })
const decision = z.object({ approved: z.boolean(), note: z.string().trim().max(500).default('') }).refine((d) => d.approved || d.note, { message: 'Enter a reason for rejecting.', path: ['note'] })
const itemQuery = z.object({ ...page, category: z.enum(CATEGORIES).optional() }), stockQuery = z.object({ ...page, placeId: z.string().optional(), low: z.stringbool().optional() })
const moveQuery = z.object({ ...page, placeId: z.string().optional(), itemId: z.string().optional(), type: z.enum(TYPES).optional() }), requestQuery = z.object({ ...page, status: z.enum(REQUEST).optional() })
interface Request { id: string; code: string; itemId: string; itemName: string; qty: number; fromId: string; toId: string; cityId: string; status: (typeof REQUEST)[number]; unitCost: number }
export interface Place { id: string; name: string; type: 'Central' | 'Hub' | 'Spoke'; cityId: string | null }

const ITEM = 'SELECT i.id, i.code, i.name, i.category, i.unit, i.status'
/** For a table with location_id joined to locations l. Central Stores has no location, so only company-wide staff see it. */
export const PLACE_SCOPE = '($1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR l.id = $3)))'
export const PLACE_NAME = `COALESCE(l.name, 'Central Stores')`
const REQUESTS = `SELECT r.id, r.code, r.item_id AS "itemId", i.name AS "itemName", i.unit, r.qty, r.from_id AS "fromId", COALESCE(f.name, 'Central Stores') AS "fromName", r.to_id AS "toId", l.name AS "toName", l.city_id AS "cityId", r.status, r.unit_cost AS "unitCost", r.requested_by AS "requestedBy", r.requested_at AS "requestedAt", r.dispatched_at AS "dispatchedAt", r.received_at AS "receivedAt", r.note, r.decision_note AS "decisionNote"`
const REQUESTS_FROM = 'FROM stock_requests r JOIN items i ON i.id = r.item_id JOIN locations l ON l.id = r.to_id LEFT JOIN locations f ON f.id = r.from_location_id WHERE ($1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR $3 IN (r.from_id, r.to_id))))'

/** The place, if this person may work with its stock. */
export async function stockPlace(sql: Sql, me: Me, id: string): Promise<Place> {
  if (id === CENTRAL) {
    if (!isCompanyWide(me)) throw new ForbiddenException('Central Stores is managed by the Owner.')
    return { id, name: 'Central Stores', type: 'Central', cityId: null }
  }
  const l = await sql.one<Place & { cityId: string }>('SELECT id, name, type, city_id AS "cityId" FROM locations WHERE id = $1', [id])
  rule(l, 'Choose a stock location.')
  atPlace(me, l.cityId, l.id)
  return l
}
export async function activeItem(sql: Sql, id: string, spoke = false) {
  const i = await sql.one<{ name: string; category: string; status: string }>('SELECT name, category, status FROM items WHERE id = $1', [id])
  rule(i, 'Choose an item.')
  rule(i.status === 'Active', `${i.name} is no longer used.`)
  rule(!spoke || ['Packaging', 'Consumable'].includes(i.category), 'Spokes only collect, so they stock packaging and consumables only.')
  return i
}
/**
 * Changes the quantity, updates the average cost when stock comes in at a price, and writes the movement.
 * With several items, call it in item id order so that two people cannot block each other.
 */
export async function moveStock(sql: Sql, me: Me, place: Pick<Place, 'id' | 'name' | 'cityId'>, itemId: string, qty: number, type: (typeof TYPES)[number], reason: string, cost?: number) {
  await sql.many(`INSERT INTO stock (item_id, place_id, unit_cost) VALUES ($1, $2, COALESCE((SELECT unit_cost FROM stock WHERE item_id = $1 ORDER BY place_id <> 'central' LIMIT 1), 0)) ON CONFLICT DO NOTHING`, [itemId, place.id])
  const s = (await sql.one<{ qty: number; minQty: number; name: string; unit: string }>('SELECT s.qty, s.min_qty AS "minQty", i.name, i.unit FROM stock s JOIN items i ON i.id = s.item_id WHERE s.item_id = $1 AND s.place_id = $2 FOR UPDATE OF s', [itemId, place.id]))!
  rule(s.qty * 100 + Math.round(qty * 100) >= 0, `Only ${s.qty} ${s.unit} of ${s.name} in stock at ${place.name}. Stock cannot go below zero.`)
  const now = (await sql.one<{ qty: number; unitCost: number }>(`UPDATE stock SET qty = qty + $3::numeric, unit_cost = CASE WHEN $4::numeric IS NULL OR $3::numeric < 0 THEN unit_cost ELSE (qty * unit_cost + $3::numeric * $4::numeric) / (qty + $3::numeric) END WHERE item_id = $1 AND place_id = $2 RETURNING qty, unit_cost AS "unitCost"`, [itemId, place.id, qty, cost ?? null]))!
  await sql.many('INSERT INTO stock_movements (item_id, place_id, type, qty, unit_cost, reason, by) VALUES ($1, $2, $3, $4, $5, $6, $7)', [itemId, place.id, type, qty, cost ?? now.unitCost, reason, me.name])
  // Only when it crosses the line, not on every use after that.
  if (s.minQty > 0 && s.qty > s.minQty && now.qty <= s.minQty) await tellStaff(sql, me, 'Low stock', { roles: [place.cityId ? 'manager' : 'owner'], cityId: place.cityId }, { item: s.name, location: place.name }, '/inventory/stock')
  return { before: s.qty, after: now.qty, unitCost: now.unitCost }
}

@Injectable()
export class InventoryService {
  constructor(@Inject(Db) private readonly db: Db) {}
  items = async (q: z.infer<typeof itemQuery>) => paged(await this.db.many(`${ITEM}, count(*) OVER () AS total_rows FROM items i WHERE ($1 = '' OR strpos(lower(i.code || ' ' || i.name), lower($1)) > 0) AND ($2::text IS NULL OR i.category = $2) ORDER BY i.name LIMIT $3 OFFSET $4`, [q.q, q.category ?? null, q.limit, q.offset]))
  saveItem(me: Me, i: z.infer<typeof item>, id?: string) {
    return this.db.tx(async (sql) => {
      const v = [i.name, i.category, i.unit, i.status], row = id
        ? await sql.one<{ id: string; code: string }>('UPDATE items SET name = $1, category = $2, unit = $3, status = $4 WHERE id = $5 RETURNING id, code', [...v, id])
        : await sql.one<{ id: string; code: string }>('INSERT INTO items (name, category, unit, status) VALUES ($1, $2, $3, $4) RETURNING id, code', v)
      if (!row) throw new NotFoundException('Item not found.')
      await audit(sql, me, 'Stock', id ? 'Item updated' : 'Item added', row.code, { after: v.join(', ') })
      return sql.one(`${ITEM} FROM items i WHERE i.id = $1`, [row.id])
    })
  }
  stock = async (me: Me, q: z.infer<typeof stockQuery>) => paged(await this.db.many(`SELECT s.item_id AS "itemId", i.code, i.name, i.category, i.unit, s.place_id AS "placeId", ${PLACE_NAME} AS "placeName", l.city_id AS "cityId", s.qty, s.min_qty AS "minQty", s.unit_cost AS "unitCost", round(s.qty * s.unit_cost, 2) AS value, s.min_qty > 0 AND s.qty <= s.min_qty AS low, count(*) OVER () AS total_rows
    FROM stock s JOIN items i ON i.id = s.item_id LEFT JOIN locations l ON l.id = s.location_id WHERE ${PLACE_SCOPE} AND ($4 = '' OR strpos(lower(i.code || ' ' || i.name), lower($4)) > 0) AND ($5::text IS NULL OR s.place_id = $5) AND ($6::boolean IS NULL OR (s.min_qty > 0 AND s.qty <= s.min_qty) = $6) ORDER BY i.name, l.name NULLS FIRST LIMIT $7 OFFSET $8`, [...scopeOf(me), q.q, q.placeId ?? null, q.low ?? null, q.limit, q.offset]))
  movements = async (me: Me, q: z.infer<typeof moveQuery>) => paged(await this.db.many(`SELECT m.id, m.code, m.item_id AS "itemId", i.name AS "itemName", i.unit, m.place_id AS "placeId", ${PLACE_NAME} AS "placeName", m.type, m.qty, m.reason, m.by, m.at, count(*) OVER () AS total_rows FROM stock_movements m JOIN items i ON i.id = m.item_id LEFT JOIN locations l ON l.id = m.location_id
    WHERE ${PLACE_SCOPE} AND ($4 = '' OR strpos(lower(m.code || ' ' || i.name || ' ' || m.reason), lower($4)) > 0) AND ($5::text IS NULL OR m.place_id = $5) AND ($6::text IS NULL OR m.item_id = $6) AND ($7::text IS NULL OR m.type = $7) ORDER BY m.id DESC LIMIT $8 OFFSET $9`, [...scopeOf(me), q.q, q.placeId ?? null, q.itemId ?? null, q.type ?? null, q.limit, q.offset]))
  private balance = (sql: Sql, itemId: string, placeId: string) => sql.one('SELECT item_id AS "itemId", place_id AS "placeId", qty, min_qty AS "minQty", unit_cost AS "unitCost" FROM stock WHERE item_id = $1 AND place_id = $2', [itemId, placeId])
  adjust(me: Me, c: z.infer<typeof change>) {
    return this.db.tx(async (sql) => {
      const place = await stockPlace(sql, me, c.placeId)
      await once(sql, me, c.requestId, async () => {
        const i = await sql.one<{ code: string }>('SELECT code FROM items WHERE id = $1', [c.itemId])
        rule(i, 'Choose an item.')
        const m = await moveStock(sql, me, place, c.itemId, c.type === 'Count correction' ? c.qty : -c.qty, c.type, c.reason)
        await audit(sql, me, 'Stock', c.type === 'Consumption' ? 'Consumption recorded' : 'Stock adjusted', `${i.code} at ${place.name}`, { before: String(m.before), after: String(m.after), reason: `${c.type}: ${c.reason}`, cityId: place.cityId })
        return c.itemId
      })
      return this.balance(sql, c.itemId, c.placeId)
    })
  }
  setMinimum(me: Me, m: z.infer<typeof minimum>) {
    return this.db.tx(async (sql) => {
      const place = await stockPlace(sql, me, m.placeId), i = await activeItem(sql, m.itemId, place.type === 'Spoke')
      const old = await sql.one<{ minQty: number }>('SELECT min_qty AS "minQty" FROM stock WHERE item_id = $1 AND place_id = $2 FOR UPDATE', [m.itemId, m.placeId])
      await sql.many('INSERT INTO stock (item_id, place_id, min_qty) VALUES ($1, $2, $3) ON CONFLICT (item_id, place_id) DO UPDATE SET min_qty = excluded.min_qty', [m.itemId, m.placeId, m.minQty])
      await audit(sql, me, 'Stock', 'Minimum stock changed', `${i.name} at ${place.name}`, { before: String(old?.minQty ?? 0), after: String(m.minQty), cityId: place.cityId })
      return this.balance(sql, m.itemId, m.placeId)
    })
  }

  requests = async (me: Me, q: z.infer<typeof requestQuery>) => paged(await this.db.many(`${REQUESTS}, count(*) OVER () AS total_rows ${REQUESTS_FROM} AND ($4 = '' OR strpos(lower(r.code || ' ' || i.name || ' ' || l.name), lower($4)) > 0) AND ($5::text IS NULL OR r.status = $5) ORDER BY r.requested_at DESC, r.id LIMIT $6 OFFSET $7`, [...scopeOf(me), q.q, q.status ?? null, q.limit, q.offset]))
  private async request(me: Me, id: string, sql: Sql, lock = '') {
    const r = await sql.one<Request>(`${REQUESTS} ${REQUESTS_FROM} AND r.id = $4 ${lock}`, [...scopeOf(me), id])
    if (!r) throw new NotFoundException('Stock request not found.')
    return r
  }
  ask(me: Me, r: z.infer<typeof request>) {
    return this.db.tx(async (sql) => this.request(me, await once(sql, me, r.requestId, async () => {
      const to = await stockPlace(sql, me, r.toId)
      rule(to.type !== 'Central', 'Central Stores buys from suppliers. Create a purchase order.')
      const i = await activeItem(sql, r.itemId, to.type === 'Spoke')
      const from = to.type === 'Hub' ? CENTRAL : (await sql.one<{ id: string }>(`SELECT id FROM locations WHERE city_id = $1 AND type = 'Hub'`, [to.cityId]))!.id
      const row = (await sql.one<{ id: string; code: string }>(`INSERT INTO stock_requests (code, item_id, qty, from_id, to_id, requested_by, note) VALUES ($1 || lpad(nextval('stock_request_no_seq')::text, 4, '0'), $2, $3, $4, $5, $6, $7) RETURNING id, code`, [to.type === 'Spoke' ? 'SR-' : 'ST-', r.itemId, r.qty, from, to.id, me.name, r.note]))!
      await tellStaff(sql, me, 'Approval required', { roles: [from === CENTRAL ? 'owner' : 'manager'], cityId: to.cityId }, { item: `Stock request ${row.code} (${i.name}) from ${to.name}` }, '/inventory/transfers')
      return row.id
    }), sql))
  }
  /** The supplying side approves and sends; the receiving side confirms. */
  private step(me: Me, id: string, from: Request['status'], side: 'fromId' | 'toId', refuse: string, work: (sql: Sql, r: Request, place: Place) => Promise<unknown>) {
    return this.db.tx(async (sql) => {
      const r = await this.request(me, id, sql, 'FOR UPDATE OF r'), place = await stockPlace(sql, me, r[side])
      rule(r.status === from, refuse)
      await work(sql, r, place)
      return this.request(me, id, sql)
    })
  }
  decide = (me: Me, id: string, d: z.infer<typeof decision>) => this.step(me, id, 'Requested', 'fromId', 'This request is already decided.', async (sql, r) => {
    await sql.many('UPDATE stock_requests SET status = $2, decision_note = $3 WHERE id = $1', [id, d.approved ? 'Approved' : 'Rejected', d.note])
    await audit(sql, me, 'Stock', `Stock request ${d.approved ? 'approved' : 'rejected'}`, r.code, { reason: d.note, cityId: r.cityId })
  })
  dispatch = (me: Me, id: string) => this.step(me, id, 'Approved', 'fromId', 'Only an approved request can be sent.', async (sql, r, place) => {
    const { unitCost } = await moveStock(sql, me, place, r.itemId, -r.qty, 'Transfer out', r.code)
    await sql.many(`UPDATE stock_requests SET status = 'Dispatched', dispatched_at = now(), unit_cost = $2 WHERE id = $1`, [id, unitCost])
  })
  receive = (me: Me, id: string) => this.step(me, id, 'Dispatched', 'toId', 'Only stock on the way can be received.', async (sql, r, place) => {
    await moveStock(sql, me, place, r.itemId, r.qty, 'Transfer in', r.code, r.unitCost)
    await sql.many(`UPDATE stock_requests SET status = 'Received', received_at = now() WHERE id = $1`, [id])
  })
}

@Controller()
export class InventoryController {
  constructor(@Inject(InventoryService) private readonly inventory: InventoryService) {}
  @Can('Inventory', 'view') @Get('items')
  items(@Query(new Valid(itemQuery)) q: z.infer<typeof itemQuery>) { return this.inventory.items(q) }
  @Can('Inventory', 'approve') @Post('items')
  addItem(@CurrentUser() me: Me, @Body(new Valid(item)) b: z.infer<typeof item>) { return this.inventory.saveItem(me, b) }
  @Can('Inventory', 'approve') @Put('items/:id')
  editItem(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(item)) b: z.infer<typeof item>) { return this.inventory.saveItem(me, b, id) }
  @Can('Inventory', 'view') @Get('stock')
  stock(@CurrentUser() me: Me, @Query(new Valid(stockQuery)) q: z.infer<typeof stockQuery>) { return this.inventory.stock(me, q) }
  @Can('Inventory', 'approve') @Put('stock/minimum')
  minimum(@CurrentUser() me: Me, @Body(new Valid(minimum)) b: z.infer<typeof minimum>) { return this.inventory.setMinimum(me, b) }
  @Can('Inventory', 'create') @Post('stock/adjustments')
  adjust(@CurrentUser() me: Me, @Body(new Valid(change)) b: z.infer<typeof change>) { return this.inventory.adjust(me, b) }
  @Can('Inventory', 'view') @Get('stock/movements')
  movements(@CurrentUser() me: Me, @Query(new Valid(moveQuery)) q: z.infer<typeof moveQuery>) { return this.inventory.movements(me, q) }
  @Can('Inventory', 'view') @Get('stock/requests')
  requests(@CurrentUser() me: Me, @Query(new Valid(requestQuery)) q: z.infer<typeof requestQuery>) { return this.inventory.requests(me, q) }
  @Can('Inventory', 'create') @Post('stock/requests')
  ask(@CurrentUser() me: Me, @Body(new Valid(request)) b: z.infer<typeof request>) { return this.inventory.ask(me, b) }
  @Can('Inventory', 'approve') @Post('stock/requests/:id/decide') @HttpCode(200)
  decide(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(decision)) b: z.infer<typeof decision>) { return this.inventory.decide(me, id, b) }
  @Can('Inventory', 'edit') @Post('stock/requests/:id/dispatch') @HttpCode(200)
  dispatch(@CurrentUser() me: Me, @Param('id') id: string) { return this.inventory.dispatch(me, id) }
  @Can('Inventory', 'create') @Post('stock/requests/:id/receive') @HttpCode(200)
  receive(@CurrentUser() me: Me, @Param('id') id: string) { return this.inventory.receive(me, id) }
}
