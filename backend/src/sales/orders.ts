import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, atPlace, isManager, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { tellRider, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { TIMELINE, once, orderEvent, reason, requestId, servedAddress, services, weight, when } from './shared.js'

export const ORDER_STAGES = ['Received at Spoke', 'In Transit to Hub', 'Inspection', 'Awaiting Approval', 'In Production', 'Quality Control', 'Packing', 'Ready', 'Out for Delivery', 'Delivered', 'Returned Unprocessed', 'Cancelled'] as const
export type OrderStage = (typeof ORDER_STAGES)[number]
export const PRODUCTION_STARTED: OrderStage[] = ['In Production', 'Quality Control', 'Packing', 'Ready', 'Out for Delivery', 'Delivered']
const FULFILMENTS = ['Home Delivery', 'Hub Collection', 'Spoke Collection'] as const
const walkIn = z.object({
  customerId: z.string().min(1), locationId: z.string().min(1), services, garmentCount: z.number().int().min(1).max(500), bagCount: z.number().int().min(1).max(100), weightKg: weight,
  /** Set for home delivery. Leave empty when the customer will collect from the same place. */
  deliveryAddressId: z.string().min(1).nullable().default(null), dueAt: when.nullable().default(null), requestId,
})
const fulfilmentChange = z.object({ fulfilment: z.enum(FULFILMENTS), destinationId: z.string().min(1).nullable().default(null), customerConfirmed: z.literal(true, { error: 'Record the customer’s confirmation first.' }) })
const query = z.object({ ...page, stage: z.enum(ORDER_STAGES).optional(), customerId: z.string().optional(), open: z.stringbool().optional() })
type WalkIn = z.infer<typeof walkIn>
export interface Order { id: string; number: number; code: string; customerId: string; cityId: string; hubId: string; receivingLocationId: string; locationId: string; intake: string; fulfilment: (typeof FULFILMENTS)[number]; destinationId: string; stage: OrderStage; services: string[]; closedAt: Date | null; locality: string; pin: string }

const ORDER = `SELECT o.id, o.number, o.code, o.customer_id AS "customerId", o.city_id AS "cityId", o.hub_id AS "hubId", o.receiving_location_id AS "receivingLocationId", o.location_id AS "locationId", (SELECT p.id FROM pickups p WHERE p.order_id = o.id) AS "pickupId", o.intake, o.fulfilment, COALESCE(o.delivery_address_id, o.collection_location_id) AS "destinationId",
  o.stage, o.services, o.garment_count AS "garmentCount", o.bag_count AS "bagCount", o.weight_kg AS "weightKg", o.amount, o.paid, o.created_at AS "createdAt", o.due_at AS "dueAt", o.closed_at AS "closedAt", o.locality, o.pin, o.cancel_request AS "cancelRequest", o.linked_order_id AS "linkedOrderId", EXISTS (SELECT 1 FROM quotations q WHERE q.order_id = o.id AND q.status = 'Approved') AS approved,
  (SELECT json_build_object('id', v.id, 'code', v.code, 'kind', v.kind) FROM invoice_orders x JOIN invoices v ON v.id = x.invoice_id WHERE x.order_id = o.id) AS invoice,
  (SELECT json_build_object('id', c.id, 'name', c.name, 'mobile', c.mobile) FROM customers c WHERE c.id = o.customer_id) AS customer`
/** A location sees the orders it processes, received, holds, or will hand to the customer. */
export const ORDER_SCOPE = '($1::boolean OR (o.city_id = $2 AND ($3::text IS NULL OR $3 IN (o.hub_id, o.receiving_location_id, o.collection_location_id, o.location_id))))'

/** Retail orders are fully paid before the garments leave. B2B follows its credit terms. */
export async function releaseCheck(sql: Sql, orderId: string) {
  const o = (await sql.one<{ type: string; due: number }>('SELECT c.type, greatest(0, o.amount - o.paid) AS due FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1', [orderId]))!
  return { ok: o.type === 'B2B' || o.due === 0, due: o.due, message: o.due === 0 ? 'Fully paid.' : o.type === 'B2B' ? 'Released on B2B credit terms.' : `₹${o.due} is still due. Retail orders are fully paid before release.` }
}
export const noOpenTransfer = async (sql: Sql, orderId: string) => rule(!(await sql.one('SELECT 1 FROM transfer_orders WHERE order_id = $1 AND open', [orderId])), 'This order is in a transfer. Complete or cancel the transfer first.')
/** A retail order gets its draft invoice when it is Ready. B2B orders are invoiced together later. */
export const ensureInvoice = (sql: Sql, orderId: string) => sql.many(`WITH v AS (INSERT INTO invoices (kind, customer_id, city_id, location_id, taxable) SELECT 'Retail', o.customer_id, o.city_id, o.hub_id, o.amount FROM orders o JOIN customers c ON c.id = o.customer_id
  WHERE o.id = $1 AND c.type = 'Retail' AND NOT EXISTS (SELECT 1 FROM invoice_orders x WHERE x.order_id = o.id) RETURNING id, taxable) INSERT INTO invoice_orders (invoice_id, order_id, amount) SELECT id, $1, taxable FROM v`, [orderId])
/** A Ready order for home delivery always has exactly one delivery record. */
export const ensureDelivery = (sql: Sql, orderId: string) => sql.many(`INSERT INTO deliveries (code, order_id) SELECT 'DL-' || number, id FROM orders WHERE id = $1 AND stage = 'Ready' AND fulfilment = 'Home Delivery'
  ON CONFLICT (order_id) DO UPDATE SET status = 'To schedule', rider_id = NULL, scheduled_at = NULL WHERE deliveries.status = 'Cancelled'`, [orderId])

export interface NewOrder { customerId: string; cityId: string; locationId: string; intake: 'Home Pickup' | 'Hub Walk-in' | 'Spoke Walk-in'; fulfilment: Order['fulfilment']; destinationId: string; services: string[]; garmentCount: number; bagCount: number; weightKg: number; locality: string; pin: string; dueAt?: string | null; linkedOrderId?: string }

@Injectable()
export class OrdersService {
  constructor(@Inject(Db) private readonly db: Db) {}
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${ORDER}, count(*) OVER () AS total_rows FROM orders o WHERE ${ORDER_SCOPE} AND ($4 = '' OR strpos(lower(o.code), lower($4)) > 0 OR EXISTS (SELECT 1 FROM customers c WHERE c.id = o.customer_id AND strpos(lower(c.name || ' ' || c.mobile_key), lower($4)) > 0))
    AND ($5::text IS NULL OR o.stage = $5) AND ($6::text IS NULL OR o.customer_id = $6) AND ($7::boolean IS NULL OR (o.closed_at IS NULL) = $7) ORDER BY o.number DESC LIMIT $8 OFFSET $9`, [...scopeOf(me), q.q, q.stage ?? null, q.customerId ?? null, q.open ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db) {
    const o = await sql.one<Order>(`${ORDER}, ${TIMELINE('order_id', 'o.id')} AS timeline FROM orders o WHERE ${ORDER_SCOPE} AND o.id = $4`, [...scopeOf(me), id])
    if (!o) throw new NotFoundException('Order not found.')
    return { ...o, release: await releaseCheck(sql, id) }
  }
  /** Every change to an order, its garments or its quotations starts with this lock, so they happen one at a time. */
  async lock(sql: Sql, me: Me, id: string) {
    const o = await sql.one<Order>(`${ORDER} FROM orders o WHERE ${ORDER_SCOPE} AND o.id = $4 FOR UPDATE OF o`, [...scopeOf(me), id])
    if (!o) throw new NotFoundException('Order not found.')
    return o
  }

  /** Creates the order and one blank garment record per garment, to be filled in at the Hub inspection. */
  async insert(sql: Sql, me: Me, n: NewOrder) {
    const home = n.fulfilment === 'Home Delivery', atSpoke = n.intake === 'Spoke Walk-in'
    const o = (await sql.one<{ id: string; hubId: string }>(`WITH next AS (SELECT nextval('order_no_seq')::int AS n)
      INSERT INTO orders (number, code, customer_id, city_id, hub_id, receiving_location_id, location_id, intake, fulfilment, delivery_address_id, collection_location_id, stage, services, garment_count, bag_count, weight_kg, locality, pin, due_at, linked_order_id)
      SELECT next.n, 'WL-' || c.code || '-' || next.n, $1, c.id, h.id, $3, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16 FROM next, cities c JOIN locations h ON h.city_id = c.id AND h.type = 'Hub' WHERE c.id = $2 RETURNING id, hub_id AS "hubId"`,
    [n.customerId, n.cityId, n.locationId, n.intake, n.fulfilment, home ? n.destinationId : null, home ? null : n.destinationId, atSpoke ? 'Received at Spoke' : 'Inspection', n.services, n.garmentCount, n.bagCount, n.weightKg, n.locality, n.pin, n.dueAt ?? null, n.linkedOrderId ?? null]))!
    await orderEvent(sql, me, o.id, atSpoke ? 'Received at Spoke' : 'Received at Hub')
    return o.id
  }
  /** Adds blank garments numbered from..to. Their weight is an average until each one is weighed. */
  addGarments = (sql: Sql, orderId: string, from: number, to: number) => sql.many(`INSERT INTO garments (order_id, number, hub_id, city_id, service, weight_kg) SELECT o.id, n, o.hub_id, o.city_id, o.services[1 + (n - 1) % cardinality(o.services)], greatest(0.01, round(o.weight_kg / o.garment_count, 2)) FROM orders o, generate_series($2::int, $3::int) n WHERE o.id = $1`, [orderId, from, to])

  walkIn(me: Me, w: WalkIn) {
    return this.db.tx(async (sql) => {
      const id = await once(sql, me, w.requestId, async () => {
        const l = await sql.one<{ id: string; name: string; type: string; cityId: string; status: string; locality: string; pin: string }>('SELECT id, name, type, city_id AS "cityId", status, locality, pin FROM locations WHERE id = $1', [w.locationId])
        rule(l?.status === 'Active', 'Choose an active Hub or Spoke.')
        atPlace(me, l.cityId, l.id)
        rule(await sql.one('SELECT 1 FROM customers WHERE id = $1', [w.customerId]), 'Choose a customer.')
        const address = w.deliveryAddressId ? await servedAddress(sql, w.customerId, w.deliveryAddressId) : undefined
        rule(!address || address.cityId === l.cityId, 'The delivery address is in a different city. Choose an address in this city.')
        const hub = l.type === 'Hub'
        const orderId = await this.insert(sql, me, { customerId: w.customerId, cityId: l.cityId, locationId: l.id, intake: hub ? 'Hub Walk-in' : 'Spoke Walk-in', fulfilment: address ? 'Home Delivery' : hub ? 'Hub Collection' : 'Spoke Collection', destinationId: address?.addressId ?? l.id, services: w.services, garmentCount: w.garmentCount, bagCount: w.bagCount, weightKg: w.weightKg, locality: address?.locality ?? l.locality, pin: address?.pin ?? l.pin, dueAt: w.dueAt })
        await this.addGarments(sql, orderId, 1, w.garmentCount)
        await sql.many('INSERT INTO bags (customer_id, order_id, city_id, location_id, physical_bags, weight_kg, status, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [w.customerId, orderId, l.cityId, l.id, w.bagCount, w.weightKg, hub ? 'Received at Hub' : 'At Spoke', me.name])
        return orderId
      })
      return this.get(me, id, sql)
    })
  }
  changeFulfilment(me: Me, id: string, c: z.infer<typeof fulfilmentChange>) {
    return this.db.tx(async (sql) => {
      const o = await this.lock(sql, me, id)
      rule(!o.closedAt, 'This order is closed.')
      if (me.customerId) {
        rule(o.stage !== 'Out for Delivery', 'Your order is already on the way. Please call us.')
        rule(!(await sql.one('SELECT 1 FROM transfer_orders WHERE order_id = $1 AND open', [id])), 'Your clothes are moving between our stores now. Try again later, or call us.')
      }
      if (o.stage === 'Out for Delivery' && !isManager(me)) throw new ForbiddenException('The order is already dispatched. A manager must approve this change.')
      await noOpenTransfer(sql, id)
      const rider = me.customerId && (await sql.one<{ id: string }>(`SELECT rider_id AS id FROM deliveries WHERE order_id = $1 AND status = 'Scheduled'`, [id]))?.id
      let address: string | null = null, collection: string | null = null, area = { locality: o.locality, pin: o.pin }
      if (c.fulfilment === 'Home Delivery') {
        const a = await servedAddress(sql, o.customerId, c.destinationId)
        rule(a.cityId === o.cityId, 'The delivery address is in a different city.')
        address = a.addressId; area = a
      } else if (c.fulfilment === 'Hub Collection') collection = o.hubId
      else {
        rule(await sql.one(`SELECT 1 FROM locations WHERE id = $1 AND city_id = $2 AND type = 'Spoke' AND status = 'Active'`, [c.destinationId, o.cityId]), 'Choose an active Spoke in this city.')
        collection = c.destinationId
      }
      await sql.many('UPDATE orders SET fulfilment = $2, delivery_address_id = $3, collection_location_id = $4, locality = $5, pin = $6 WHERE id = $1', [id, c.fulfilment, address, collection, area.locality, area.pin])
      if (address) await ensureDelivery(sql, id)
      else {
        await sql.many(`UPDATE deliveries SET status = 'Cancelled', otp = NULL WHERE order_id = $1`, [id])
        await sql.many(`UPDATE orders SET stage = 'Ready' WHERE id = $1 AND stage = 'Out for Delivery'`, [id])
      }
      if (me.customerId) {
        const vars = { order_id: o.code, destination: c.fulfilment === 'Home Delivery' ? `home delivery in ${area.locality}` : (await sql.one<{ name: string }>('SELECT name FROM locations WHERE id = $1', [collection]))!.name }
        await tellStaff(sql, me, 'Delivery choice changed', { roles: ['manager', 'store'], cityId: o.cityId, locationId: o.hubId }, vars, `/orders/${id}`)
        if (rider) await tellRider(sql, me, 'Delivery choice changed', rider, o.cityId, vars, '/')
      }
      await orderEvent(sql, me, id, 'Fulfilment changed', `${o.fulfilment} to ${c.fulfilment}`)
      await audit(sql, me, 'Order', 'Fulfilment changed', o.code, { before: o.fulfilment, after: c.fulfilment, reason: 'Customer confirmed', cityId: o.cityId })
      // Read without the place limit: the order may just have moved to another Spoke.
      return sql.one(`${ORDER}, ${TIMELINE('order_id', 'o.id')} AS timeline FROM orders o WHERE o.id = $1`, [id])
    })
  }
  /** Once a garment is in production the order cannot be cancelled. The request is recorded either way. */
  cancel(me: Me, id: string, why: string) {
    return this.db.tx(async (sql) => {
      const o = await this.lock(sql, me, id)
      rule(!o.closedAt, 'This order is closed.')
      await noOpenTransfer(sql, id)
      const locked = PRODUCTION_STARTED.includes(o.stage)
      if (locked) await sql.many('UPDATE orders SET cancel_request = $2 WHERE id = $1', [id, `${why} Declined: garments already in production.`])
      else {
        await sql.many(`UPDATE orders SET cancel_request = $2, stage = 'Cancelled', closed_at = now() WHERE id = $1`, [id, why])
        await sql.many(`UPDATE quotations SET status = 'Superseded' WHERE order_id = $1 AND status IN ('Draft', 'Sent')`, [id])
      }
      await orderEvent(sql, me, id, locked ? 'Cancellation declined' : 'Order cancelled', why)
      await audit(sql, me, 'Order', locked ? 'Cancellation declined' : 'Order cancelled', o.code, { reason: why, cityId: o.cityId })
      return { cancelled: !locked, order: await this.get(me, id, sql) }
    })
  }
}

@Controller('orders')
export class OrdersController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}
  @Can('Orders', 'view') @Get()
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.orders.list(me, q) }
  @Can('Orders', 'view') @Get(':id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.orders.get(me, id) }
  @Can('Orders', 'create') @Post('walk-in')
  walkIn(@CurrentUser() me: Me, @Body(new Valid(walkIn)) b: WalkIn) { return this.orders.walkIn(me, b) }
  @Can('Orders', 'edit') @Post(':id/fulfilment') @HttpCode(200)
  fulfilment(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(fulfilmentChange)) b: z.infer<typeof fulfilmentChange>) { return this.orders.changeFulfilment(me, id, b) }
  @Can('Orders', 'edit') @Post(':id/cancel') @HttpCode(200)
  cancel(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reason)) b: { reason: string }) { return this.orders.cancel(me, id, b.reason) }
}
