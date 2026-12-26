/** Orders moving between a Spoke and its Hub. A rider's home pickups are received through pickups/:id/receive instead. */
import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, atPlace, inCity, isRiderOnly, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { slot, tellOrderCustomer, tellRider, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { activeRider, future, once, orderEvent, reason, requestId, when } from '../sales/shared.js'

const KINDS = ['Spoke → Hub', 'Hub → Spoke'] as const, STATUSES = ['Scheduled', 'In transit', 'Arrived', 'Count mismatch', 'Completed', 'Cancelled'] as const
const transfer = z.object({ kind: z.enum(KINDS), spokeId: z.string().min(1), riderId: z.string().min(1), scheduledAt: when, orderIds: z.array(z.string().min(1)).min(1, 'Select at least one order.').max(200).transform((v) => [...new Set(v)]), requestId })
const count = z.object({ bags: z.number().int().min(0).max(10_000), note: z.string().trim().max(500).default('') })
const query = z.object({ ...page, kind: z.enum(KINDS).optional(), status: z.enum(STATUSES).optional(), open: z.stringbool().optional() })
interface Transfer { id: string; code: string; kind: (typeof KINDS)[number]; fromId: string; toId: string; cityId: string; riderId: string; status: (typeof STATUSES)[number]; expectedBags: number; senderAck: { employeeId: string } | null; orders: { id: string }[] }
interface Moving { id: string; code: string; stage: string; fulfilment: string; collectionId: string | null; locationId: string; bags: number }

const ACK = (who: string, at: string, n: string) => `CASE WHEN t.${who} IS NOT NULL THEN json_build_object('employeeId', t.${who}, 'name', (SELECT name FROM employees WHERE id = t.${who}), 'at', t.${at}, 'count', t.${n}) END`
const TRANSFER = `SELECT t.id, t.code, t.kind, t.from_id AS "fromId", t.to_id AS "toId", t.city_id AS "cityId", t.rider_id AS "riderId", t.status, t.expected_bags AS "expectedBags", t.received_bags AS "receivedBags", t.scheduled_at AS "scheduledAt", t.dispatched_at AS "dispatchedAt", t.received_at AS "receivedAt", t.note,
  ${ACK('sender_id', 'dispatched_at', 'expected_bags')} AS "senderAck", ${ACK('receiver_id', 'received_at', 'received_bags')} AS "receiverAck",
  (SELECT json_agg(json_build_object('id', o.id, 'code', o.code, 'packages', x.packages) ORDER BY o.number) FROM transfer_orders x JOIN orders o ON o.id = x.order_id WHERE x.transfer_id = t.id) AS orders`
const SCOPE = '($1::boolean OR (t.city_id = $2 AND ($3::text IS NULL OR $3 IN (t.from_id, t.to_id)))) AND ($4::text IS NULL OR t.rider_id = $4)'

@Injectable()
export class TransfersService {
  constructor(@Inject(Db) private readonly db: Db) {}
  private scope = (me: Me) => (isRiderOnly(me) ? [false, me.cityId, null, me.id] : [...scopeOf(me), null])
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${TRANSFER}, count(*) OVER () AS total_rows FROM transfers t WHERE ${SCOPE} AND ($5 = '' OR strpos(lower(t.code), lower($5)) > 0 OR EXISTS (SELECT 1 FROM transfer_orders x JOIN orders o ON o.id = x.order_id WHERE x.transfer_id = t.id AND strpos(lower(o.code), lower($5)) > 0))
    AND ($6::text IS NULL OR t.kind = $6) AND ($7::text IS NULL OR t.status = $7) AND ($8::boolean IS NULL OR (t.status NOT IN ('Completed', 'Cancelled')) = $8) ORDER BY t.scheduled_at DESC, t.id LIMIT $9 OFFSET $10`, [...this.scope(me), q.q, q.kind ?? null, q.status ?? null, q.open ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db, lock = '') {
    const t = await sql.one<Transfer>(`${TRANSFER} FROM transfers t WHERE ${SCOPE} AND t.id = $5 ${lock}`, [...this.scope(me), id])
    if (!t) throw new NotFoundException('Transfer not found.')
    return t
  }
  private lockOrders = (sql: Sql, ids: string[]) => sql.many<Moving>('SELECT id, code, stage, fulfilment, collection_location_id AS "collectionId", location_id AS "locationId", bag_count AS bags FROM orders WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids])

  create(me: Me, input: z.infer<typeof transfer>) {
    return this.db.tx(async (sql) => this.get(me, await once(sql, me, input.requestId, async () => {
      const spoke = await sql.one<{ cityId: string; status: string; hubId: string }>(`SELECT s.city_id AS "cityId", s.status, h.id AS "hubId" FROM locations s JOIN locations h ON h.city_id = s.city_id AND h.type = 'Hub' WHERE s.id = $1 AND s.type = 'Spoke'`, [input.spokeId])
      rule(spoke, 'Choose a Spoke.')
      inCity(me, spoke.cityId)
      const own = scopeOf(me)[2]
      if (own && own !== input.spokeId && own !== spoke.hubId) throw new ForbiddenException('You can only create transfers for your own location.')
      const inbound = input.kind === 'Spoke → Hub', from = inbound ? input.spokeId : spoke.hubId, to = inbound ? spoke.hubId : input.spokeId
      rule(inbound || spoke.status === 'Active', 'This Spoke is not active.')
      await activeRider(sql, input.riderId, spoke.cityId)
      future(input.scheduledAt)
      const orders = await this.lockOrders(sql, input.orderIds)
      // To the Hub: new orders for processing, and finished ones the customer no longer collects at this Spoke.
      const fits = (o: Moving) => o.locationId === from && (inbound ? o.stage === 'Received at Spoke' || (o.stage === 'Ready' && o.collectionId !== from) : o.stage === 'Ready' && o.collectionId === to)
      const wrong = orders.find((o) => !fits(o))
      rule(orders.length === input.orderIds.length, 'Some of these orders were not found.')
      rule(!wrong, `${wrong?.code} is not waiting for this route.`)
      const packages = orders.map((o) => (o.stage === 'Ready' ? 1 : o.bags))
      const t = (await sql.one<{ id: string; code: string }>('INSERT INTO transfers (kind, from_id, to_id, city_id, rider_id, scheduled_at, expected_bags) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, code', [input.kind, from, to, spoke.cityId, input.riderId, input.scheduledAt, packages.reduce((a, b) => a + b, 0)]))!
      await sql.many('INSERT INTO transfer_orders (transfer_id, order_id, packages) SELECT $1, * FROM unnest($2::text[], $3::int[])', [t.id, orders.map((o) => o.id), packages])
      await tellRider(sql, me, 'Task assigned', input.riderId, spoke.cityId, { task: `Transfer ${t.code}`, slot: slot(input.scheduledAt) }, `/transfers/${t.id}`)
      return t.id
    }), sql))
  }
  /** Locks the orders, then the transfer. */
  private change(me: Me, id: string, work: (sql: Sql, t: Transfer, orders: Moving[]) => Promise<unknown>) {
    return this.db.tx(async (sql) => {
      const orders = await this.lockOrders(sql, (await this.get(me, id, sql)).orders.map((o) => o.id)), t = await this.get(me, id, sql, 'FOR UPDATE OF t')
      await work(sql, t, orders)
      return this.get(me, id, sql)
    })
  }
  /** The sender signs from their own account. Nothing leaves with a wrong count. */
  send = (me: Me, id: string, bags: number) => this.change(me, id, async (sql, t, orders) => {
    rule(t.status === 'Scheduled', 'This transfer has already left or was cancelled.')
    rule(me.id !== t.riderId, 'The rider cannot also be the sender.')
    atPlace(me, t.cityId, t.fromId)
    rule(bags === t.expectedBags, `The expected count is ${t.expectedBags}. Resolve the difference before handing over.`)
    await sql.many(`UPDATE transfers SET status = 'In transit', sender_id = $2, dispatched_at = now() WHERE id = $1`, [id, me.id])
    for (const o of orders) {
      if (o.stage === 'Received at Spoke') await sql.many(`UPDATE orders SET stage = 'In Transit to Hub' WHERE id = $1`, [o.id])
      await orderEvent(sql, me, o.id, t.kind === 'Spoke → Hub' ? 'Dispatched to Hub' : 'Dispatched to Spoke', t.code, true)
    }
    await sql.many(`UPDATE bags SET status = 'In transit' WHERE order_id = ANY($1) AND status = 'At Spoke'`, [orders.map((o) => o.id)])
  })
  arrive = (me: Me, id: string) => this.change(me, id, async (sql, t) => {
    rule(t.status === 'In transit', 'Only a transfer on the way can arrive.')
    if (me.id !== t.riderId) atPlace(me, t.cityId, t.toId)
    await sql.many(`UPDATE transfers SET status = 'Arrived' WHERE id = $1`, [id])
    await tellStaff(sql, me, 'Transfer arrival', { roles: ['store', 'production'], cityId: t.cityId, locationId: t.toId }, { transfer_id: t.code }, '/production/handover')
  })
  /** Counts must match exactly. A different count is recorded and blocks the transfer until a recount agrees. */
  async receive(me: Me, id: string, c: z.infer<typeof count>) {
    let received = true
    const transfer = await this.change(me, id, async (sql, t, orders) => {
      rule(['In transit', 'Arrived', 'Count mismatch'].includes(t.status), t.status === 'Completed' ? 'This transfer is already received.' : 'The sender must hand over first.')
      rule(me.id !== t.riderId && me.id !== t.senderAck?.employeeId, 'The sender, the rider and the receiver must be different people.')
      atPlace(me, t.cityId, t.toId)
      if (c.bags !== t.expectedBags) {
        received = false
        await sql.many(`UPDATE transfers SET status = 'Count mismatch', received_bags = $2, note = $3 WHERE id = $1`, [id, c.bags, c.note])
        return audit(sql, me, 'Order', 'Handover blocked: count mismatch', t.code, { before: `${t.expectedBags} expected`, after: `${c.bags} received`, reason: c.note, cityId: t.cityId })
      }
      await sql.many(`UPDATE transfers SET status = 'Completed', received_bags = $2, receiver_id = $3, received_at = now(), note = $4 WHERE id = $1`, [id, c.bags, me.id, c.note])
      await sql.many('UPDATE transfer_orders SET open = false WHERE transfer_id = $1', [id])
      for (const o of orders) {
        await sql.many(`UPDATE orders SET location_id = $2, stage = CASE WHEN stage = 'In Transit to Hub' THEN 'Inspection' ELSE stage END WHERE id = $1`, [o.id, t.toId])
        await orderEvent(sql, me, o.id, t.kind === 'Spoke → Hub' ? 'Received at Hub' : 'Received at Spoke for collection', t.code, t.kind === 'Spoke → Hub')
        if (t.kind === 'Hub → Spoke') await tellOrderCustomer(sql, 'Order ready', o.id)
      }
      await sql.many(`UPDATE bags SET status = 'Received at Hub', location_id = $2 WHERE order_id = ANY($1) AND status = 'In transit'`, [orders.map((o) => o.id), t.toId])
    })
    return { received, transfer }
  }
  cancel(me: Me, id: string, why: string) {
    if (isRiderOnly(me)) throw new ForbiddenException('Riders cannot cancel transfers.')
    return this.change(me, id, async (sql, t) => {
      rule(t.status === 'Scheduled', 'Only a transfer that has not left can be cancelled.')
      await sql.many(`UPDATE transfers SET status = 'Cancelled', note = $2 WHERE id = $1`, [id, why])
      await sql.many('UPDATE transfer_orders SET open = false WHERE transfer_id = $1', [id])
      await audit(sql, me, 'Order', 'Transfer cancelled', t.code, { reason: why, cityId: t.cityId })
    })
  }
}

@Controller('transfers')
export class TransfersController {
  constructor(@Inject(TransfersService) private readonly transfers: TransfersService) {}
  @Can('Transfers', 'view') @Get()
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.transfers.list(me, q) }
  @Can('Transfers', 'view') @Get(':id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.transfers.get(me, id) }
  @Can('Transfers', 'create') @Post()
  create(@CurrentUser() me: Me, @Body(new Valid(transfer)) b: z.infer<typeof transfer>) { return this.transfers.create(me, b) }
  @Can('Transfers', 'edit') @Post(':id/send') @HttpCode(200)
  send(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(count)) b: z.infer<typeof count>) { return this.transfers.send(me, id, b.bags) }
  @Can('Transfers', 'edit') @Post(':id/arrive') @HttpCode(200)
  arrive(@CurrentUser() me: Me, @Param('id') id: string) { return this.transfers.arrive(me, id) }
  @Can('Transfers', 'edit') @Post(':id/receive') @HttpCode(200)
  receive(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(count)) b: z.infer<typeof count>) { return this.transfers.receive(me, id, b) }
  @Can('Transfers', 'edit') @Post(':id/cancel') @HttpCode(200)
  cancel(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reason)) b: { reason: string }) { return this.transfers.cancel(me, id, b.reason) }
}
