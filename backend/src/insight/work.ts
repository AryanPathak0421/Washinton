/** Every open task with its place, owner, reason and next step, and the time limits it is measured against. Limits count working time only. */
import { Body, Controller, Get, Inject, Injectable, NotFoundException, Param, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged } from '../common/http.js'
import { Db } from '../db/db.js'

const STAGES = ['Pickup', 'Hub inward', 'Inspection', 'Quotation approval', 'Production', 'QC', 'Packing', 'Ready for dispatch', 'Delivery', 'Spoke return'] as const, STATES = ['Overdue', 'Approaching limit', 'On track', 'No limit set'] as const
const mins = z.number().int().min(1, 'The time limit must be above zero.').max(525_600).nullable()
const limit = z.object({ targetMins: mins, warningMins: mins }).refine((r) => r.warningMins === null || (r.targetMins !== null && r.warningMins < r.targetMins), { message: 'The warning window must be shorter than the time limit.', path: ['warningMins'] })
const query = z.object({ ...page, stage: z.enum(STAGES).optional(), state: z.enum(STATES).optional(), cityId: z.string().optional() })

const name = (id: string, otherwise: string) => `COALESCE((SELECT e.name FROM employees e WHERE e.id = ${id}), '${otherwise}')`
const MANAGER = (city: string) => `COALESCE((SELECT e.name FROM cities c JOIN employees e ON e.id = c.manager_id WHERE c.id = ${city}), 'Unassigned')`
const NO_TRANSFER = 'NOT EXISTS (SELECT 1 FROM transfer_orders x WHERE x.order_id = o.id AND x.open)', PLACES = 'ARRAY[o.hub_id, o.receiving_location_id, o.collection_location_id, o.location_id]'
/**
 * clock: when the time limit starts. A pickup or delivery booked for later starts at its booked time.
 * due: its own scheduled or promised time, used while no limit is set.
 */
const TASKS = `
  SELECT 'pickup-' || p.id AS id, 'Pickup' AS stage, p.code AS ref, '/pickups/' || p.id AS link, NULL AS "orderId", p.city_id AS "cityId", p.hub_id AS "locationId", ARRAY[p.hub_id, p.spoke_id] AS places, p.created_at AS since, greatest(p.created_at, p.scheduled_at) AS clock, p.scheduled_at AS due, ${name('p.rider_id', 'Customer Care')} AS responsible,
    CASE p.status WHEN 'Requested' THEN 'No rider assigned' WHEN 'Failed attempt' THEN p.fail_reason ELSE 'Waiting for collection' END AS reason, CASE p.status WHEN 'Requested' THEN 'Assign a rider' WHEN 'Failed attempt' THEN 'Reschedule' ELSE 'Collect garments' END AS action
  FROM pickups p WHERE p.status IN ('Requested', 'Assigned', 'On the way', 'Failed attempt')
  UNION ALL SELECT 'bag-' || p.id, 'Hub inward', p.code, '/pickups/' || p.id, NULL, p.city_id, p.hub_id, ARRAY[p.hub_id, p.spoke_id], b.created_at, b.created_at, NULL, ${name('p.rider_id', 'Unassigned')}, CASE WHEN p.received_bags IS NULL THEN 'Collected bags are not at the Hub yet' ELSE 'Bag count does not match' END, CASE WHEN p.received_bags IS NULL THEN 'Hand over and count' ELSE 'Resolve the count' END
  FROM pickups p JOIN bags b ON b.id = p.bag_id WHERE p.status = 'Picked up'
  UNION ALL SELECT 'transfer-' || t.id, CASE t.kind WHEN 'Hub → Spoke' THEN 'Spoke return' ELSE 'Hub inward' END, t.code, '/production/handover', NULL, t.city_id, t.to_id, ARRAY[t.from_id, t.to_id], COALESCE(t.dispatched_at, t.created_at), COALESCE(t.dispatched_at, t.scheduled_at), CASE WHEN t.status = 'Scheduled' THEN t.scheduled_at END, ${name('t.rider_id', 'Unassigned')},
    CASE t.status WHEN 'Count mismatch' THEN 'Bag count does not match' WHEN 'Arrived' THEN 'Waiting for count' WHEN 'Scheduled' THEN 'Not handed over yet' ELSE 'On the way' END, CASE t.status WHEN 'Count mismatch' THEN 'Resolve the count' WHEN 'Arrived' THEN 'Count and acknowledge' ELSE 'Complete transfer' END
  FROM transfers t WHERE t.status NOT IN ('Completed', 'Cancelled')
  UNION ALL SELECT 'order-' || o.id, CASE o.stage WHEN 'Received at Spoke' THEN 'Hub inward' WHEN 'Awaiting Approval' THEN 'Quotation approval' WHEN 'In Production' THEN 'Production' WHEN 'Quality Control' THEN 'QC' ELSE o.stage END, o.code, '/orders/' || o.id, o.id, o.city_id, CASE o.stage WHEN 'Received at Spoke' THEN o.location_id ELSE o.hub_id END, ${PLACES}, o.stage_since, o.stage_since, o.due_at,
    CASE o.stage WHEN 'Awaiting Approval' THEN 'Customer Care' ELSE ${MANAGER('o.city_id')} END,
    CASE WHEN f.failed THEN 'Garment failed QC' ELSE CASE o.stage WHEN 'Received at Spoke' THEN 'Waiting at the Spoke' WHEN 'Inspection' THEN 'Garments not inspected' WHEN 'Awaiting Approval' THEN CASE WHEN f.approved THEN 'Approved, labels not issued' ELSE 'Customer has not replied' END WHEN 'In Production' THEN 'Garments on the floor' WHEN 'Quality Control' THEN 'QC not complete' ELSE 'Packing scan not complete' END END,
    CASE WHEN f.failed THEN 'Reprocess garment' ELSE CASE o.stage WHEN 'Received at Spoke' THEN 'Schedule a transfer' WHEN 'Inspection' THEN 'Inspect and quote' WHEN 'Awaiting Approval' THEN CASE WHEN f.approved THEN 'Issue QR labels' ELSE 'Follow up with customer' END WHEN 'In Production' THEN 'Move to next stage' WHEN 'Quality Control' THEN 'Check garments' ELSE 'Scan and pack' END END
  FROM orders o CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM garments g WHERE g.order_id = o.id AND g.qc_status = 'Failed') AS failed, EXISTS (SELECT 1 FROM quotations q WHERE q.order_id = o.id AND q.status = 'Approved') AS approved) f WHERE o.stage IN ('Inspection', 'Awaiting Approval', 'In Production', 'Quality Control', 'Packing') OR (o.stage = 'Received at Spoke' AND ${NO_TRANSFER})
  UNION ALL SELECT 'return-' || o.id, 'Spoke return', o.code, '/orders/' || o.id, o.id, o.city_id, o.location_id, ${PLACES}, o.stage_since, o.stage_since, o.due_at, ${MANAGER('o.city_id')}, 'Ready, but not at the collection Spoke', 'Schedule a transfer'
  FROM orders o WHERE o.stage = 'Ready' AND o.collection_location_id <> o.location_id AND ${NO_TRANSFER}
  UNION ALL SELECT 'delivery-' || d.id, CASE d.status WHEN 'To schedule' THEN 'Ready for dispatch' ELSE 'Delivery' END, o.code, '/orders/' || o.id, o.id, o.city_id, o.location_id, ${PLACES}, o.stage_since, CASE WHEN d.status = 'To schedule' THEN o.stage_since ELSE greatest(o.stage_since, d.scheduled_at) END, CASE WHEN d.status = 'To schedule' THEN o.due_at ELSE d.scheduled_at END, ${name('d.rider_id', 'Customer Care')},
    CASE d.status WHEN 'Failed attempt' THEN (SELECT a.reason FROM delivery_attempts a WHERE a.delivery_id = d.id ORDER BY a.id DESC LIMIT 1) WHEN 'To schedule' THEN 'Not scheduled' ELSE d.status END, CASE d.status WHEN 'Failed attempt' THEN 'Reschedule' WHEN 'To schedule' THEN 'Schedule and assign rider' ELSE 'Deliver with OTP' END
  FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE d.status NOT IN ('Delivered', 'Cancelled') AND o.stage IN ('Ready', 'Out for Delivery')`
/** Takes the usual three scope values and a city. */
export const WORK = `SELECT x.*, CASE WHEN x."dueAt" IS NULL THEN 'No limit set' WHEN x."dueAt" < now() THEN 'Overdue' WHEN x."warnAt" <= now() THEN 'Approaching limit' ELSE 'On track' END AS state
  FROM (SELECT w.*, r.sort, working_due(w."locationId", w."cityId", w.clock, r.target_mins - r.warning_mins) AS "warnAt", COALESCE(working_due(w."locationId", w."cityId", w.clock, r.target_mins), w.due) AS "dueAt" FROM (${TASKS}) w JOIN sla_rules r ON r.stage = w.stage WHERE ($1::boolean OR (w."cityId" = $2 AND ($3::text IS NULL OR $3 = ANY(w.places)))) AND ($4::text IS NULL OR w."cityId" = $4)) x`

@Injectable()
export class WorkService {
  constructor(@Inject(Db) private readonly db: Db) {}
  async list(me: Me, q: z.infer<typeof query>) {
    const scope = [...scopeOf(me), q.cityId ?? null]
    const [rows, stages] = await Promise.all([
      this.db.many(`SELECT w.id, w.stage, w.state, w.ref, w.link, w."orderId", w."cityId", w."locationId", l.name AS "locationName", w.since, w."dueAt", w.responsible, w.reason, w.action, count(*) OVER () AS total_rows FROM (${WORK}) w JOIN locations l ON l.id = w."locationId"
        WHERE ($5 = '' OR strpos(lower(w.ref || ' ' || w.responsible || ' ' || w.reason), lower($5)) > 0) AND ($6::text IS NULL OR w.stage = $6) AND ($7::text IS NULL OR w.state = $7) ORDER BY w."dueAt" NULLS LAST, w.since, w.id LIMIT $8 OFFSET $9`, [...scope, q.q, q.stage ?? null, q.state ?? null, q.limit, q.offset]),
      this.db.many(`SELECT r.stage, count(w.id) AS open, count(*) FILTER (WHERE w.state = 'Overdue') AS overdue, count(*) FILTER (WHERE w.state = 'Approaching limit') AS approaching FROM sla_rules r LEFT JOIN (${WORK}) w ON w.stage = r.stage GROUP BY r.stage, r.sort ORDER BY r.sort`, scope),
    ])
    return { ...paged(rows), stages }
  }
  rules = () => this.db.many('SELECT stage, target_mins AS "targetMins", warning_mins AS "warningMins" FROM sla_rules ORDER BY sort')
  save(me: Me, stage: string, r: z.infer<typeof limit>) {
    return this.db.tx(async (sql) => {
      const old = await sql.one<{ target: number | null }>('SELECT target_mins AS target FROM sla_rules WHERE stage = $1 FOR UPDATE', [stage]), say = (v: number | null) => (v === null ? 'Not set' : `${v} min`)
      if (!old) throw new NotFoundException('Stage not found.')
      await sql.many('UPDATE sla_rules SET target_mins = $2, warning_mins = $3 WHERE stage = $1', [stage, r.targetMins, r.warningMins])
      await audit(sql, me, 'Configuration', 'SLA rule changed', stage, { before: say(old.target), after: say(r.targetMins) })
      return { stage, ...r }
    })
  }
}
const AREA = 'SLA & notifications'
@Controller()
export class WorkController {
  constructor(@Inject(WorkService) private readonly work: WorkService) {}
  @Can(AREA, 'view') @Get('work-items')
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.work.list(me, q) }
  @Can(AREA, 'view') @Get('sla-rules')
  rules() { return this.work.rules() }
  @Can(AREA, 'edit') @Put('sla-rules/:stage')
  save(@CurrentUser() me: Me, @Param('stage') stage: string, @Body(new Valid(limit)) b: z.infer<typeof limit>) { return this.work.save(me, stage, b) }
}
