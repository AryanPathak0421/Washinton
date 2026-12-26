/** The dashboard and reports. Days are Indian calendar days. Orders are counted on the day they were received. */
import { Controller, Get, Inject, Injectable, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, can, scopeOf, type Me } from '../common/access.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { Db } from '../db/db.js'
import { ORDER_SCOPE } from '../sales/orders.js'
import { WORK } from './work.js'

const day = z.iso.date('Enter a date.'), indiaDay = (ms: number) => new Date(ms + 19_800_000).toISOString().slice(0, 10)
/** Defaults to the last 30 days. */
const span = { from: day.optional(), to: day.optional(), cityId: z.string().optional(), locationId: z.string().optional() }
const range = z.object(span), customersQuery = z.object({ ...page, ...span })
/** One expression for each way to group orders. `label` is what a person reads. */
const GROUPS = {
  city: ['o.city_id', '(SELECT c.name FROM cities c WHERE c.id = o.city_id)'], hub: ['o.hub_id', '(SELECT l.name FROM locations l WHERE l.id = o.hub_id)'],
  receivedAt: ['o.receiving_location_id', '(SELECT l.name FROM locations l WHERE l.id = o.receiving_location_id)'], type: ['c.type', 'c.type'], intake: ['o.intake', 'o.intake'], fulfilment: ['o.fulfilment', 'o.fulfilment'], stage: ['o.stage', 'o.stage'],
  service: ['o.services[1]', 'o.services[1]'],   // the main service, so that revenue is not counted twice
} as const
const ordersQuery = range.extend({ by: z.enum(Object.keys(GROUPS) as [keyof typeof GROUPS]) }), trendQuery = range.extend({ split: z.enum(['none', 'city', 'type', 'intake']).default('none') })
export type Range = z.infer<typeof range>

/** $1 to $3 are the scope, $4 and $5 the city and location, $6 and $7 the first and last day. */
export const args = (me: Me, r: Range): [boolean, string | null, string | null, string | null, string | null, string, string] => {
  const to = r.to ?? indiaDay(Date.now()), from = r.from ?? indiaDay(Date.parse(`${to}T00:00:00+05:30`) - 29 * 86_400_000)
  rule(from <= to, 'The first day must be before the last day.')
  rule(Date.parse(to) - Date.parse(from) <= 731 * 86_400_000, 'Choose two years or less.')
  return [...scopeOf(me), r.cityId ?? null, r.locationId ?? null, from, to]
}
/** Uses the index on the column, which a cast to date would not. */
export const between = (column: string) => `${column} >= ($6::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND ${column} < (($7::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`
export const ORDERS_AT = `${ORDER_SCOPE} AND ($4::text IS NULL OR o.city_id = $4) AND ($5::text IS NULL OR $5 IN (o.hub_id, o.receiving_location_id))`
export const AT = (t: string, location = `${t}.location_id`) => `($1::boolean OR (${t}.city_id = $2 AND ($3::text IS NULL OR ${location} = $3))) AND ($4::text IS NULL OR ${t}.city_id = $4) AND ($5::text IS NULL OR ${location} = $5)`
const ORDERS = 'FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN order_revenue r ON r.order_id = o.id'
const MEASURES = `count(*) AS orders, COALESCE(sum(r.revenue), 0) AS revenue, COALESCE(sum(o.garment_count), 0) AS garments, COALESCE(sum(o.weight_kg), 0) AS "weightKg", count(DISTINCT o.customer_id) AS customers`

@Injectable()
export class ReportsService {
  constructor(@Inject(Db) private readonly db: Db) {}
  async dashboard(me: Me, r: Range) {
    const v = args(me, r), money = can(me, 'Billing', 'view') || can(me, 'Reports', 'view'), scope = v.slice(0, 5)
    const [period, now, stages, floor, work, cash, trend] = await Promise.all([
      this.db.one<{ revenue: number }>(`SELECT ${MEASURES} ${ORDERS} WHERE ${ORDERS_AT} AND ${between('o.created_at')}`, v),
      this.db.one(`SELECT (SELECT count(*) FROM pickups p WHERE ${AT('p', 'p.hub_id')} AND p.status IN ('Requested', 'Assigned', 'On the way', 'Failed attempt')) AS "pendingPickups", (SELECT count(*) FROM pickups p WHERE ${AT('p', 'p.hub_id')} AND p.status = 'Requested') AS "unassignedPickups",
        (SELECT count(*) FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE ${ORDERS_AT} AND d.status NOT IN ('Delivered', 'Cancelled')) AS "pendingDeliveries", (SELECT count(*) FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE ${ORDERS_AT} AND d.status = 'Failed attempt') AS "failedDeliveries",
        (SELECT count(*) FROM stock s LEFT JOIN locations l ON l.id = s.location_id WHERE ($1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR l.id = $3))) AND ($4::text IS NULL OR l.city_id = $4) AND ($5::text IS NULL OR l.id = $5) AND s.min_qty > 0 AND s.qty <= s.min_qty) AS "lowStock"`, scope),
      this.db.many(`SELECT o.stage, count(*) AS orders FROM orders o WHERE ${ORDERS_AT} AND o.closed_at IS NULL GROUP BY 1 ORDER BY 2 DESC, 1`, scope),
      this.db.many(`SELECT g.stage, count(*) AS garments FROM garments g JOIN orders o ON o.id = g.order_id WHERE ${ORDERS_AT} AND o.closed_at IS NULL GROUP BY 1 ORDER BY 2 DESC, 1`, scope),
      this.db.one(`SELECT count(*) AS open, count(*) FILTER (WHERE state = 'Overdue') AS overdue FROM (${WORK}) w WHERE $5::text IS NULL OR $5 = ANY(w.places)`, scope),
      money ? this.db.one<{ outstanding: number }>(`SELECT COALESCE(sum(greatest(0, v.total - v.credited - v.paid + v.refunded)), 0) AS outstanding FROM invoices v WHERE v.state = 'Issued' AND ${AT('v')}`, scope) : undefined,
      this.trend(me, { ...r, split: 'none' }, money),
    ])
    const { revenue, ...counts } = period!
    return { from: v[5], to: v[6], ...counts, ...(money && { revenue, outstanding: cash!.outstanding }), ...now, work, openByStage: stages, garmentsByStage: floor, trend: trend.points }
  }
  /** Daily up to 31 days, weekly beyond that. Empty periods are kept. */
  async trend(me: Me, q: z.infer<typeof trendQuery>, money = true) {
    const v = args(me, q), step = Date.parse(v[6]) - Date.parse(v[5]) > 30 * 86_400_000 ? 7 : 1, [, label] = q.split === 'none' ? ['', `'All'`] : GROUPS[q.split]
    const points = await this.db.many(`SELECT d::date AS "from", COALESCE(t.series, ${q.split === 'none' ? `'All'` : 'NULL'}) AS series, COALESCE(t.orders, 0) AS orders${money ? ', COALESCE(t.revenue, 0) AS revenue' : ''} FROM generate_series($6::date, $7::date, make_interval(days => $8::int)) d
      LEFT JOIN (SELECT $6::date + ((o.created_at AT TIME ZONE 'Asia/Kolkata')::date - $6::date) / $8::int * $8::int AS start, ${label} AS series, count(*) AS orders, COALESCE(sum(r.revenue), 0) AS revenue ${ORDERS} WHERE ${ORDERS_AT} AND ${between('o.created_at')} GROUP BY 1, 2) t ON t.start = d::date ORDER BY 1, 2`, [...v, step])
    return { from: v[5], to: v[6], stepDays: step, points }
  }
  async orders(me: Me, q: z.infer<typeof ordersQuery>) {
    const v = args(me, q), [key, label] = GROUPS[q.by]
    const [total, rows] = await Promise.all([
      this.db.one(`SELECT ${MEASURES} ${ORDERS} WHERE ${ORDERS_AT} AND ${between('o.created_at')}`, v),
      this.db.many(`SELECT ${key} AS key, ${label} AS label, ${MEASURES} ${ORDERS} WHERE ${ORDERS_AT} AND ${between('o.created_at')} GROUP BY 1, 2 ORDER BY orders DESC, 2`, v),
    ])
    return { from: v[5], to: v[6], by: q.by, total, rows }
  }
  async customers(me: Me, q: z.infer<typeof customersQuery>) {
    const v = args(me, q), list = `SELECT o.customer_id AS id, c.name, c.type, count(*) AS orders, COALESCE(sum(r.revenue), 0) AS revenue, max(o.created_at) AS "lastOrderAt" ${ORDERS} WHERE ${ORDERS_AT} AND ${between('o.created_at')} GROUP BY 1, 2, 3`
    const [rows, often] = await Promise.all([
      this.db.many(`SELECT x.*, count(*) OVER () AS total_rows FROM (${list}) x WHERE $8 = '' OR strpos(lower(x.name), lower($8)) > 0 ORDER BY revenue DESC, orders DESC, id LIMIT $9 OFFSET $10`, [...v, q.q, q.limit, q.offset]),
      this.db.one(`SELECT count(*) FILTER (WHERE orders = 1) AS "1", count(*) FILTER (WHERE orders BETWEEN 2 AND 3) AS "2–3", count(*) FILTER (WHERE orders BETWEEN 4 AND 6) AS "4–6", count(*) FILTER (WHERE orders > 6) AS "7+" FROM (${list}) x`, v),
    ])
    return { from: v[5], to: v[6], ...paged(rows), ordersPerCustomer: often }
  }
  async pickups(me: Me, r: Range) {
    const v = args(me, r), where = `FROM pickups p WHERE ${AT('p', 'p.hub_id')} AND ${between('p.created_at')}`, done = `p.status IN ('Picked up', 'Handed over at Hub')`
    const [total, bySource, byRider, failures] = await Promise.all([
      this.db.one(`SELECT count(*) AS requests, count(*) FILTER (WHERE ${done}) AS collected, count(*) FILTER (WHERE p.status = 'Cancelled') AS cancelled ${where}`, v),
      this.db.many(`SELECT p.source AS label, count(*) AS total ${where} GROUP BY 1 ORDER BY 2 DESC, 1`, v),
      this.db.many(`SELECT p.rider_id AS key, (SELECT e.name FROM employees e WHERE e.id = p.rider_id) AS label, count(*) AS total ${where} AND ${done} GROUP BY 1 ORDER BY 3 DESC, 2`, v),
      this.db.many(`SELECT t.note AS label, count(*) AS total FROM timeline_events t JOIN pickups p ON p.id = t.pickup_id WHERE ${AT('p', 'p.hub_id')} AND ${between('t.at')} AND t.title = 'Attempt failed' GROUP BY 1 ORDER BY 2 DESC, 1`, v),
    ])
    return { from: v[5], to: v[6], total, bySource, byRider, failures }
  }
  /** Counts deliveries completed, and attempts failed, in the period. */
  async deliveries(me: Me, r: Range) {
    const v = args(me, r), join = 'JOIN orders o ON o.id = d.order_id', done = `FROM deliveries d ${join} WHERE ${ORDERS_AT} AND ${between('d.delivered_at')}`, failed = `FROM delivery_attempts a JOIN deliveries d ON d.id = a.delivery_id ${join} WHERE ${ORDERS_AT} AND ${between('a.at')}`
    const [total, attempts, byRider, failures] = await Promise.all([
      this.db.one(`SELECT count(*) AS delivered, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM delivery_attempts a WHERE a.delivery_id = d.id)) AS "firstAttempt" ${done}`, v),
      this.db.one(`SELECT count(*) AS "failedAttempts" ${failed}`, v),
      this.db.many(`SELECT d.rider_id AS key, (SELECT e.name FROM employees e WHERE e.id = d.rider_id) AS label, count(*) AS total ${done} GROUP BY 1 ORDER BY 3 DESC, 2`, v),
      this.db.many(`SELECT a.reason AS label, count(*) AS total ${failed} GROUP BY 1 ORDER BY 2 DESC, 1`, v),
    ])
    return { from: v[5], to: v[6], total: { ...total, ...attempts }, byRider, failures }
  }
  async production(me: Me, r: Range) {
    const v = args(me, r), events = `FROM garment_events x JOIN garments g ON g.id = x.garment_id JOIN orders o ON o.id = g.order_id WHERE ${ORDERS_AT} AND ${between('x.at')}`, scope = v.slice(0, 5)
    const [byStage, byService, qc, reasons, batches] = await Promise.all([
      this.db.many(`SELECT g.stage AS label, count(*) AS total FROM garments g JOIN orders o ON o.id = g.order_id WHERE ${ORDERS_AT} AND o.closed_at IS NULL GROUP BY 1 ORDER BY 2 DESC, 1`, scope),
      this.db.many(`SELECT g.service AS label, count(*) AS total FROM garments g JOIN orders o ON o.id = g.order_id WHERE ${ORDERS_AT} AND ${between('o.created_at')} GROUP BY 1 ORDER BY 2 DESC, 1`, v),
      this.db.one(`SELECT count(*) FILTER (WHERE x.note = 'QC passed') AS passed, count(*) FILTER (WHERE x.title = 'QC failed') AS failed, count(DISTINCT x.garment_id) FILTER (WHERE x.note = 'QC passed' AND g.qc_attempts = 1) AS "passedFirstTime" ${events}`, v),
      this.db.many(`SELECT x.note AS label, count(*) AS total ${events} AND x.title = 'QC failed' GROUP BY 1 ORDER BY 2 DESC, 1`, v),
      this.db.one(`SELECT count(*) AS batches, COALESCE(sum(b.weight_kg), 0) AS "weightKg" FROM batches b WHERE ${AT('b', 'b.hub_id')} AND b.status = 'Completed' AND ${between('b.completed_at')}`, v),
    ])
    return { from: v[5], to: v[6], byStage, byService, qc, qcFailures: reasons, washing: batches }
  }
  /** Stock value is as of now. Use and losses are for the period. */
  async inventory(me: Me, r: Range) {
    const v = args(me, r), at = `($1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR l.id = $3))) AND ($4::text IS NULL OR l.city_id = $4) AND ($5::text IS NULL OR l.id = $5)`, moved = `FROM stock_movements m JOIN items i ON i.id = m.item_id LEFT JOIN locations l ON l.id = m.location_id WHERE ${at} AND ${between('m.at')}`
    const [byCategory, used, losses] = await Promise.all([
      this.db.many(`SELECT i.category AS label, round(sum(s.qty * s.unit_cost), 2) AS value, count(*) FILTER (WHERE s.min_qty > 0 AND s.qty <= s.min_qty) AS low FROM stock s JOIN items i ON i.id = s.item_id LEFT JOIN locations l ON l.id = s.location_id WHERE ${at} GROUP BY 1 ORDER BY 2 DESC, 1`, v.slice(0, 5)),
      this.db.many(`SELECT i.id AS key, i.name AS label, i.unit, -sum(m.qty) AS qty, round(-sum(m.qty * m.unit_cost), 2) AS value ${moved} AND m.type = 'Consumption' GROUP BY 1 ORDER BY 5 DESC, 2 LIMIT 20`, v),
      this.db.many(`SELECT m.type AS label, round(-sum(m.qty * m.unit_cost), 2) AS value ${moved} AND m.type IN ('Damaged', 'Expired', 'Missing') GROUP BY 1 ORDER BY 2 DESC, 1`, v),
    ])
    return { from: v[5], to: v[6], stock: byCategory, mostUsed: used, losses }
  }
  /** Each figure is counted on its own day: invoices when issued, payments when received, refunds when paid, expenses when approved. */
  async finance(me: Me, r: Range) {
    const v = args(me, r), sum = (expr: string, from: string) => `COALESCE((SELECT sum(${expr}) FROM ${from}), 0)`
    const own = can(me, 'Billing', 'view') && v[0] && !r.cityId && !r.locationId
    const [cities, methods, credit, company] = await Promise.all([
      this.db.many(`SELECT c.id AS key, c.name AS label, ${sum('r.revenue', `orders o JOIN order_revenue r ON r.order_id = o.id WHERE o.city_id = c.id AND ${ORDERS_AT} AND ${between('o.created_at')}`)} AS revenue, ${sum('v.taxable', `invoices v WHERE v.city_id = c.id AND ${AT('v')} AND ${between('v.issued_at')}`)} AS invoiced, ${sum('v.cgst + v.sgst', `invoices v WHERE v.city_id = c.id AND ${AT('v')} AND ${between('v.issued_at')}`)} AS tax,
        ${sum('p.amount', `payments p WHERE p.city_id = c.id AND ${AT('p')} AND ${between('p.received_at')}`)} AS collected, ${sum('f.amount', `refunds f JOIN orders o ON o.id = f.order_id WHERE o.city_id = c.id AND ${ORDERS_AT} AND ${between('f.paid_at')}`)} AS refunded, ${sum('e.amount', `expenses e WHERE e.city_id = c.id AND e.status = 'Approved' AND ${AT('e')} AND ${between('e.decided_at')}`)} AS expenses,
        ${sum('greatest(0, v.total - v.credited - v.paid + v.refunded)', `invoices v WHERE v.city_id = c.id AND v.state = 'Issued' AND ${AT('v')}`)} AS outstanding FROM cities c WHERE ($1::boolean OR c.id = $2) AND ($4::text IS NULL OR c.id = $4) AND c.status = 'Active' ORDER BY c.name`, v),
      this.db.many(`SELECT s.method AS label, sum(s.amount) AS total FROM payment_splits s JOIN payments p ON p.id = s.payment_id WHERE ${AT('p')} AND ${between('p.received_at')} GROUP BY 1 ORDER BY 2 DESC`, v),
      this.db.one(`SELECT COALESCE(sum(n.taxable), 0) AS taxable, COALESCE(sum(n.cgst + n.sgst), 0) AS tax FROM credit_notes n JOIN invoices v ON v.id = n.invoice_id WHERE n.status = 'Issued' AND ${AT('v')} AND ${between('n.issued_at')}`, v),
      own ? this.db.one('SELECT (SELECT COALESCE(sum(prepaid_balance), 0) FROM customers) AS "prepaidBalances", (SELECT COALESCE(sum(payable), 0) FROM suppliers) AS "supplierPayable", (SELECT COALESCE(sum(cash_in_hand), 0) FROM riders) AS "cashWithRiders"') : undefined,
    ])
    return { from: v[5], to: v[6], cities, byMethod: methods, creditNotes: credit, ...(company && { company }) }
  }
  /** Demand by PIN code, without customer details. `hasSpoke` shows where a new Spoke could help. */
  async localities(me: Me, r: Range) {
    const v = args(me, r)
    const rows = await this.db.many(`WITH d AS (
        SELECT o.city_id, o.pin, o.locality, 1 AS orders, COALESCE(r.revenue, 0) AS revenue, 0 AS pickups, 0 AS enquiries ${ORDERS} WHERE ${ORDERS_AT} AND ${between('o.created_at')}
        UNION ALL SELECT p.city_id, a.pin, a.locality, 0, 0, 1, 0 FROM pickups p JOIN addresses a ON a.id = p.address_id WHERE ${AT('p', 'p.hub_id')} AND ${between('p.created_at')}
        UNION ALL SELECT e.city_id, e.pin, e.locality, 0, 0, 0, 1 FROM enquiries e WHERE ($1::boolean OR e.city_id = $2) AND ($4::text IS NULL OR e.city_id = $4) AND $5::text IS NULL AND ${between('e.created_at')})
      SELECT d.city_id AS "cityId", c.name AS city, d.pin, mode() WITHIN GROUP (ORDER BY d.locality) AS locality, sum(d.orders) AS orders, sum(d.revenue) AS revenue, sum(d.pickups) AS pickups, sum(d.enquiries) AS enquiries, d.pin = ANY(c.pins) AS covered, EXISTS (SELECT 1 FROM locations l WHERE l.city_id = d.city_id AND l.pin = d.pin AND l.type = 'Spoke' AND l.status = 'Active') AS "hasSpoke"
      FROM d JOIN cities c ON c.id = d.city_id GROUP BY d.city_id, c.name, c.pins, d.pin ORDER BY revenue DESC, orders DESC, d.pin`, v)
    return { from: v[5], to: v[6], rows }
  }
}

@Controller()
export class ReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService) {}
  @Can('Dashboard', 'view') @Get('dashboard')
  dashboard(@CurrentUser() me: Me, @Query(new Valid(range)) q: Range) { return this.reports.dashboard(me, q) }
  @Can('Reports', 'view') @Get('reports/orders')
  orders(@CurrentUser() me: Me, @Query(new Valid(ordersQuery)) q: z.infer<typeof ordersQuery>) { return this.reports.orders(me, q) }
  @Can('Reports', 'view') @Get('reports/trend')
  trend(@CurrentUser() me: Me, @Query(new Valid(trendQuery)) q: z.infer<typeof trendQuery>) { return this.reports.trend(me, q) }
  @Can('Reports', 'view') @Get('reports/customers')
  customers(@CurrentUser() me: Me, @Query(new Valid(customersQuery)) q: z.infer<typeof customersQuery>) { return this.reports.customers(me, q) }
  @Can('Reports', 'view') @Get('reports/pickups')
  pickups(@CurrentUser() me: Me, @Query(new Valid(range)) q: Range) { return this.reports.pickups(me, q) }
  @Can('Reports', 'view') @Get('reports/deliveries')
  deliveries(@CurrentUser() me: Me, @Query(new Valid(range)) q: Range) { return this.reports.deliveries(me, q) }
  @Can('Reports', 'view') @Get('reports/production')
  production(@CurrentUser() me: Me, @Query(new Valid(range)) q: Range) { return this.reports.production(me, q) }
  @Can('Reports', 'view') @Get('reports/inventory')
  inventory(@CurrentUser() me: Me, @Query(new Valid(range)) q: Range) { return this.reports.inventory(me, q) }
  @Can('Reports', 'view') @Get('reports/finance')
  finance(@CurrentUser() me: Me, @Query(new Valid(range)) q: Range) { return this.reports.finance(me, q) }
  @Can('Reports', 'view') @Get('reports/localities')
  localities(@CurrentUser() me: Me, @Query(new Valid(range)) q: Range) { return this.reports.localities(me, q) }
}
