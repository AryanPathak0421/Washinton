/** Each change is a new version. The customer approves one exact version. */
import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { customerLink } from '../common/links.js'
import { inr, tellOrderCustomer, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { ORDER_SCOPE, OrdersService, type Order } from './orders.js'
import { GARMENT_TYPES, SERVICES, money, orderEvent } from './shared.js'

const STATUSES = ['Draft', 'Sent', 'Approved', 'Rejected', 'Superseded'] as const
const quotation = z.object({ orderId: z.string().min(1), lines: z.array(z.object({ garment: z.enum(GARMENT_TYPES), service: z.enum(SERVICES), qty: z.number().int().min(1).max(500), amount: money })).min(1, 'Add at least one line.').max(100), changeReason: z.string().trim().max(500).default('') })
const decision = z.object({ approved: z.boolean(), channel: z.enum(['Customer PWA', 'Secure WhatsApp link', 'Customer Care (verbal)']), note: z.string().trim().max(500).default('') })
const query = z.object({ ...page, status: z.enum(STATUSES).optional(), orderId: z.string().optional() })
interface Quotation { id: string; code: string; orderId: string; version: number; status: (typeof STATUSES)[number]; total: number }

const QUOTATION = `SELECT q.id, q.code, q.order_id AS "orderId", o.code AS "orderCode", o.customer_id AS "customerId", o.city_id AS "cityId", q.version, q.status, q.total, q.rider_estimate AS "riderEstimate", q.change_reason AS "changeReason", q.created_at AS "createdAt", q.sent_at AS "sentAt", q.decided_at AS "decidedAt", q.channel, q.recorded_by AS "recordedBy",
  (SELECT json_agg(json_build_object('garment', l.garment, 'service', l.service, 'qty', l.qty, 'amount', l.amount) ORDER BY l.position) FROM quotation_lines l WHERE l.quotation_id = q.id) AS lines`
const FROM = 'FROM quotations q JOIN orders o ON o.id = q.order_id'

@Injectable()
export class QuotationsService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(OrdersService) private readonly orders: OrdersService) {}
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${QUOTATION}, count(*) OVER () AS total_rows ${FROM} WHERE ${ORDER_SCOPE} AND ($4 = '' OR strpos(lower(q.code || ' ' || o.code), lower($4)) > 0) AND ($5::text IS NULL OR q.status = $5) AND ($6::text IS NULL OR q.order_id = $6) ORDER BY q.created_at DESC, q.id LIMIT $7 OFFSET $8`, [...scopeOf(me), q.q, q.status ?? null, q.orderId ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db) {
    const q = await sql.one<Quotation>(`${QUOTATION} ${FROM} WHERE ${ORDER_SCOPE} AND q.id = $4`, [...scopeOf(me), id])
    if (!q) throw new NotFoundException('Quotation not found.')
    return q
  }
  save(me: Me, input: z.infer<typeof quotation>) {
    return this.db.tx(async (sql) => {
      const o = await this.orders.lock(sql, me, input.orderId)
      rule(o.stage === 'Inspection' || o.stage === 'Awaiting Approval', 'Quotations are prepared after Hub inspection and before production.')
      const g = (await sql.one<{ ready: number; waiting: number }>(`SELECT count(*) FILTER (WHERE inspected) AS ready, count(*) FILTER (WHERE NOT inspected) AS waiting FROM garments WHERE order_id = $1 AND stage <> 'Held'`, [o.id]))!
      rule(!g.waiting, 'Finish inspecting every garment before quoting.')
      rule(g.ready, 'Every garment is on hold, so there is nothing to quote yet.')
      const qty = input.lines.reduce((s, l) => s + l.qty, 0), total = input.lines.reduce((s, l) => s + Math.round(l.amount * 100), 0) / 100
      rule(qty === g.ready, `The lines add up to ${qty}, but ${g.ready} garment${g.ready === 1 ? ' is' : 's are'} ready to quote.`)
      rule(total > 0, 'Enter the price.')
      const version = (await sql.one<{ v: number }>('SELECT COALESCE(max(version), 0) + 1 AS v FROM quotations WHERE order_id = $1', [o.id]))!.v
      rule(version === 1 || input.changeReason, 'Say what changed since the last version.')
      await sql.many(`UPDATE quotations SET status = 'Superseded' WHERE order_id = $1 AND status IN ('Draft', 'Sent')`, [o.id])
      const q = await sql.one<{ id: string }>(`INSERT INTO quotations (code, order_id, version, total, rider_estimate, change_reason) VALUES ($1, $2, $3, $4, (SELECT est_amount FROM pickups WHERE order_id = $2), $5) RETURNING id`, [`QT-${o.number}-V${version}`, o.id, version, total, input.changeReason])
      for (const [i, l] of input.lines.entries()) await sql.many('INSERT INTO quotation_lines (quotation_id, position, garment, service, qty, amount) VALUES ($1, $2, $3, $4, $5, $6)', [q!.id, i + 1, l.garment, l.service, l.qty, l.amount])
      return this.get(me, q!.id, sql)
    })
  }
  /** Locks the order first, then reads the quotation again, so that a decision always meets its latest state. */
  private change(me: Me, id: string, work: (sql: Sql, q: Quotation, o: Order) => Promise<void>) {
    return this.db.tx(async (sql) => {
      const o = await this.orders.lock(sql, me, (await this.get(me, id, sql)).orderId), q = await this.get(me, id, sql)
      rule(!o.closedAt, 'This order is closed.')
      await work(sql, q, o)
      return this.get(me, id, sql)
    })
  }
  send = (me: Me, id: string) => this.change(me, id, async (sql, q, o) => {
    rule(q.status === 'Draft', 'Only a draft can be sent.')
    rule(o.stage === 'Inspection' || o.stage === 'Awaiting Approval', 'Production has already started.')
    // An approval given to an earlier version does not cover this one.
    await sql.many(`UPDATE quotations SET status = 'Superseded' WHERE order_id = $1 AND status = 'Approved'`, [o.id])
    await sql.many(`UPDATE quotations SET status = 'Sent', sent_at = now() WHERE id = $1`, [id])
    await sql.many(`UPDATE orders SET stage = 'Awaiting Approval', amount = $2 WHERE id = $1`, [o.id, q.total])
    await sql.many(`UPDATE garments SET stage = 'Awaiting Approval', stage_since = now() WHERE order_id = $1 AND stage = 'Inspection'`, [o.id])
    await orderEvent(sql, me, o.id, 'Quotation sent', `Version ${q.version}`)
    await tellOrderCustomer(sql, 'Quotation sent', o.id, { amount: inr(q.total), link: customerLink('q', id) })
  })
  decide = (me: Me, id: string, d: z.infer<typeof decision>) => this.change(me, id, async (sql, q, o) => {
    rule(q.status === 'Sent', 'Only the version sent to the customer can be decided.')
    await sql.many('UPDATE quotations SET status = $2, decided_at = now(), channel = $3, recorded_by = $4 WHERE id = $1', [id, d.approved ? 'Approved' : 'Rejected', d.channel, me.name])
    if (d.approved) {
      // The promised date counts from the approval. A date that staff typed stays.
      await sql.many(`UPDATE orders SET due_at = open_day_after(hub_id, city_id, now(), c.promise_days), due_auto = true FROM company_settings c WHERE orders.id = $1 AND (due_at IS NULL OR due_auto) AND c.promise_days IS NOT NULL`, [o.id])
      await orderEvent(sql, me, o.id, 'Quotation approved', `Version ${q.version} via ${d.channel}`)
      await tellStaff(sql, me, 'Quotation approved', { roles: ['store', 'production'], cityId: o.cityId, locationId: o.hubId }, { order_id: o.code }, `/orders/${o.id}`)
    } else {
      await sql.many(`UPDATE orders SET stage = 'Returned Unprocessed', closed_at = now() WHERE id = $1`, [o.id])
      await orderEvent(sql, me, o.id, 'Quotation rejected. Garments return unprocessed at Washinton’s cost', d.note)
      await tellStaff(sql, me, 'Quotation rejected', { roles: ['store', 'care', 'manager'], cityId: o.cityId, locationId: o.hubId }, { order_id: o.code }, `/orders/${o.id}`)
    }
    await audit(sql, me, 'Order', `Quotation ${d.approved ? 'approved' : 'rejected'}`, q.code, { after: d.channel, reason: d.note, cityId: o.cityId })
  })
}

@Controller('quotations')
export class QuotationsController {
  constructor(@Inject(QuotationsService) private readonly quotations: QuotationsService) {}
  @Can('Quotations', 'view') @Get()
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.quotations.list(me, q) }
  @Can('Quotations', 'view') @Get(':id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.quotations.get(me, id) }
  @Can('Quotations', 'create') @Post()
  save(@CurrentUser() me: Me, @Body(new Valid(quotation)) b: z.infer<typeof quotation>) { return this.quotations.save(me, b) }
  @Can('Quotations', 'edit') @Post(':id/send') @HttpCode(200)
  send(@CurrentUser() me: Me, @Param('id') id: string) { return this.quotations.send(me, id) }
  @Can('Quotations', 'edit') @Post(':id/decide') @HttpCode(200)
  decide(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(decision)) b: z.infer<typeof decision>) { return this.quotations.decide(me, id, b) }
}
