/** Expenses, the cash drawer of each location, and cash held by riders. */
import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, isManager, isOwner, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { inr, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { TODAY, text } from '../org/places.js'
import { money, once, requestId } from '../sales/shared.js'
import { decision } from './credits.js'
import { drawer, positive, total, workplace } from './shared.js'

const CATEGORIES = ['Utilities', 'Fuel', 'Maintenance', 'Local purchase', 'Packaging', 'Return cost', 'Rent', 'Other'] as const, STATUSES = ['Pending', 'Awaiting Owner', 'Approved', 'Rejected'] as const
const expense = z.object({ locationId: z.string().min(1), category: z.enum(CATEGORIES), description: text(500), amount: positive, billAttached: z.boolean().default(false), paidFrom: z.enum(['Cash', 'Bank']).default('Cash'), requestId })
  .refine((e) => e.category !== 'Local purchase' || e.billAttached, { message: 'An emergency local purchase needs the supporting bill.', path: ['billAttached'] })
const closing = z.object({ locationId: z.string().min(1), actual: money, transfers: money.default(0), note: z.string().trim().max(500).default('') })
const handIn = z.object({ amount: positive, locationId: z.string().min(1).nullable().default(null) })
const expenseQuery = z.object({ ...page, status: z.enum(STATUSES).optional(), category: z.enum(CATEGORIES).optional() }), closingQuery = z.object({ ...page, locationId: z.string().optional() })
interface Expense { id: string; code: string; cityId: string; locationId: string; amount: number; paidFrom: string; raisedById: string; status: string }
interface Drawer { locationId: string; opening: number; receipts: number; riderCash: number; expenses: number; refunds: number; expected: number }

const EXPENSE = `SELECT e.id, e.code, e.city_id AS "cityId", e.location_id AS "locationId", e.category, e.description, e.amount, e.paid_from AS "paidFrom", e.bill_attached AS "billAttached", e.raised_by AS "raisedById", (SELECT name FROM employees WHERE id = e.raised_by) AS "raisedBy", e.raised_at AS "raisedAt", e.status, COALESCE((SELECT name FROM employees WHERE id = e.decided_by), '') AS "decidedBy", e.decision_note AS "decisionNote"`
const PLACE = (t: string) => `($1::boolean OR (${t}.city_id = $2 AND ($3::text IS NULL OR ${t}.location_id = $3)))`
const CLOSING = `SELECT c.id, c.location_id AS "locationId", c.city_id AS "cityId", c.date, c.opening, c.receipts, c.rider_cash AS "riderCash", c.expenses, c.refunds, c.transfers, c.expected, c.actual, CASE WHEN c.actual = c.expected THEN 'Closed' ELSE 'Discrepancy' END AS status, c.note, c.closed_by AS "closedBy", c.closed_at AS "closedAt"`
const SUM = (kind: string) => `COALESCE(sum(e.amount) FILTER (WHERE e.kind = '${kind}'), 0)`
/** What a drawer should hold now: the last count, plus and minus everything since. */
const DRAWER = `SELECT d.*, d.opening + d.receipts + d."riderCash" - d.expenses - d.refunds AS expected FROM (SELECT l.id AS "locationId", l.name AS "locationName", l.city_id AS "cityId", COALESCE((SELECT c.actual FROM cash_closings c WHERE c.location_id = l.id ORDER BY c.date DESC LIMIT 1), 0) AS opening, (SELECT max(c.date) FROM cash_closings c WHERE c.location_id = l.id) AS "lastClosedOn",
  ${SUM('Receipt')} AS receipts, ${SUM('Rider cash')} AS "riderCash", ${SUM('Expense')} AS expenses, ${SUM('Refund')} AS refunds FROM locations l LEFT JOIN cash_entries e ON e.location_id = l.id AND e.closing_id IS NULL`

@Injectable()
export class CashService {
  constructor(@Inject(Db) private readonly db: Db) {}
  expenses = async (me: Me, q: z.infer<typeof expenseQuery>) => paged(await this.db.many(`${EXPENSE}, count(*) OVER () AS total_rows FROM expenses e WHERE ${PLACE('e')} AND ($4 = '' OR strpos(lower(e.code || ' ' || e.description), lower($4)) > 0) AND ($5::text IS NULL OR e.status = $5) AND ($6::text IS NULL OR e.category = $6) ORDER BY e.raised_at DESC, e.id LIMIT $7 OFFSET $8`, [...scopeOf(me), q.q, q.status ?? null, q.category ?? null, q.limit, q.offset]))
  private async expense(me: Me, id: string, sql: Sql, lock = '') {
    const e = await sql.one<Expense>(`${EXPENSE} FROM expenses e WHERE ${PLACE('e')} AND e.id = $4 ${lock}`, [...scopeOf(me), id])
    if (!e) throw new NotFoundException('Expense not found.')
    return e
  }
  raise(me: Me, e: z.infer<typeof expense>) {
    return this.db.tx(async (sql) => this.expense(me, await once(sql, me, e.requestId, async () => {
      const at = await workplace(sql, me, e.locationId)
      const row = (await sql.one<{ id: string; code: string }>('INSERT INTO expenses (city_id, location_id, category, description, amount, paid_from, bill_attached, raised_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, code', [at.cityId, at.id, e.category, e.description, e.amount, e.paidFrom, e.billAttached, me.id]))!
      // A manager's own expense is decided by the Owner.
      await tellStaff(sql, me, 'Approval required', { roles: [isManager(me) ? 'owner' : 'manager'], cityId: at.cityId }, { item: `Expense ${row.code} of ${inr(e.amount)}` }, '/finance/expenses')
      return row.id
    }), sql))
  }
  /** City Managers decide within the Owner's limit. Larger amounts, and a manager's own expenses, go to the Owner. */
  decide(me: Me, id: string, d: z.infer<typeof decision>) {
    return this.db.tx(async (sql) => {
      const e = await this.expense(me, id, sql, 'FOR UPDATE OF e'), owner = isOwner(me)
      rule(e.status === 'Pending' || (owner && e.status === 'Awaiting Owner'), e.status === 'Awaiting Owner' ? 'This expense is with the Owner.' : 'This expense is already decided.')
      const { limit } = (await sql.one<{ limit: number | null }>('SELECT expense_approval_limit AS limit FROM company_settings'))!
      if (!owner && (limit === null || e.amount > limit || e.raisedById === me.id)) {
        await sql.many(`UPDATE expenses SET status = 'Awaiting Owner', decision_note = $2 WHERE id = $1`, [id, d.note])
        await tellStaff(sql, me, 'Approval required', { roles: ['owner'], cityId: e.cityId }, { item: `Expense ${e.code} of ${inr(e.amount)}` }, '/finance/expenses')
        return this.expense(me, id, sql)
      }
      const status = d.approved ? 'Approved' : 'Rejected'
      await sql.many('UPDATE expenses SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1', [id, status, me.id, d.note])
      if (d.approved && e.paidFrom === 'Cash') await drawer(sql, me, e.locationId, 'Expense', e.amount, e.code)
      await audit(sql, me, 'Financial', `Expense ${status.toLowerCase()}`, e.code, { before: e.status, after: status, reason: d.note, cityId: e.cityId })
      return this.expense(me, id, sql)
    })
  }

  drawers = (me: Me) => this.db.many(`${DRAWER} WHERE l.status IN ('Active', 'Temporarily Suspended') AND ($1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR l.id = $3))) GROUP BY l.id) d ORDER BY d."locationName"`, scopeOf(me))
  closings = async (me: Me, q: z.infer<typeof closingQuery>) => paged(await this.db.many(`${CLOSING}, count(*) OVER () AS total_rows FROM cash_closings c WHERE ${PLACE('c')} AND ($4::text IS NULL OR c.location_id = $4) ORDER BY c.date DESC, c.location_id LIMIT $5 OFFSET $6`, [...scopeOf(me), q.locationId ?? null, q.limit, q.offset]))
  /** Counts everything since the last closing. A closed day cannot be edited; later cash belongs to the next closing. */
  close(me: Me, c: z.infer<typeof closing>) {
    return this.db.tx(async (sql) => {
      const at = await workplace(sql, me, c.locationId)
      await sql.many('SELECT id FROM locations WHERE id = $1 FOR NO KEY UPDATE', [at.id])
      rule(!(await sql.one(`SELECT 1 FROM cash_closings WHERE location_id = $1 AND date = ${TODAY}`, [at.id])), 'Today’s cash is already closed here. Later cash is counted tomorrow.')
      const entries = (await sql.many<{ id: number }>('SELECT id FROM cash_entries WHERE location_id = $1 AND closing_id IS NULL FOR UPDATE', [at.id])).map((e) => e.id)
      const d = (await sql.one<Drawer>(`${DRAWER} AND e.id = ANY($2) WHERE l.id = $1 GROUP BY l.id) d`, [at.id, entries]))!
      const expected = total([d.expected, -c.transfers])
      rule(expected >= 0 || c.transfers === 0, `The drawer has only ₹${d.expected} to move.`)
      rule(c.actual === expected || c.note, `₹${expected} is expected. Explain the difference before closing.`)
      const row = (await sql.one<{ id: string; date: string }>(`INSERT INTO cash_closings (location_id, city_id, date, opening, receipts, rider_cash, expenses, refunds, transfers, actual, note, closed_by) VALUES ($1, $2, ${TODAY}, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id, date`, [at.id, at.cityId, d.opening, d.receipts, d.riderCash, d.expenses, d.refunds, c.transfers, c.actual, c.note, me.name]))!
      await sql.many('UPDATE cash_entries SET closing_id = $1 WHERE id = ANY($2)', [row.id, entries])
      await audit(sql, me, 'Financial', 'Daily cash closed', `${at.name} ${row.date}`, { before: `₹${expected} expected`, after: `₹${c.actual} counted`, reason: c.note, cityId: at.cityId })
      return sql.one(`${CLOSING} FROM cash_closings c WHERE c.id = $1`, [row.id])
    })
  }
  /** A rider hands in everything they hold, to someone else, who puts it in the drawer. */
  handIn(me: Me, riderId: string, h: z.infer<typeof handIn>) {
    return this.db.tx(async (sql) => {
      const r = await sql.one<{ name: string; cityId: string; cash: number }>('SELECT e.name, e.city_id AS "cityId", r.cash_in_hand AS cash FROM riders r JOIN employees e ON e.id = r.employee_id WHERE r.employee_id = $1 AND ($2::boolean OR e.city_id = $3) FOR UPDATE OF r', [riderId, ...scopeOf(me).slice(0, 2)])
      if (!r) throw new NotFoundException('Rider not found.')
      rule(riderId !== me.id, 'Someone else must receive a rider’s cash.')
      const at = await workplace(sql, me, h.locationId, 'Choose the location whose drawer the cash goes into.')
      rule(at.cityId === r.cityId, 'Choose a location in the rider’s city.')
      rule(r.cash > 0, `${r.name} holds no cash.`)
      rule(h.amount === r.cash, `₹${r.cash} is expected. Record the full amount, or resolve the difference first.`)
      await sql.many('UPDATE riders SET cash_in_hand = 0 WHERE employee_id = $1', [riderId])
      await drawer(sql, me, at.id, 'Rider cash', h.amount, r.name)
      await audit(sql, me, 'Financial', 'Rider cash received', r.name, { before: `₹${h.amount}`, after: '₹0', cityId: r.cityId })
      return { riderId, received: h.amount, locationId: at.id }
    })
  }
}

@Controller()
export class CashController {
  constructor(@Inject(CashService) private readonly cash: CashService) {}
  @Can('Expenses', 'view') @Get('expenses')
  expenses(@CurrentUser() me: Me, @Query(new Valid(expenseQuery)) q: z.infer<typeof expenseQuery>) { return this.cash.expenses(me, q) }
  @Can('Expenses', 'create') @Post('expenses')
  raise(@CurrentUser() me: Me, @Body(new Valid(expense)) b: z.infer<typeof expense>) { return this.cash.raise(me, b) }
  @Can('Expenses', 'approve') @Post('expenses/:id/decide') @HttpCode(200)
  decide(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(decision)) b: z.infer<typeof decision>) { return this.cash.decide(me, id, b) }
  @Can('Billing', 'view') @Get('cash-drawers')
  drawers(@CurrentUser() me: Me) { return this.cash.drawers(me) }
  @Can('Billing', 'view') @Get('cash-closings')
  closings(@CurrentUser() me: Me, @Query(new Valid(closingQuery)) q: z.infer<typeof closingQuery>) { return this.cash.closings(me, q) }
  @Can('Billing', 'create') @Post('cash-closings')
  close(@CurrentUser() me: Me, @Body(new Valid(closing)) b: z.infer<typeof closing>) { return this.cash.close(me, b) }
  @Can('Billing', 'edit') @Post('riders/:id/cash') @HttpCode(200)
  handIn(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(handIn)) b: z.infer<typeof handIn>) { return this.cash.handIn(me, id, b) }
}
