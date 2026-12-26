/** Garments from the QR label to Ready: the stage board, QC and packing. */
import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, atPlace, isManager, scopeOf, type Me } from '../common/access.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { tellOrderCustomer, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { GARMENT, type Garment } from '../sales/inspection.js'
import { OrdersService, ensureDelivery, ensureInvoice } from '../sales/orders.js'
import { orderEvent } from '../sales/shared.js'
import { FLOOR, STAGES, type Section } from './machines.js'

const QC_REASONS = ['Stain still visible', 'Poor finishing', 'Odour', 'Colour bleed', 'Damage found', 'Not fully dry'] as const
/** After this many checks without a pass, a manager decides. */
const MAX_QC_ATTEMPTS = 2
export const garmentIds = z.array(z.string().min(1)).min(1, 'Select at least one garment.').max(500).transform((v) => [...new Set(v)])
/** `from` is the stage on the sender's screen, so that two people pressing Move together cannot move a garment twice. */
const move = z.object({ garmentIds, from: z.string().min(1), sectionId: z.string().min(1).nullable().default(null) })
const qc = z.discriminatedUnion('passed', [z.object({ passed: z.literal(true) }), z.object({ passed: z.literal(false), reason: z.enum(QC_REASONS, 'Choose what failed.') })])
const reprocess = z.object({ to: z.enum(['Sorting', 'Drying', 'Finishing / Ironing']), note: z.string().trim().max(500).default('') })
const scan = z.object({ code: z.string().trim().min(1, 'Scan a label.').max(60) })
const query = z.object({ ...page, stage: z.enum(STAGES).optional(), sectionId: z.string().optional(), hubId: z.string().optional(), orderId: z.string().optional(), batchId: z.string().optional(), qcStatus: z.enum(['Pending', 'Passed', 'Failed']).optional() })
const SCOPE = '($1::boolean OR (g.city_id = $2 AND ($3::text IS NULL OR g.hub_id = $3)))'

@Injectable()
export class FloorService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(OrdersService) private readonly orders: OrdersService) {}
  async list(me: Me, q: z.infer<typeof query>) {
    const from = `WHERE ${SCOPE} AND ($4 = '' OR strpos(lower(g.code), lower($4)) > 0) AND ($5::text IS NULL OR g.stage = $5) AND ($6::text IS NULL OR g.section_id = $6) AND ($7::text IS NULL OR g.hub_id = $7) AND ($8::text IS NULL OR g.order_id = $8) AND ($9::text IS NULL OR g.batch_id = $9) AND ($10::text IS NULL OR g.qc_status = $10)`
    return paged(await this.db.many(`${GARMENT.replace(' FROM garments g', ', (SELECT o.code FROM orders o WHERE o.id = g.order_id) AS "orderCode", count(*) OVER () AS total_rows FROM garments g')} ${from} ORDER BY g.stage_since, g.order_id, g.number LIMIT $11 OFFSET $12`, [...scopeOf(me), q.q, q.stage ?? null, q.sectionId ?? null, q.hubId ?? null, q.orderId ?? null, q.batchId ?? null, q.qcStatus ?? null, q.limit, q.offset]))
  }
  async get(me: Me, id: string, sql: Sql = this.db) {
    const g = await sql.one<Garment>(`${GARMENT} WHERE ${SCOPE} AND g.id = $4`, [...scopeOf(me), id])
    if (!g) throw new NotFoundException('Garment not found.')
    return { ...g, history: await sql.many('SELECT at, title, by, note FROM garment_events WHERE garment_id = $1 ORDER BY id', [id]) }
  }
  /** How many garments are at each stage of each Hub, for the board's headings. */
  summary = (me: Me) => this.db.many(`SELECT g.hub_id AS "hubId", g.stage AS "standardStage", g.section_id AS "sectionId", count(*) AS garments, sum(g.weight_kg) AS "weightKg", min(g.stage_since) AS "oldestSince" FROM garments g JOIN orders o ON o.id = g.order_id WHERE ${SCOPE} AND o.closed_at IS NULL AND g.code IS NOT NULL GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, scopeOf(me))

  /** Locks the orders, always in the same sequence, then reads the garments. Refuses garments of another Hub. */
  async lock(sql: Sql, me: Me, ids: string[]) {
    await sql.many('SELECT id FROM orders WHERE id IN (SELECT order_id FROM garments WHERE id = ANY($1)) ORDER BY id FOR UPDATE', [ids])
    const list = await sql.many<Garment>(`${GARMENT} WHERE ${SCOPE} AND g.id = ANY($4) ORDER BY g.id`, [...scopeOf(me), ids])
    if (list.length !== ids.length) throw new NotFoundException('Some of these garments were not found.')
    return list
  }
  async setStage(sql: Sql, me: Me, ids: string[], stage: (typeof STAGES)[number], section: Section | null = null, note = '') {
    if (!ids.length) return
    await sql.many('UPDATE garments SET stage = $2, section_id = $3, stage_since = now() WHERE id = ANY($1)', [ids, stage, section?.id ?? null])
    await sql.many('INSERT INTO garment_events (garment_id, title, by, note) SELECT unnest($1::text[]), $2, $3, $4', [ids, section?.name ?? stage, me.name, note])
  }
  /** The order follows its slowest garment. Held garments do not count. */
  async syncOrders(sql: Sql, me: Me, list: Garment[]) {
    for (const id of new Set(list.map((g) => g.orderId))) {
      const stages = (await sql.many<{ stage: string }>(`SELECT DISTINCT stage FROM garments WHERE order_id = $1 AND stage <> 'Held'`, [id])).map((r) => r.stage)
      const stage = stages.some((s) => (FLOOR as readonly string[]).includes(s)) ? 'In Production' : stages.includes('QC') ? 'Quality Control' : 'Packing'
      if (await sql.one(`UPDATE orders SET stage = $2 WHERE id = $1 AND stage <> $2 AND stage IN ('In Production', 'Quality Control', 'Packing') RETURNING id`, [id, stage])) await orderEvent(sql, me, id, `Moved to ${stage.toLowerCase()}`, '', true)
    }
  }

  /** Labels every approved garment and sends it to sorting. This is the moment production starts. */
  issueLabels(me: Me, orderId: string) {
    return this.db.tx(async (sql) => {
      const o = await this.orders.lock(sql, me, orderId)
      atPlace(me, o.cityId, o.hubId)
      rule(!o.closedAt, 'This order is closed.')
      const list = (await sql.many<Garment>(`${GARMENT} WHERE g.order_id = $1 AND g.code IS NULL AND g.stage <> 'Held' ORDER BY g.number`, [orderId]))
      rule(list.length, 'Every approved garment already has a QR label.')
      rule(o.stage === 'Awaiting Approval' && (await sql.one(`SELECT 1 FROM quotations WHERE order_id = $1 AND status = 'Approved'`, [orderId])), 'The customer has not approved the quotation yet.')
      rule(list.every((g) => g.inspected && g.stage === 'Awaiting Approval'), 'Hub inspection is not complete for every garment.')
      await sql.many(`UPDATE garments SET code = 'G-' || $2::text || '-' || lpad(number::text, greatest(2, length(number::text)), '0'), qr_prints = 1, stage = 'Sorting' WHERE id = ANY($1)`, [list.map((g) => g.id), o.number])
      await this.setStage(sql, me, list.map((g) => g.id), 'Sorting', null, 'QR label issued')
      await sql.many(`UPDATE orders SET stage = 'In Production' WHERE id = $1`, [orderId])
      await sql.many(`UPDATE bags SET status = 'Emptied' WHERE order_id = $1`, [orderId])
      await orderEvent(sql, me, orderId, 'Garment QR labels issued', `${list.length} labels`, true)
      await orderEvent(sql, me, orderId, 'Processing started')
      return sql.many(`${GARMENT} WHERE g.order_id = $1 ORDER BY g.number`, [orderId])
    })
  }
  /** One garment that already has its label. */
  private change(me: Me, id: string, work: (sql: Sql, g: Garment) => Promise<unknown>) {
    return this.db.tx(async (sql) => {
      const [g] = await this.lock(sql, me, [id])
      rule(g!.code, 'This garment has no QR label yet.')
      await work(sql, g!)
      return this.get(me, id, sql)
    })
  }
  reprint = (me: Me, id: string) => this.change(me, id, async (sql) => {
    await sql.many('UPDATE garments SET qr_prints = qr_prints + 1 WHERE id = $1', [id])
    await sql.many(`INSERT INTO garment_events (garment_id, title, by) VALUES ($1, 'QR label reprinted', $2)`, [id, me.name])
  })

  /** Moves garments to their next stage, or into a custom section. */
  move(me: Me, m: z.infer<typeof move>) {
    return this.db.tx(async (sql) => {
      const list = await this.lock(sql, me, m.garmentIds)
      rule(list.every((g) => g.stage === m.from), 'Some of these garments have already moved. Refresh and select them again.')
      rule(list.every((g) => !g.batchId), 'Garments in a wash batch move with their batch.')
      const at = list[0]!.standardStage
      if (m.sectionId) {
        const s = await sql.one<Section>('SELECT id, name, after, hub_id AS "hubId" FROM production_sections WHERE id = $1 FOR SHARE', [m.sectionId])
        rule(s, 'This section no longer exists.')
        rule(list.every((g) => g.standardStage === s.after && g.sectionId !== s.id && (!s.hubId || s.hubId === g.hubId)), `Only garments in ${s.after.toLowerCase()} at the section’s Hub can move to ${s.name}.`)
        await this.setStage(sql, me, m.garmentIds, s.after as (typeof STAGES)[number], s)
      } else {
        // Garments that need no wash go straight from sorting to finishing.
        rule(at !== 'Sorting' || list.every((g) => g.service === 'Steam Iron'), 'Garments that need a wash go into a wash batch.')
        const next = at === 'Sorting' || at === 'Drying' ? 'Finishing / Ironing' : at === 'Finishing / Ironing' ? 'QC' : null
        rule(next, `Garments in ${m.from} cannot be moved from here.`)
        await this.setStage(sql, me, m.garmentIds, next)
        if (next === 'QC') await sql.many(`UPDATE garments SET qc_status = 'Pending' WHERE id = ANY($1)`, [m.garmentIds])
        await this.syncOrders(sql, me, list)
      }
      return { moved: list.length }
    })
  }
  checkQuality = (me: Me, id: string, r: z.infer<typeof qc>) => this.change(me, id, async (sql, g) => {
    rule(g.stage === 'QC' && g.qcStatus === 'Pending', 'This garment is not waiting for QC.')
    await sql.many('UPDATE garments SET qc_status = $2, qc_attempts = qc_attempts + 1, qc_reason = $3 WHERE id = $1', [id, r.passed ? 'Passed' : 'Failed', r.passed ? '' : r.reason])
    if (r.passed) {
      await this.setStage(sql, me, [id], 'Folding / Packing', null, 'QC passed')
      await this.syncOrders(sql, me, [g])
    } else await sql.many(`INSERT INTO garment_events (garment_id, title, by, note) VALUES ($1, 'QC failed', $2, $3)`, [id, me.name, r.reason])
    if (!r.passed && g.qcAttempts + 1 === MAX_QC_ATTEMPTS) await tellStaff(sql, me, 'QC escalation', { roles: ['manager'], cityId: g.cityId }, { garment_id: g.code! }, '/production/reprocessing')
  })
  /** The garment keeps its label and goes back to the floor. */
  reprocess = (me: Me, id: string, r: z.infer<typeof reprocess>) => this.change(me, id, async (sql, g) => {
    rule(g.stage === 'QC' && g.qcStatus === 'Failed', 'Only a garment that failed QC can be reprocessed.')
    if (g.qcAttempts >= MAX_QC_ATTEMPTS && !isManager(me)) throw new ForbiddenException('QC failed twice. The City Manager must decide the next step.')
    await sql.many(`UPDATE garments SET qc_status = 'Pending' WHERE id = $1`, [id])
    await this.setStage(sql, me, [id], r.to, null, `Reprocess. ${r.note}`.trim())
    await this.syncOrders(sql, me, [g])
  })

  async packing(me: Me, orderId: string, sql: Sql = this.db) {
    await this.orders.get(me, orderId, sql)
    const garments = await sql.many<Garment>(`${GARMENT} WHERE g.order_id = $1 ORDER BY g.number`, [orderId]), list = garments.filter((g) => g.stage !== 'Held'), scanned = list.filter((g) => g.packScanned).length
    return { total: list.length, scanned, qcPassed: list.filter((g) => g.qcStatus === 'Passed').length, held: garments.length - list.length, ok: list.length > 0 && scanned === list.length, garments }
  }
  scan(me: Me, orderId: string, code: string) {
    return this.db.tx(async (sql) => {
      const o = await this.orders.lock(sql, me, orderId)
      atPlace(me, o.cityId, o.hubId)
      const g = await sql.one<Garment>(`${GARMENT} WHERE g.order_id = $1 AND lower(g.code) = lower($2)`, [orderId, code])
      rule(g, `${code} does not belong to this order.`)
      rule(!g.packScanned, `${g.code} is already scanned.`)
      rule(g.stage === 'Folding / Packing', `${g.code} has not passed QC and cannot be packed.`)
      await sql.many('UPDATE garments SET pack_scanned = true WHERE id = $1', [g.id])
      return this.packing(me, orderId, sql)
    })
  }
  ready(me: Me, orderId: string) {
    return this.db.tx(async (sql) => {
      const o = await this.orders.lock(sql, me, orderId)
      atPlace(me, o.cityId, o.hubId)
      rule(o.stage === 'Packing', 'Only an order in packing can be marked Ready.')
      const p = await this.packing(me, orderId, sql)
      rule(p.ok, `Only ${p.scanned} of ${p.total} garments are scanned. Scan every garment first.`)
      await this.setStage(sql, me, p.garments.filter((g) => g.stage !== 'Held').map((g) => g.id), 'Ready')
      await sql.many(`UPDATE orders SET stage = 'Ready' WHERE id = $1`, [orderId])
      await ensureInvoice(sql, orderId)
      await ensureDelivery(sql, orderId)
      await orderEvent(sql, me, orderId, 'Ready')
      // For Spoke collection the customer hears once the garments are at the Spoke.
      if (o.fulfilment !== 'Spoke Collection' || o.destinationId === o.locationId) await tellOrderCustomer(sql, 'Order ready', orderId)
      return this.orders.get(me, orderId, sql)
    })
  }
}

@Controller()
export class FloorController {
  constructor(@Inject(FloorService) private readonly floor: FloorService) {}
  @Can('Garments', 'view') @Get('garments')
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.floor.list(me, q) }
  @Can('Garments', 'view') @Get('garments/:id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.floor.get(me, id) }
  @Can('Production', 'view') @Get('production/summary')
  summary(@CurrentUser() me: Me) { return this.floor.summary(me) }
  @Can('Garments', 'create') @Post('orders/:id/labels') @HttpCode(200)
  labels(@CurrentUser() me: Me, @Param('id') id: string) { return this.floor.issueLabels(me, id) }
  @Can('Garments', 'edit') @Post('garments/:id/reprint') @HttpCode(200)
  reprint(@CurrentUser() me: Me, @Param('id') id: string) { return this.floor.reprint(me, id) }
  @Can('Production', 'edit') @Post('production/move') @HttpCode(200)
  move(@CurrentUser() me: Me, @Body(new Valid(move)) b: z.infer<typeof move>) { return this.floor.move(me, b) }
  @Can('Quality control', 'edit') @Post('garments/:id/qc') @HttpCode(200)
  qc(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(qc)) b: z.infer<typeof qc>) { return this.floor.checkQuality(me, id, b) }
  @Can('Quality control', 'edit') @Post('garments/:id/reprocess') @HttpCode(200)
  reprocess(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reprocess)) b: z.infer<typeof reprocess>) { return this.floor.reprocess(me, id, b) }
  @Can('Production', 'view') @Get('orders/:id/packing')
  packing(@CurrentUser() me: Me, @Param('id') id: string) { return this.floor.packing(me, id) }
  @Can('Production', 'edit') @Post('orders/:id/pack-scan') @HttpCode(200)
  scan(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(scan)) b: z.infer<typeof scan>) { return this.floor.scan(me, id, b.code) }
  @Can('Production', 'edit') @Post('orders/:id/ready') @HttpCode(200)
  ready(@CurrentUser() me: Me, @Param('id') id: string) { return this.floor.ready(me, id) }
}
