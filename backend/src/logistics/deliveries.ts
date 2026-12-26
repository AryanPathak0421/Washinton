/** Home delivery with an OTP, collection at a Hub or Spoke, and rider duty. */
import { randomInt } from 'node:crypto'
import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { decrypt, encrypt } from '../auth/crypto.js'
import { Can, CurrentUser, atPlace, isRiderOnly, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { slot, tellOrderCustomer, tellRider, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { text } from '../org/places.js'
import { ORDER_SCOPE, OrdersService, noOpenTransfer, releaseCheck } from '../sales/orders.js'
import { activeRider, future, orderEvent, when } from '../sales/shared.js'

const STATUSES = ['To schedule', 'Scheduled', 'Out for delivery', 'Delivered', 'Failed attempt', 'Cancelled'] as const, MAX_OTP_TRIES = 5
const schedule = z.object({ riderId: z.string().min(1), scheduledAt: when })
const confirm = z.object({ otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP.'), receivedBy: text(120) })
const failure = z.object({ reason: z.enum(['Customer not available', 'Phone not answered', 'Address not found', 'Payment not ready', 'Customer refused delivery'], 'Choose a reason.') })
const collection = z.object({ mobileVerified: z.literal(true, { error: 'Verify the registered mobile and order details first.' }), collector: text(120), count: z.number().int().min(1).max(500) })
const otpRequest = z.object({ readOut: z.boolean().default(false) }), newOtp = () => String(randomInt(1_000_000)).padStart(6, '0')
const duty = z.object({ onDuty: z.boolean() }), position = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
const query = z.object({ ...page, status: z.enum(STATUSES).optional(), riderId: z.string().optional(), open: z.stringbool().optional() })
interface Delivery { id: string; code: string; orderId: string; orderCode: string; cityId: string; riderId: string | null; status: (typeof STATUSES)[number]; customer: { mobile: string } }

/** Holds what a rider needs at the door. The OTP itself is never in here. */
const DELIVERY = `SELECT d.id, d.code, d.order_id AS "orderId", o.code AS "orderCode", o.city_id AS "cityId", o.hub_id AS "hubId", o.location_id AS "pickFromId", d.rider_id AS "riderId", d.scheduled_at AS "scheduledAt", d.status, d.otp IS NOT NULL AS "otpIssued", d.received_by AS "receivedBy", d.delivered_at AS "deliveredAt",
  greatest(0, o.amount - o.paid) AS due, (SELECT count(*) FROM garments g WHERE g.order_id = o.id AND g.stage <> 'Held') AS garments,
  (SELECT json_build_object('id', c.id, 'name', c.name, 'mobile', c.mobile, 'type', c.type) FROM customers c WHERE c.id = o.customer_id) AS customer,
  (SELECT json_build_object('id', a.id, 'label', a.label, 'line', a.line, 'locality', a.locality, 'pin', a.pin, 'lat', a.lat, 'lng', a.lng) FROM addresses a WHERE a.id = o.delivery_address_id) AS address,
  COALESCE((SELECT json_agg(json_build_object('at', x.at, 'reason', x.reason, 'by', x.by) ORDER BY x.id) FROM delivery_attempts x WHERE x.delivery_id = d.id), '[]') AS attempts`
const FROM = 'FROM deliveries d JOIN orders o ON o.id = d.order_id', SCOPE = `${ORDER_SCOPE} AND ($4::text IS NULL OR d.rider_id = $4)`
const RIDER = `SELECT e.id, e.name, e.mobile, e.city_id AS "cityId", e.location_id AS "locationId", e.status, r.vehicle, r.on_duty AS "onDuty", r.work_started_at AS "workStartedAt", r.cash_in_hand AS "cashInHand", CASE WHEN r.located_at IS NOT NULL THEN json_build_object('lat', r.lat, 'lng', r.lng, 'at', r.located_at) END AS position,
  (SELECT count(*) FROM deliveries d WHERE d.rider_id = e.id AND d.status IN ('Scheduled', 'Out for delivery')) AS "openDeliveries", (SELECT count(*) FROM pickups p WHERE p.rider_id = e.id AND p.status IN ('Assigned', 'On the way', 'Picked up')) AS "openPickups", (SELECT count(*) FROM transfers t WHERE t.rider_id = e.id AND t.status NOT IN ('Completed', 'Cancelled')) AS "openTransfers"
  FROM riders r JOIN employees e ON e.id = r.employee_id`

@Injectable()
export class DeliveriesService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(OrdersService) private readonly orders: OrdersService) {}
  private scope = (me: Me) => (isRiderOnly(me) ? [false, me.cityId, null, me.id] : [...scopeOf(me), null])
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${DELIVERY}, count(*) OVER () AS total_rows ${FROM} WHERE ${SCOPE} AND ($5 = '' OR strpos(lower(d.code || ' ' || o.code), lower($5)) > 0) AND ($6::text IS NULL OR d.status = $6) AND ($7::text IS NULL OR d.rider_id = $7) AND ($8::boolean IS NULL OR (d.status NOT IN ('Delivered', 'Cancelled')) = $8) ORDER BY d.scheduled_at DESC NULLS FIRST, d.id LIMIT $9 OFFSET $10`, [...this.scope(me), q.q, q.status ?? null, q.riderId ?? null, q.open ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db) {
    const d = await sql.one<Delivery>(`${DELIVERY} ${FROM} WHERE ${SCOPE} AND d.id = $5`, [...this.scope(me), id])
    if (!d) throw new NotFoundException('Delivery not found.')
    return d
  }
  /** Locks the order, then reads the delivery again. */
  private change(me: Me, id: string, work: (sql: Sql, d: Delivery) => Promise<unknown>) {
    return this.db.tx(async (sql) => {
      await sql.many('SELECT id FROM orders WHERE id = $1 FOR UPDATE', [(await this.get(me, id, sql)).orderId])
      await work(sql, await this.get(me, id, sql))
      return this.get(me, id, sql)
    })
  }
  schedule(me: Me, id: string, s: z.infer<typeof schedule>) {
    if (isRiderOnly(me)) throw new ForbiddenException('Riders cannot assign deliveries.')
    return this.change(me, id, async (sql, d) => {
      rule(['To schedule', 'Scheduled', 'Failed attempt'].includes(d.status), 'This delivery can no longer be scheduled.')
      const r = await activeRider(sql, s.riderId, d.cityId)
      future(s.scheduledAt)
      await sql.many(`UPDATE deliveries SET rider_id = $2, scheduled_at = $3, status = 'Scheduled' WHERE id = $1`, [id, s.riderId, s.scheduledAt])
      await orderEvent(sql, me, d.orderId, 'Delivery scheduled', r.name, true)
      await tellRider(sql, me, 'Task assigned', s.riderId, d.cityId, { task: `Delivery ${d.code}`, slot: slot(s.scheduledAt) }, `/deliveries/${id}`)
    })
  }
  start = (me: Me, id: string) => this.change(me, id, async (sql, d) => {
    rule(d.status === 'Scheduled', 'Schedule the delivery and assign a rider first.')
    await noOpenTransfer(sql, d.orderId)
    const release = await releaseCheck(sql, d.orderId)
    rule(release.ok, release.message)
    await sql.many(`UPDATE deliveries SET status = 'Out for delivery', otp = NULL, otp_by = NULL, otp_tries = 0 WHERE id = $1`, [id])
    await sql.many(`UPDATE orders SET stage = 'Out for Delivery' WHERE id = $1`, [d.orderId])
    await orderEvent(sql, me, d.orderId, 'Picked up for delivery')
    await tellOrderCustomer(sql, 'Out for delivery', d.orderId)
    await this.sendOtp(sql, d)
  })
  /** Sends a new OTP to the customer. Nobody at Washinton sees it. Returns false if it cannot be sent. */
  private async sendOtp(sql: Sql, d: Delivery) {
    const otp = newOtp()
    if (!(await tellOrderCustomer(sql, 'Delivery OTP', d.orderId, {}, otp))) return false
    await sql.many('UPDATE deliveries SET otp = $2, otp_by = NULL, otp_tries = 0 WHERE id = $1', [d.id, encrypt(otp)])
    return true
  }
  /**
   * Sends a new OTP by WhatsApp. If that is not possible, or the customer did not get it (`readOut`), office staff see it once
   * and read it to the customer by phone. The rider can never see it.
   */
  async newOtp(me: Me, id: string, readOut: boolean) {
    if (isRiderOnly(me)) throw new ForbiddenException('The OTP goes to the customer. Ask the office to send it again.')
    const otp = newOtp()
    let sent = false
    const d = await this.change(me, id, async (sql, x) => {
      rule(x.status === 'Out for delivery', 'Start the delivery first.')
      rule(x.riderId !== me.id, 'The rider of this delivery cannot see its OTP.')
      // An older OTP that is still waiting to be sent would only confuse the customer.
      await sql.many(`UPDATE notifications SET status = 'Failed', next_try_at = NULL, secret = NULL, error = 'Replaced by a newer OTP.' WHERE event = 'Delivery OTP' AND link = $1 AND next_try_at IS NOT NULL`, [`/orders/${x.orderId}`])
      sent = !readOut && (await this.sendOtp(sql, x))
      if (!sent) await sql.many('UPDATE deliveries SET otp = $2, otp_by = $3, otp_tries = 0 WHERE id = $1', [id, encrypt(otp), me.id])
      await audit(sql, me, 'Order', 'Delivery OTP issued', x.code, { after: sent ? 'By WhatsApp' : 'Read out by phone', cityId: x.cityId })
    })
    return { sent, mobile: d.customer.mobile, ...(!sent && { otp }) }
  }
  async confirm(me: Me, id: string, c: z.infer<typeof confirm>) {
    let wrong = false
    const delivery = await this.change(me, id, async (sql, d) => {
      rule(d.status === 'Out for delivery', 'Start the delivery first.')
      const o = (await sql.one<{ otp: string | null; by: string | null; tries: number }>('SELECT otp, otp_by AS by, otp_tries AS tries FROM deliveries WHERE id = $1', [id]))!
      rule(o.otp, 'No OTP has been sent to the customer yet. Ask the office to issue one.')
      rule(o.by !== me.id, 'The person who issued the OTP cannot confirm the delivery.')
      rule(o.tries < MAX_OTP_TRIES, 'Too many wrong OTPs. Ask the office to issue a new one.')
      const release = await releaseCheck(sql, d.orderId)
      rule(release.ok, release.message)
      if (decrypt(o.otp) !== c.otp) { wrong = true; return sql.many('UPDATE deliveries SET otp_tries = otp_tries + 1 WHERE id = $1', [id]) }
      await sql.many(`UPDATE deliveries SET status = 'Delivered', otp = NULL, received_by = $2, delivered_at = now() WHERE id = $1`, [id, c.receivedBy])
      await sql.many(`UPDATE orders SET stage = 'Delivered', closed_at = now() WHERE id = $1`, [d.orderId])
      await orderEvent(sql, me, d.orderId, 'Delivered, OTP verified', `Received by ${c.receivedBy}`)
      await tellOrderCustomer(sql, 'Delivered', d.orderId)
    })
    // Checked after the save, so that the wrong try is counted.
    rule(!wrong, 'That OTP does not match. Ask the customer to read it again.')
    return delivery
  }
  fail = (me: Me, id: string, why: string) => this.change(me, id, async (sql, d) => {
    rule(d.status === 'Out for delivery', 'Only a delivery on the road can fail.')
    await sql.many(`UPDATE deliveries SET status = 'Failed attempt', otp = NULL WHERE id = $1`, [id])
    await sql.many('INSERT INTO delivery_attempts (delivery_id, reason, by) VALUES ($1, $2, $3)', [id, why, me.name])
    await sql.many(`UPDATE orders SET stage = 'Ready' WHERE id = $1`, [d.orderId])
    await orderEvent(sql, me, d.orderId, 'Delivery attempt failed', why)
    await tellStaff(sql, me, 'Failed delivery', { roles: ['manager', 'care'], cityId: d.cityId }, { order_id: d.orderCode, reason: why }, '/delivery/failed')
  })

  /** No OTP at the counter, but the person's identity and the garment count are recorded. */
  collect(me: Me, orderId: string, c: z.infer<typeof collection>) {
    return this.db.tx(async (sql) => {
      const o = await this.orders.lock(sql, me, orderId)
      rule(o.stage === 'Ready' && o.fulfilment !== 'Home Delivery', 'Only a Ready order for collection can be handed over.')
      atPlace(me, o.cityId, o.destinationId)
      await noOpenTransfer(sql, orderId)
      rule(o.locationId === o.destinationId, 'The garments have not reached the collection point yet.')
      const release = await releaseCheck(sql, orderId)
      rule(release.ok, release.message)
      const n = (await sql.one<{ n: number }>(`SELECT count(*) AS n FROM garments WHERE order_id = $1 AND stage <> 'Held'`, [orderId]))!.n
      rule(c.count === n, `This order has ${n} garment${n === 1 ? '' : 's'} to hand over.`)
      await sql.many(`UPDATE orders SET stage = 'Delivered', closed_at = now() WHERE id = $1`, [orderId])
      await orderEvent(sql, me, orderId, 'Collected by customer', `Collector: ${c.collector}. ${n} garment${n === 1 ? '' : 's'}.`)
      await tellOrderCustomer(sql, 'Delivered', orderId)
      return this.orders.get(me, orderId, sql)
    })
  }

  riders = (me: Me) => this.db.many(`${RIDER} WHERE ($1::boolean OR (e.city_id = $2 AND ($3::text IS NULL OR e.location_id = $3))) AND ($4::text IS NULL OR e.id = $4) ORDER BY e.name`, this.scope(me))
  /** The rider's app sends this while they work. Only the latest position is kept, and none while off duty. */
  async locate(me: Me, p: z.infer<typeof position>) {
    rule(await this.db.one('UPDATE riders SET lat = $2, lng = $3, located_at = now() WHERE employee_id = $1 AND on_duty RETURNING employee_id', [me.id, p.lat, p.lng]), 'Go on duty first. Your position is shared only while you work.')
  }
  async setDuty(me: Me, id: string, onDuty: boolean) {
    const r = await this.db.one<{ id: string }>(`UPDATE riders r SET on_duty = $5, lat = CASE WHEN $5 THEN r.lat END, lng = CASE WHEN $5 THEN r.lng END, located_at = CASE WHEN $5 THEN r.located_at END, work_started_at = CASE WHEN NOT $5 THEN NULL WHEN r.on_duty THEN r.work_started_at ELSE now() END FROM employees e
      WHERE e.id = r.employee_id AND e.status = 'Active' AND e.id = $6 AND ($1::boolean OR (e.city_id = $2 AND ($3::text IS NULL OR e.location_id = $3))) AND ($4::text IS NULL OR e.id = $4) RETURNING e.id`, [...this.scope(me), onDuty, id])
    if (!r) throw new NotFoundException('Rider not found.')
    return this.db.one(`${RIDER} WHERE e.id = $1`, [id])
  }
}

@Controller()
export class DeliveriesController {
  constructor(@Inject(DeliveriesService) private readonly deliveries: DeliveriesService) {}
  @Can('Delivery', 'view') @Get('deliveries')
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.deliveries.list(me, q) }
  @Can('Delivery', 'view') @Get('deliveries/:id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.deliveries.get(me, id) }
  @Can('Delivery', 'edit') @Post('deliveries/:id/schedule') @HttpCode(200)
  schedule(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(schedule)) b: z.infer<typeof schedule>) { return this.deliveries.schedule(me, id, b) }
  @Can('Delivery', 'edit') @Post('deliveries/:id/start') @HttpCode(200)
  start(@CurrentUser() me: Me, @Param('id') id: string) { return this.deliveries.start(me, id) }
  @Can('Delivery', 'edit') @Post('deliveries/:id/otp') @HttpCode(200)
  otp(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(otpRequest)) b: z.infer<typeof otpRequest>) { return this.deliveries.newOtp(me, id, b.readOut) }
  @Can('Delivery', 'edit') @Post('deliveries/:id/confirm') @HttpCode(200)
  confirm(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(confirm)) b: z.infer<typeof confirm>) { return this.deliveries.confirm(me, id, b) }
  @Can('Delivery', 'edit') @Post('deliveries/:id/fail') @HttpCode(200)
  fail(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(failure)) b: z.infer<typeof failure>) { return this.deliveries.fail(me, id, b.reason) }
  @Can('Delivery', 'edit') @Post('orders/:id/collect') @HttpCode(200)
  collect(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(collection)) b: z.infer<typeof collection>) { return this.deliveries.collect(me, id, b) }
  @Can('Delivery', 'view') @Get('riders')
  riders(@CurrentUser() me: Me) { return this.deliveries.riders(me) }
  @Can('Delivery', 'edit') @Post('riders/me/position') @HttpCode(204)
  async position(@CurrentUser() me: Me, @Body(new Valid(position)) b: z.infer<typeof position>) { await this.deliveries.locate(me, b) }
  @Can('Delivery', 'edit') @Post('riders/:id/duty') @HttpCode(200)
  duty(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(duty)) b: z.infer<typeof duty>) { return this.deliveries.setDuty(me, id, b.onDuty) }
}
