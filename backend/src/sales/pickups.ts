/** A pickup is a request. It becomes an order, with its own number, when the Hub counts and receives the bags. */
import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, atPlace, inCity, isRiderOnly, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { slot, tellCustomer, tellRider, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { OrdersService } from './orders.js'
import { TIMELINE, activeRider, closedReason, future, money, once, pickupEvent, reason, requestId, servedAddress, services, weight, when } from './shared.js'

const STATUSES = ['Requested', 'Assigned', 'On the way', 'Picked up', 'Handed over at Hub', 'Failed attempt', 'Cancelled'] as const
const pickup = z.object({ customerId: z.string().min(1), addressId: z.string().min(1), services, scheduledAt: when, source: z.enum(['Customer PWA', 'Customer Care', 'Store Panel']).default('Customer Care'), requestId })
export const ownPickup = pickup.omit({ customerId: true, source: true })
const assign = z.object({ riderId: z.string().min(1), scheduledAt: when })
const collect = z.object({ weightKg: weight, bags: z.number().int().min(1).max(100), estimate: money.nullable().default(null) })
const receive = z.object({ bags: z.number().int().min(0).max(100), garmentCount: z.number().int().min(1).max(500), note: z.string().trim().max(500).default('') })
const query = z.object({ ...page, status: z.enum(STATUSES).optional(), open: z.stringbool().optional() })
const schedule = z.object({ locationId: z.string().min(1), at: when })
interface Pickup { id: string; code: string; customerId: string; addressId: string; cityId: string; hubId: string; status: (typeof STATUSES)[number]; services: string[]; scheduledAt: string; riderId: string | null; bagId: string | null; estWeightKg: number | null }

/** The customer and address are included because a rider may not open customer profiles. */
const PICKUP = `SELECT p.id, p.code, p.customer_id AS "customerId", p.address_id AS "addressId", p.city_id AS "cityId", p.hub_id AS "hubId", p.spoke_id AS "spokeId", p.source, p.status, p.services, p.scheduled_at AS "scheduledAt", p.created_at AS "createdAt", p.rider_id AS "riderId", p.order_id AS "orderId", p.bag_id AS "bagId",
  p.est_weight_kg AS "estWeightKg", p.est_amount AS "estAmount", p.fail_reason AS "failReason", (SELECT json_build_object('code', b.code, 'bags', b.physical_bags, 'received', p.received_bags) FROM bags b WHERE b.id = p.bag_id) AS bag,
  (SELECT json_build_object('id', c.id, 'name', c.name, 'mobile', c.mobile) FROM customers c WHERE c.id = p.customer_id) AS customer, (SELECT json_build_object('id', a.id, 'label', a.label, 'line', a.line, 'locality', a.locality, 'pin', a.pin, 'lat', a.lat, 'lng', a.lng) FROM addresses a WHERE a.id = p.address_id) AS address`
const SCOPE = '($1::boolean OR (p.city_id = $2 AND ($3::text IS NULL OR $3 IN (p.hub_id, p.spoke_id)))) AND ($4::text IS NULL OR p.rider_id = $4)'

@Injectable()
export class PickupsService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(OrdersService) private readonly orders: OrdersService) {}
  /** A rider is limited to their own pickups, wherever in the city those are. */
  private scope = (me: Me) => (isRiderOnly(me) ? [false, me.cityId, null, me.id] : [...scopeOf(me), null])
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${PICKUP}, count(*) OVER () AS total_rows FROM pickups p WHERE ${SCOPE} AND ($5 = '' OR strpos(lower(p.code), lower($5)) > 0 OR EXISTS (SELECT 1 FROM customers c WHERE c.id = p.customer_id AND strpos(lower(c.name || ' ' || c.mobile_key), lower($5)) > 0))
    AND ($6::text IS NULL OR p.status = $6) AND ($7::boolean IS NULL OR (p.status NOT IN ('Handed over at Hub', 'Cancelled')) = $7) ORDER BY p.scheduled_at DESC, p.id LIMIT $8 OFFSET $9`, [...this.scope(me), q.q, q.status ?? null, q.open ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db) {
    const p = await sql.one<Pickup>(`${PICKUP}, ${TIMELINE('pickup_id', 'p.id')} AS timeline FROM pickups p WHERE ${SCOPE} AND p.id = $5`, [...this.scope(me), id])
    if (!p) throw new NotFoundException('Pickup not found.')
    return p
  }
  /** Locks the pickup, runs the change, records it on the timeline and returns the result. */
  private change(me: Me, id: string, from: Pickup['status'][], refuse: string, work: (sql: Sql, p: Pickup) => Promise<[title: string, note?: string]>) {
    return this.db.tx(async (sql) => {
      const p = await sql.one<Pickup>(`${PICKUP} FROM pickups p WHERE ${SCOPE} AND p.id = $5 FOR UPDATE OF p`, [...this.scope(me), id])
      if (!p) throw new NotFoundException('Pickup not found.')
      rule(from.includes(p.status), refuse)
      const [title, note] = await work(sql, p)
      await pickupEvent(sql, me, id, title, note)
      return this.get(me, id, sql)
    })
  }

  create(me: Me, input: z.infer<typeof pickup>) {
    return this.db.tx(async (sql) => this.get(me, await once(sql, me, input.requestId, async () => {
      const c = await sql.one<{ status: string }>('SELECT status FROM customers WHERE id = $1 FOR SHARE', [input.customerId])
      rule(c, 'Choose a customer.')
      rule(c.status !== 'Blacklisted', 'This customer is blacklisted. New pickup requests stay blocked until the Owner reinstates them.')
      const a = await servedAddress(sql, input.customerId, input.addressId)
      inCity(me, a.cityId)
      future(input.scheduledAt)
      // An active Spoke with the same PIN, otherwise none: never an arbitrary Spoke.
      const p = await sql.one<{ id: string }>(`INSERT INTO pickups (code, customer_id, address_id, city_id, hub_id, spoke_id, source, services, scheduled_at)
        VALUES ('PU-' || $1::text || '-' || nextval('pickup_no_seq'), $2, $3, $4, $5, (SELECT id FROM locations WHERE city_id = $4 AND type = 'Spoke' AND status = 'Active' AND pin = $6 ORDER BY code LIMIT 1), $7, $8, $9) RETURNING id`, [a.cityCode, input.customerId, a.addressId, a.cityId, a.hubId, a.pin, input.source, input.services, input.scheduledAt])
      await pickupEvent(sql, me, p!.id, 'Pickup requested')
      return p!.id
    }), sql))
  }
  assign(me: Me, id: string, riderId: string, scheduledAt: string) {
    if (isRiderOnly(me)) throw new ForbiddenException('Riders cannot assign pickups.')
    return this.change(me, id, ['Requested', 'Assigned', 'Failed attempt'], 'This pickup can no longer be reassigned.', async (sql, p) => {
      const r = await activeRider(sql, riderId, p.cityId)
      future(scheduledAt)
      await sql.many(`UPDATE pickups SET rider_id = $2, scheduled_at = $3, status = 'Assigned', fail_reason = '' WHERE id = $1`, [id, riderId, scheduledAt])
      // A change of rider at the same time is not news for the customer.
      if (p.status !== 'Assigned' || Date.parse(p.scheduledAt) !== Date.parse(scheduledAt)) await tellCustomer(sql, 'Pickup confirmed', p.customerId, p.cityId, { pickup_id: p.code, slot: slot(scheduledAt) }, `/pickups/${id}`)
      await tellRider(sql, me, 'Task assigned', riderId, p.cityId, { task: `Pickup ${p.code}`, slot: slot(scheduledAt) }, `/pickups/${id}`)
      return [p.riderId ? 'Rider reassigned' : 'Rider assigned', r.name]
    })
  }
  start = (me: Me, id: string) => this.change(me, id, ['Assigned'], 'Only an assigned pickup can be started.', async (sql) => {
    await sql.many(`UPDATE pickups SET status = 'On the way' WHERE id = $1`, [id])
    return ['Rider on the way']
  })
  collect = (me: Me, id: string, c: z.infer<typeof collect>) => this.change(me, id, ['On the way'], 'Start the trip before recording the collection.', async (sql, p) => {
    const bag = await sql.one<{ id: string }>(`INSERT INTO bags (customer_id, city_id, location_id, physical_bags, weight_kg, status, created_by) VALUES ($1, $2, $3, $4, $5, 'Collected', $6) RETURNING id`, [p.customerId, p.cityId, p.hubId, c.bags, c.weightKg, me.name])
    await sql.many(`UPDATE pickups SET status = 'Picked up', bag_id = $2, est_weight_kg = $3, est_amount = $4 WHERE id = $1`, [id, bag!.id, c.weightKg, c.estimate])
    return ['Picked up and weighed']
  })
  fail = (me: Me, id: string, why: string) => this.change(me, id, ['On the way'], 'Only a pickup on the way can fail.', async (sql, p) => {
    await sql.many(`UPDATE pickups SET status = 'Failed attempt', fail_reason = $2 WHERE id = $1`, [id, why])
    await tellStaff(sql, me, 'Failed pickup', { roles: ['manager', 'care'], cityId: p.cityId }, { pickup_id: p.code, reason: why }, `/pickups/${id}`)
    return ['Attempt failed', why]
  })
  cancel(me: Me, id: string, why: string) {
    if (isRiderOnly(me)) throw new ForbiddenException('Riders cannot cancel pickups.')
    return this.change(me, id, ['Requested', 'Assigned', 'Failed attempt'], 'This pickup can no longer be cancelled.', async (sql) => {
      await sql.many(`UPDATE pickups SET status = 'Cancelled', fail_reason = $2 WHERE id = $1`, [id, why])
      return ['Pickup cancelled', why]
    })
  }
  /** The customer picks another time. The rider may not be free then, so the pickup waits for one again. */
  reschedule = (me: Me, id: string, at: string) => this.change(me, id, ['Requested', 'Assigned', 'Failed attempt'], 'The time can no longer be changed.', async (sql, p) => {
    future(at)
    await sql.many(`UPDATE pickups SET scheduled_at = $2, status = 'Requested', rider_id = NULL, fail_reason = '' WHERE id = $1`, [id, at])
    const vars = { pickup_id: p.code, slot: slot(at) }
    await tellStaff(sql, me, 'Pickup time changed', { roles: ['manager', 'care'], cityId: p.cityId }, vars, `/pickups/${id}`)
    if (p.riderId && p.status === 'Assigned') await tellRider(sql, me, 'Pickup time changed', p.riderId, p.cityId, vars, '/')
    return ['Pickup time changed', `${slot(p.scheduledAt)} to ${slot(at)}`]
  })
  /** The Hub counts the bags. A different count is recorded and blocks the handover until it is resolved. */
  async receive(me: Me, id: string, r: z.infer<typeof receive>) {
    let received = true
    const pickup = await this.change(me, id, ['Picked up'], 'Only collected bags can be received.', async (sql, p) => {
      atPlace(me, p.cityId, p.hubId)
      rule(p.riderId !== me.id, 'The rider and the receiver must be two different people.')
      const { bags } = (await sql.one<{ bags: number }>('SELECT physical_bags AS bags FROM bags WHERE id = $1', [p.bagId]))!
      await sql.many('UPDATE pickups SET received_bags = $2 WHERE id = $1', [id, r.bags])
      if (bags !== r.bags) {
        received = false
        await audit(sql, me, 'Order', 'Handover blocked: count mismatch', p.code, { before: `${bags} expected`, after: `${r.bags} received`, reason: r.note, cityId: p.cityId })
        return ['Handover blocked: count mismatch', `${bags} expected, ${r.bags} received. ${r.note}`.trim()]
      }
      const a = (await sql.one<{ locality: string; pin: string }>('SELECT locality, pin FROM addresses WHERE id = $1', [p.addressId]))!
      const orderId = await this.orders.insert(sql, me, { customerId: p.customerId, cityId: p.cityId, locationId: p.hubId, intake: 'Home Pickup', fulfilment: 'Home Delivery', destinationId: p.addressId, services: p.services, garmentCount: r.garmentCount, bagCount: bags, weightKg: p.estWeightKg!, ...a })
      await this.orders.addGarments(sql, orderId, 1, r.garmentCount)
      await sql.many(`UPDATE bags SET order_id = $2, status = 'Received at Hub' WHERE id = $1`, [p.bagId, orderId])
      await sql.many(`UPDATE pickups SET status = 'Handed over at Hub', order_id = $2 WHERE id = $1`, [id, orderId])
      return ['Handed over at Hub', r.note]
    })
    return { received, pickup }
  }
  closedReason = (me: Me, locationId: string, at: string) => closedReason(this.db, me, locationId, at)
}

@Controller()
export class PickupsController {
  constructor(@Inject(PickupsService) private readonly pickups: PickupsService) {}
  /** A warning only: bookings outside working hours are allowed. */
  @Get('schedule-check')
  async check(@CurrentUser() me: Me, @Query(new Valid(schedule)) q: z.infer<typeof schedule>) { return { warning: await this.pickups.closedReason(me, q.locationId, q.at) } }
  @Can('Pickups', 'view') @Get('pickups')
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.pickups.list(me, q) }
  @Can('Pickups', 'view') @Get('pickups/:id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.pickups.get(me, id) }
  @Can('Pickups', 'create') @Post('pickups')
  create(@CurrentUser() me: Me, @Body(new Valid(pickup)) b: z.infer<typeof pickup>) { return this.pickups.create(me, b) }
  @Can('Pickups', 'edit') @Post('pickups/:id/assign') @HttpCode(200)
  assign(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(assign)) b: z.infer<typeof assign>) { return this.pickups.assign(me, id, b.riderId, b.scheduledAt) }
  @Can('Pickups', 'edit') @Post('pickups/:id/start') @HttpCode(200)
  start(@CurrentUser() me: Me, @Param('id') id: string) { return this.pickups.start(me, id) }
  @Can('Pickups', 'edit') @Post('pickups/:id/collect') @HttpCode(200)
  collect(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(collect)) b: z.infer<typeof collect>) { return this.pickups.collect(me, id, b) }
  @Can('Pickups', 'edit') @Post('pickups/:id/fail') @HttpCode(200)
  fail(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reason)) b: { reason: string }) { return this.pickups.fail(me, id, b.reason) }
  @Can('Pickups', 'edit') @Post('pickups/:id/cancel') @HttpCode(200)
  cancel(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reason)) b: { reason: string }) { return this.pickups.cancel(me, id, b.reason) }
  @Can('Transfers', 'edit') @Post('pickups/:id/receive') @HttpCode(200)
  receive(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(receive)) b: z.infer<typeof receive>) { return this.pickups.receive(me, id, b) }
}
