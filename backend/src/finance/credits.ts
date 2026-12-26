/** Credit notes and refunds. An issued credit note lowers what the customer owes; a refund pays money back. */
import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, ownerOnly, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { inr, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { text } from '../org/places.js'
import { ORDER_SCOPE, OrdersService } from '../sales/orders.js'
import { requestId, once } from '../sales/shared.js'
import { INVOICE_SCOPE, METHODS, drawer, lockInvoice, minus, needsRef, nextNumber, positive, prepaid, ref, syncOrder, total, workplace, type Invoice } from './shared.js'

const creditNote = z.object({ invoiceId: z.string().min(1), amount: positive, reason: text(500) })
const refund = z.object({ orderId: z.string().min(1), kind: z.enum(['Refund', 'Compensation']), amount: positive, reason: text(500), requestId })
export const decision = z.object({ approved: z.boolean(), note: z.string().trim().max(500).default('') }).refine((d) => d.approved || d.note, { message: 'Enter a reason for rejecting.', path: ['note'] })
const payout = z.object({ method: z.enum(METHODS), ref, locationId: z.string().min(1).nullable().default(null) }).refine((s) => !needsRef(s.method) || s.ref, { message: 'Enter the transaction reference.', path: ['ref'] })
const creditQuery = z.object({ ...page, status: z.enum(['Draft', 'Issued', 'Cancelled']).optional() }), refundQuery = z.object({ ...page, status: z.enum(['Awaiting Owner', 'Approved', 'Rejected', 'Paid']).optional(), kind: z.enum(['Refund', 'Compensation']).optional() })
interface CreditNote { id: string; code: string | null; invoiceId: string; amount: number; status: string; refundId: string | null }
interface Refund { id: string; code: string; orderId: string; invoiceId: string | null; customerId: string; cityId: string; kind: 'Refund' | 'Compensation'; amount: number; reason: string; status: string }

const CREDIT = `SELECT n.id, n.code, n.invoice_id AS "invoiceId", v.code AS "invoiceCode", v.customer_id AS "customerId", (SELECT c.name FROM customers c WHERE c.id = v.customer_id) AS "customerName", v.city_id AS "cityId", n.refund_id AS "refundId", n.amount, n.taxable, n.cgst, n.sgst, n.reason, n.status, n.created_by AS "createdBy", n.created_at AS "createdAt", n.issued_at AS "issuedAt"`
const REFUND = `SELECT r.id, r.code, r.order_id AS "orderId", o.code AS "orderCode", r.invoice_id AS "invoiceId", o.customer_id AS "customerId", (SELECT c.name FROM customers c WHERE c.id = o.customer_id) AS "customerName", o.city_id AS "cityId", r.kind, r.amount, r.reason, (SELECT e.name FROM employees e WHERE e.id = r.raised_by) AS "raisedBy", r.raised_at AS "raisedAt", r.status, r.decision_note AS "decisionNote", r.method, r.ref, r.paid_at AS "paidAt"`

@Injectable()
export class CreditsService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(OrdersService) private readonly orders: OrdersService) {}
  creditNotes = async (me: Me, q: z.infer<typeof creditQuery>) => paged(await this.db.many(`${CREDIT}, count(*) OVER () AS total_rows FROM credit_notes n JOIN invoices v ON v.id = n.invoice_id WHERE ${INVOICE_SCOPE} AND ($4 = '' OR strpos(lower(COALESCE(n.code, '') || ' ' || v.code), lower($4)) > 0) AND ($5::text IS NULL OR n.status = $5) ORDER BY n.created_at DESC, n.id LIMIT $6 OFFSET $7`, [...scopeOf(me), q.q, q.status ?? null, q.limit, q.offset]))
  private async credit(me: Me, id: string, sql: Sql) {
    const n = await sql.one<CreditNote>(`${CREDIT} FROM credit_notes n JOIN invoices v ON v.id = n.invoice_id WHERE ${INVOICE_SCOPE} AND n.id = $4`, [...scopeOf(me), id])
    if (!n) throw new NotFoundException('Credit note not found.')
    return n
  }
  /** Splits the amount into value and tax in the invoice's own proportion. The invoice must be locked. */
  private async draft(sql: Sql, me: Me, v: Invoice, amount: number, reason: string, refundId: string | null = null) {
    rule(v.status !== 'Draft' && v.status !== 'Cancelled', 'Credit notes are for issued invoices only.')
    const drafts = (await sql.one<{ sum: number }>(`SELECT COALESCE(sum(amount), 0) AS sum FROM credit_notes WHERE invoice_id = $1 AND status = 'Draft'`, [v.id]))!.sum, left = total([v.total, -v.credited, -drafts])
    rule(amount <= left, `Only ₹${left} of ${v.code} can still be credited.`)
    return (await sql.one<{ id: string }>(`INSERT INTO credit_notes (invoice_id, refund_id, amount, taxable, cgst, sgst, reason, created_by) SELECT v.id, $2, $3::numeric, t.x, t.c, $3::numeric - t.x - t.c, $4, $5 FROM invoices v, LATERAL (SELECT round($3::numeric * v.taxable / v.total, 2) AS x, round($3::numeric * v.cgst / v.total, 2) AS c) t WHERE v.id = $1 RETURNING id`, [v.id, refundId, amount, reason, me.name]))!.id
  }
  private async issue(sql: Sql, me: Me, v: Invoice, id: string, amount: number) {
    await sql.many('UPDATE invoices SET credited = credited + $2 WHERE id = $1', [v.id, amount])
    await syncOrder(sql, v.id)
    const code = await nextNumber(sql, 'credit note')
    await sql.many(`UPDATE credit_notes SET status = 'Issued', code = $2, issued_at = now() WHERE id = $1`, [id, code])
    await audit(sql, me, 'Financial', 'Credit note issued', code, { after: `₹${amount} on ${v.code}`, cityId: v.cityId })
  }
  createCredit = (me: Me, c: z.infer<typeof creditNote>) => this.db.tx(async (sql) => this.credit(me, await this.draft(sql, me, await lockInvoice(sql, me, c.invoiceId), c.amount, c.reason), sql))
  decideCredit(me: Me, id: string, issue: boolean) {
    return this.db.tx(async (sql) => {
      const v = await lockInvoice(sql, me, (await this.credit(me, id, sql)).invoiceId), n = await this.credit(me, id, sql)
      rule(n.status === 'Draft', 'Only a draft credit note can be changed.')
      if (issue) await this.issue(sql, me, v, id, n.amount)
      else await sql.many(`UPDATE credit_notes SET status = 'Cancelled' WHERE id = $1`, [id])
      return this.credit(me, id, sql)
    })
  }

  refunds = async (me: Me, q: z.infer<typeof refundQuery>) => paged(await this.db.many(`${REFUND}, count(*) OVER () AS total_rows FROM refunds r JOIN orders o ON o.id = r.order_id WHERE ${ORDER_SCOPE} AND ($4 = '' OR strpos(lower(r.code || ' ' || o.code), lower($4)) > 0) AND ($5::text IS NULL OR r.status = $5) AND ($6::text IS NULL OR r.kind = $6) ORDER BY r.raised_at DESC, r.id LIMIT $7 OFFSET $8`, [...scopeOf(me), q.q, q.status ?? null, q.kind ?? null, q.limit, q.offset]))
  private async refund(me: Me, id: string, sql: Sql, lock = '') {
    const r = await sql.one<Refund>(`${REFUND} FROM refunds r JOIN orders o ON o.id = r.order_id WHERE ${ORDER_SCOPE} AND r.id = $4 ${lock}`, [...scopeOf(me), id])
    if (!r) throw new NotFoundException('Refund request not found.')
    return r
  }
  private openRefunds = async (sql: Sql, invoiceId: string, statuses: string[], except = '') => (await sql.one<{ sum: number }>('SELECT COALESCE(sum(amount), 0) AS sum FROM refunds WHERE invoice_id = $1 AND status = ANY($2) AND id <> $3', [invoiceId, statuses, except]))!.sum

  raise(me: Me, r: z.infer<typeof refund>) {
    return this.db.tx(async (sql) => this.refund(me, await once(sql, me, r.requestId, async () => {
      const o = await this.orders.get(me, r.orderId, sql)
      let invoiceId: string | null = null
      if (r.kind === 'Refund') {
        const found = await sql.one<{ id: string }>('SELECT invoice_id AS id FROM invoice_orders WHERE order_id = $1', [r.orderId])
        rule(found, 'Nothing has been paid on this order.')
        const v = await lockInvoice(sql, me, invoiceId = found.id), left = total([v.paid, -v.refunded, -(await this.openRefunds(sql, v.id, ['Awaiting Owner', 'Approved']))])
        rule(r.amount <= left, left > 0 ? `Only ₹${left} can still be refunded.` : 'Nothing is left to refund on this order.')
      }
      const row = (await sql.one<{ id: string; code: string }>('INSERT INTO refunds (order_id, invoice_id, kind, amount, reason, raised_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, code', [r.orderId, invoiceId, r.kind, r.amount, r.reason, me.id]))!
      await audit(sql, me, 'Financial', `${r.kind} requested`, row.code, { after: `₹${r.amount}`, reason: r.reason, cityId: o.cityId })
      await tellStaff(sql, me, 'Approval required', { roles: ['owner'], cityId: o.cityId }, { item: `${r.kind} ${row.code} of ${inr(r.amount)}` }, '/finance/refunds')
      return row.id
    }), sql))
  }
  private change(me: Me, id: string, work: (sql: Sql, r: Refund, v: Invoice | null) => Promise<unknown>) {
    return this.db.tx(async (sql) => {
      const { invoiceId } = await this.refund(me, id, sql), v = invoiceId ? await lockInvoice(sql, me, invoiceId) : null
      await work(sql, await this.refund(me, id, sql, 'FOR UPDATE OF r'), v)
      return this.refund(me, id, sql)
    })
  }
  /**
   * Approving a refund also issues the credit note behind it. Money the customer is already owed from an earlier
   * credit note is used first. If the invoice cannot be credited that far, the approval is refused as a whole.
   */
  decide(me: Me, id: string, d: z.infer<typeof decision>) {
    ownerOnly(me, 'Refunds and compensation need the Owner’s approval.')
    return this.change(me, id, async (sql, r, v) => {
      rule(r.status === 'Awaiting Owner', 'This request is already decided.')
      if (d.approved && v) {
        const free = Math.max(0, minus(v.owed, await this.openRefunds(sql, v.id, ['Approved'], id))), needed = minus(r.amount, free)
        if (needed > 0) await this.issue(sql, me, v, await this.draft(sql, me, v, needed, r.reason, id), needed)
      }
      await sql.many('UPDATE refunds SET status = $2, decided_by = $3, decision_note = $4 WHERE id = $1', [id, d.approved ? 'Approved' : 'Rejected', me.id, d.note])
      await audit(sql, me, 'Financial', `${r.kind} ${d.approved ? 'approved' : 'rejected'}`, r.code, { before: r.status, after: d.approved ? 'Approved' : 'Rejected', reason: d.note, cityId: r.cityId })
    })
  }
  payOut = (me: Me, id: string, p: z.infer<typeof payout>) => this.change(me, id, async (sql, r, v) => {
    rule(r.status === 'Approved', r.status === 'Paid' ? 'This is already paid.' : 'Only an approved request can be paid.')
    if (p.method === 'Prepaid') await prepaid(sql, me, r.customerId, 'Refund', r.amount, 'Prepaid', r.code)
    if (p.method === 'Cash') await drawer(sql, me, (await workplace(sql, me, p.locationId, 'Choose the location whose drawer the cash comes from.')).id, 'Refund', r.amount, r.code)
    if (v) {
      await sql.many('UPDATE invoices SET refunded = refunded + $2 WHERE id = $1', [v.id, r.amount])
      await syncOrder(sql, v.id)
    }
    await sql.many(`UPDATE refunds SET status = 'Paid', method = $2, ref = $3, paid_by = $4, paid_at = now() WHERE id = $1`, [id, p.method, needsRef(p.method) ? p.ref : '', me.id])
    await audit(sql, me, 'Financial', `${r.kind} paid`, r.code, { after: `₹${r.amount} by ${p.method}`, cityId: r.cityId })
  })
}

@Controller()
export class CreditsController {
  constructor(@Inject(CreditsService) private readonly credits: CreditsService) {}
  @Can('Billing', 'view') @Get('credit-notes')
  list(@CurrentUser() me: Me, @Query(new Valid(creditQuery)) q: z.infer<typeof creditQuery>) { return this.credits.creditNotes(me, q) }
  @Can('Billing', 'approve') @Post('credit-notes')
  create(@CurrentUser() me: Me, @Body(new Valid(creditNote)) b: z.infer<typeof creditNote>) { return this.credits.createCredit(me, b) }
  @Can('Billing', 'approve') @Post('credit-notes/:id/issue') @HttpCode(200)
  issue(@CurrentUser() me: Me, @Param('id') id: string) { return this.credits.decideCredit(me, id, true) }
  @Can('Billing', 'approve') @Post('credit-notes/:id/cancel') @HttpCode(200)
  cancel(@CurrentUser() me: Me, @Param('id') id: string) { return this.credits.decideCredit(me, id, false) }
  @Can('Refunds', 'view') @Get('refunds')
  refunds(@CurrentUser() me: Me, @Query(new Valid(refundQuery)) q: z.infer<typeof refundQuery>) { return this.credits.refunds(me, q) }
  @Can('Refunds', 'create') @Post('refunds')
  raise(@CurrentUser() me: Me, @Body(new Valid(refund)) b: z.infer<typeof refund>) { return this.credits.raise(me, b) }
  @Can('Refunds', 'approve') @Post('refunds/:id/decide') @HttpCode(200)
  decide(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(decision)) b: z.infer<typeof decision>) { return this.credits.decide(me, id, b) }
  @Can('Billing', 'edit') @Post('refunds/:id/pay') @HttpCode(200)
  pay(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(payout)) b: z.infer<typeof payout>) { return this.credits.payOut(me, id, b) }
}
