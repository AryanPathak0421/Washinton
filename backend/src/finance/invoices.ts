/** Invoices and the money received for them. A retail order gets a draft when it is Ready; B2B orders are invoiced together. */
import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, atPlace, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import { activeRider, once, requestId } from '../sales/shared.js'
import { INVOICE, INVOICE_SCOPE, METHODS, drawer, getInvoice, lockInvoice, needsRef, nextNumber, positive, prepaid, ref, syncOrder, total, workplace } from './shared.js'

const STATUSES = ['Draft', 'Issued', 'Part paid', 'Paid', 'Cancelled'] as const
const split = z.object({ method: z.enum(METHODS), amount: positive, ref }).refine((s) => !needsRef(s.method) || s.ref, { message: 'Enter the transaction reference.', path: ['ref'] })
/** `riderId` means that rider collected the cash and still holds it. Otherwise it goes into the location's drawer. */
const payment = z.object({ splits: z.array(split).min(1).max(10), locationId: z.string().min(1).nullable().default(null), riderId: z.string().min(1).nullable().default(null), requestId })
const topUp = z.object({ amount: positive, method: z.enum(['Cash', 'UPI', 'Card', 'Online']), ref, locationId: z.string().min(1).nullable().default(null), requestId }).refine((s) => !needsRef(s.method) || s.ref, { message: 'Enter the transaction reference.', path: ['ref'] })
const periodic = z.object({ customerId: z.string().min(1), cityId: z.string().min(1), until: z.iso.date('Enter a date.').optional() })
const query = z.object({ ...page, status: z.enum(STATUSES).optional(), kind: z.enum(['Retail', 'B2B periodic']).optional(), customerId: z.string().optional(), unpaid: z.stringbool().optional(), overdue: z.stringbool().optional() })
const paymentQuery = z.object({ ...page, method: z.enum(METHODS).optional() }), ledgerQuery = z.object({ ...page, customerId: z.string().optional() })

const PAYMENT = `SELECT p.id, p.code, p.invoice_id AS "invoiceId", (SELECT v.code FROM invoices v WHERE v.id = p.invoice_id) AS "invoiceCode", p.customer_id AS "customerId", (SELECT c.name FROM customers c WHERE c.id = p.customer_id) AS "customerName", p.city_id AS "cityId", p.location_id AS "locationId", p.rider_id AS "riderId", p.amount, p.received_by AS "receivedBy", p.received_at AS "receivedAt",
  (SELECT json_agg(json_build_object('method', s.method, 'amount', s.amount, 'ref', s.ref) ORDER BY s.position) FROM payment_splits s WHERE s.payment_id = p.id) AS splits`
const UNBILLED = `o.stage = 'Delivered' AND o.amount > 0 AND NOT EXISTS (SELECT 1 FROM invoice_orders x WHERE x.order_id = o.id)`

@Injectable()
export class InvoicesService {
  constructor(@Inject(Db) private readonly db: Db) {}
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`SELECT v.*, count(*) OVER () AS total_rows FROM (${INVOICE} WHERE ${INVOICE_SCOPE}) v WHERE ($4 = '' OR strpos(lower(COALESCE(v.code, '') || ' ' || v."customerName" || ' ' || COALESCE(v.orders::text, '')), lower($4)) > 0) AND ($5::text IS NULL OR v.status = $5) AND ($6::text IS NULL OR v.kind = $6) AND ($7::text IS NULL OR v."customerId" = $7)
    AND ($8::boolean IS NULL OR (v.due > 0) = $8) AND ($9::boolean IS NULL OR (v.due > 0 AND v."dueAt" < now()) = $9) ORDER BY COALESCE(v."issuedAt", v."createdAt") DESC, v.id LIMIT $10 OFFSET $11`, [...scopeOf(me), q.q, q.status ?? null, q.kind ?? null, q.customerId ?? null, q.unpaid ?? null, q.overdue ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db) {
    const v = await getInvoice(sql, me, id)
    return {
      ...v, ...(await sql.one('SELECT seller, buyer FROM invoices WHERE id = $1', [id])),
      lines: await sql.many(`SELECT o.code AS "orderCode", l.garment, l.service, l.qty, l.amount FROM invoice_orders x JOIN orders o ON o.id = x.order_id JOIN quotations q ON q.order_id = o.id AND q.status = 'Approved' JOIN quotation_lines l ON l.quotation_id = q.id WHERE x.invoice_id = $1 ORDER BY o.number, l.position`, [id]),
      payments: await sql.many(`${PAYMENT} FROM payments p WHERE p.invoice_id = $1 ORDER BY p.received_at, p.id`, [id]),
      creditNotes: await sql.many('SELECT id, code, amount, taxable, cgst, sgst, reason, status, issued_at AS "issuedAt" FROM credit_notes WHERE invoice_id = $1 ORDER BY created_at, id', [id]),
    }
  }

  /** Fixes the tax rates, the number and both parties' details. After this the invoice never changes; a credit note corrects it. */
  issue(me: Me, id: string) {
    return this.db.tx(async (sql) => {
      const v = await lockInvoice(sql, me, id)
      rule(v.status === 'Draft', 'Issued invoices are never rewritten. Use a credit note.')
      await sql.many(`UPDATE invoices v SET state = 'Issued', code = $2, issued_at = now(), due_at = now() + make_interval(days => COALESCE((SELECT payment_terms_days FROM b2b_accounts WHERE customer_id = v.customer_id), 0)),
        cgst_rate = CASE WHEN num_nulls(s.cgst_rate, s.sgst_rate) = 0 THEN s.cgst_rate END, sgst_rate = CASE WHEN num_nulls(s.cgst_rate, s.sgst_rate) = 0 THEN s.sgst_rate END,
        cgst = CASE WHEN num_nulls(s.cgst_rate, s.sgst_rate) = 0 THEN round(v.taxable * s.cgst_rate / 100, 2) ELSE 0 END, sgst = CASE WHEN num_nulls(s.cgst_rate, s.sgst_rate) = 0 THEN round(v.taxable * s.sgst_rate / 100, 2) ELSE 0 END,
        seller = jsonb_build_object('legalName', s.legal_name, 'brandName', s.brand_name, 'gstin', s.gstin, 'address', s.address, 'state', s.registered_state),
        buyer = (SELECT jsonb_build_object('name', c.name, 'mobile', c.mobile, 'gstin', COALESCE(b.gstin, ''), 'address', (SELECT concat_ws(', ', a.line, a.locality, a.pin) FROM addresses a WHERE a.customer_id = c.id AND a.is_default)) FROM customers c LEFT JOIN b2b_accounts b ON b.customer_id = c.id WHERE c.id = v.customer_id)
        FROM company_settings s WHERE v.id = $1`, [id, await nextNumber(sql, 'invoice')])
      await syncOrder(sql, id)
      const done = await getInvoice(sql, me, id)
      await audit(sql, me, 'Financial', 'Invoice issued', done.code!, { after: `₹${done.total}`, cityId: v.cityId })
      return this.get(me, id, sql)
    })
  }
  pay(me: Me, id: string, p: z.infer<typeof payment>) {
    return this.db.tx(async (sql) => {
      const paymentId = await this.payIn(sql, me, id, p)
      return { payment: await sql.one(`${PAYMENT} FROM payments p WHERE p.id = $1`, [paymentId]), invoice: await this.get(me, id, sql) }
    })
  }
  /** Used inside another transaction too, when an online payment arrives. Returns the payment's id. */
  payIn(sql: Sql, me: Me, id: string, p: z.infer<typeof payment>) {
    return once(sql, me, p.requestId, async () => {
      const v = await lockInvoice(sql, me, id), amount = total(p.splits.map((s) => s.amount)), of = (m: string) => total(p.splits.filter((s) => s.method === m).map((s) => s.amount)), cash = of('Cash')
      rule(v.status !== 'Draft', 'Issue the invoice before taking payment.')
      rule(v.status !== 'Cancelled', 'This invoice is cancelled.')
      rule(amount <= v.due, v.due ? `Only ₹${v.due} is due on this invoice.` : 'This invoice is already paid.')
      rule(!p.riderId || cash, 'Choose a rider only for cash the rider collected.')
      const at = await workplace(sql, me, p.locationId ?? (cash && !p.riderId ? null : scopeOf(me)[2] ?? me.locationId ?? v.locationId), 'Choose the location whose drawer the cash went into.')
      if (of('Prepaid')) await prepaid(sql, me, v.customerId, 'Redeemed', -of('Prepaid'), 'Prepaid', v.code!)
      const row = (await sql.one<{ id: string; code: string }>('INSERT INTO payments (invoice_id, customer_id, city_id, location_id, rider_id, amount, received_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, code', [id, v.customerId, at.cityId, at.id, p.riderId, amount, me.name]))!
      for (const [i, s] of p.splits.entries()) await sql.many('INSERT INTO payment_splits (payment_id, position, method, amount, ref) VALUES ($1, $2, $3, $4, $5)', [row.id, i + 1, s.method, s.amount, needsRef(s.method) ? s.ref : ''])
      await sql.many('UPDATE invoices SET paid = paid + $2 WHERE id = $1', [id, amount])
      await syncOrder(sql, id)
      if (p.riderId) {
        await activeRider(sql, p.riderId, v.cityId)
        await sql.many('UPDATE riders SET cash_in_hand = cash_in_hand + $2 WHERE employee_id = $1', [p.riderId, cash])
      } else if (cash) await drawer(sql, me, at.id, 'Receipt', cash, row.code)
      return row.id
    })
  }
  payments = async (me: Me, q: z.infer<typeof paymentQuery>) => paged(await this.db.many(`SELECT p.*, count(*) OVER () AS total_rows FROM (${PAYMENT} FROM payments p WHERE $1::boolean OR (p.city_id = $2 AND ($3::text IS NULL OR p.location_id = $3))) p WHERE ($4 = '' OR strpos(lower(p.code || ' ' || p."invoiceCode" || ' ' || p."customerName" || ' ' || p.splits::text), lower($4)) > 0)
    AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM payment_splits s WHERE s.payment_id = p.id AND s.method = $5)) ORDER BY p."receivedAt" DESC, p.id LIMIT $6 OFFSET $7`, [...scopeOf(me), q.q, q.method ?? null, q.limit, q.offset]))

  /** Delivered B2B orders that are on no invoice yet, by customer and city. */
  unbilled = (me: Me) => this.db.many(`SELECT o.customer_id AS "customerId", c.name AS "customerName", o.city_id AS "cityId", b.billing_cycle AS "billingCycle", count(*) AS orders, sum(o.amount) AS amount, min(o.closed_at) AS "oldestDelivery" FROM orders o JOIN customers c ON c.id = o.customer_id JOIN b2b_accounts b ON b.customer_id = c.id
    WHERE ($1::boolean OR (o.city_id = $2 AND ($3::text IS NULL OR o.hub_id = $3))) AND ${UNBILLED} GROUP BY 1, 2, 3, 4 ORDER BY "oldestDelivery"`, scopeOf(me))
  draftPeriodic(me: Me, p: z.infer<typeof periodic>) {
    return this.db.tx(async (sql) => {
      const h = await sql.one<{ id: string }>(`SELECT id FROM locations WHERE city_id = $1 AND type = 'Hub'`, [p.cityId])
      rule(h, 'Choose a city.')
      atPlace(me, p.cityId, h.id)
      rule(await sql.one('SELECT 1 FROM b2b_accounts WHERE customer_id = $1', [p.customerId]), 'Choose a B2B customer. Retail orders get their own invoice.')
      const orders = await sql.many<{ id: string; amount: number }>(`SELECT o.id, o.amount FROM orders o WHERE o.customer_id = $1 AND o.city_id = $2 AND ($3::date IS NULL OR (o.closed_at AT TIME ZONE 'Asia/Kolkata')::date <= $3) AND ${UNBILLED} ORDER BY o.id FOR UPDATE OF o`, [p.customerId, p.cityId, p.until ?? null])
      rule(orders.length, 'There are no delivered orders left to invoice.')
      const v = (await sql.one<{ id: string }>(`INSERT INTO invoices (kind, customer_id, city_id, location_id, taxable) VALUES ('B2B periodic', $1, $2, $3, $4) RETURNING id`, [p.customerId, p.cityId, h.id, total(orders.map((o) => o.amount))]))!
      await sql.many('INSERT INTO invoice_orders (invoice_id, order_id, amount) SELECT $1, o.id, o.amount FROM orders o WHERE o.id = ANY($2)', [v.id, orders.map((o) => o.id)])
      return this.get(me, v.id, sql)
    })
  }
  /** Only a B2B draft can be dropped. Its orders go back to the list of orders to invoice. */
  cancelDraft(me: Me, id: string) {
    return this.db.tx(async (sql) => {
      const v = await lockInvoice(sql, me, id)
      rule(v.status === 'Draft' && v.kind === 'B2B periodic', 'Only a B2B draft can be cancelled. Correct an issued invoice with a credit note.')
      await sql.many('DELETE FROM invoice_orders WHERE invoice_id = $1', [id])
      await sql.many(`UPDATE invoices SET state = 'Cancelled' WHERE id = $1`, [id])
      return this.get(me, id, sql)
    })
  }
  private accounts = (where: string, values: unknown[]) => this.db.many(`SELECT x.*, CASE WHEN x.used > x."creditLimit" THEN 'Over limit' WHEN x.overdue > 0 THEN 'Overdue' ELSE 'On track' END AS status FROM (SELECT c.id AS "customerId", c.name, b.contact_person AS "contactPerson", b.credit_limit AS "creditLimit", b.payment_terms_days AS "paymentTermsDays", b.billing_cycle AS "billingCycle",
      COALESCE((SELECT sum(o.amount) FROM orders o WHERE o.customer_id = c.id AND ${UNBILLED}), 0) AS unbilled, COALESCE(sum(v.due), 0) AS used, COALESCE(sum(v.due) FILTER (WHERE v."dueAt" < now()), 0) AS overdue
    FROM customers c JOIN b2b_accounts b ON b.customer_id = c.id LEFT JOIN (${INVOICE} WHERE v.state = 'Issued') v ON v."customerId" = c.id WHERE ${where} GROUP BY c.id, b.customer_id) x ORDER BY x.name`, values)
  /** Overdue and over-limit accounts are shown to management. Orders are not blocked. */
  credit = (me: Me) => this.accounts('$1::boolean OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.city_id = $2)', scopeOf(me).slice(0, 2))
  creditOf = async (customerId: string) => (await this.accounts('c.id = $1', [customerId]))[0] ?? null

  topUp(me: Me, customerId: string, t: z.infer<typeof topUp>) {
    return this.db.tx(async (sql) => {
      await once(sql, me, t.requestId, async () => {
        const at = t.method === 'Cash' ? await workplace(sql, me, t.locationId, 'Choose the location whose drawer the cash went into.') : null
        await prepaid(sql, me, customerId, 'Top-up', t.amount, t.method, t.ref || 'Cash top-up')
        const c = (await sql.one<{ code: string }>('SELECT code FROM customers WHERE id = $1', [customerId]))!
        if (at) await drawer(sql, me, at.id, 'Receipt', t.amount, `Prepaid top-up ${c.code}`)
        await audit(sql, me, 'Financial', 'Prepaid top-up', c.code, { after: `₹${t.amount} by ${t.method}`, cityId: at?.cityId })
        return customerId
      })
      const c = await sql.one('SELECT id, name, prepaid_balance AS "prepaidBalance" FROM customers WHERE id = $1', [customerId])
      if (!c) throw new NotFoundException('Customer not found.')
      return c
    })
  }
  ledger = async (q: z.infer<typeof ledgerQuery>) => paged(await this.db.many(`SELECT t.id, t.customer_id AS "customerId", c.name AS "customerName", t.type, t.amount, t.balance_after AS "balanceAfter", t.method, t.ref, t.by, t.at, count(*) OVER () AS total_rows FROM prepaid_txns t JOIN customers c ON c.id = t.customer_id
    WHERE ($1 = '' OR strpos(lower(c.name || ' ' || t.ref), lower($1)) > 0) AND ($2::text IS NULL OR t.customer_id = $2) ORDER BY t.at DESC, t.id LIMIT $3 OFFSET $4`, [q.q, q.customerId ?? null, q.limit, q.offset]))
}

@Controller()
export class InvoicesController {
  constructor(@Inject(InvoicesService) private readonly invoices: InvoicesService) {}
  @Can('Billing', 'view') @Get('invoices')
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.invoices.list(me, q) }
  @Can('Billing', 'view') @Get('invoices/unbilled')
  unbilled(@CurrentUser() me: Me) { return this.invoices.unbilled(me) }
  @Can('Billing', 'view') @Get('invoices/:id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.invoices.get(me, id) }
  @Can('Billing', 'create') @Post('invoices/periodic')
  periodic(@CurrentUser() me: Me, @Body(new Valid(periodic)) b: z.infer<typeof periodic>) { return this.invoices.draftPeriodic(me, b) }
  @Can('Billing', 'edit') @Post('invoices/:id/issue') @HttpCode(200)
  issue(@CurrentUser() me: Me, @Param('id') id: string) { return this.invoices.issue(me, id) }
  @Can('Billing', 'edit') @Post('invoices/:id/cancel') @HttpCode(200)
  cancel(@CurrentUser() me: Me, @Param('id') id: string) { return this.invoices.cancelDraft(me, id) }
  @Can('Billing', 'edit') @Post('invoices/:id/payments')
  pay(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(payment)) b: z.infer<typeof payment>) { return this.invoices.pay(me, id, b) }
  @Can('Billing', 'view') @Get('payments')
  payments(@CurrentUser() me: Me, @Query(new Valid(paymentQuery)) q: z.infer<typeof paymentQuery>) { return this.invoices.payments(me, q) }
  @Can('Billing', 'view') @Get('b2b-credit')
  credit(@CurrentUser() me: Me) { return this.invoices.credit(me) }
  @Can('Billing', 'create') @Post('customers/:id/top-ups')
  topUp(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(topUp)) b: z.infer<typeof topUp>) { return this.invoices.topUp(me, id, b) }
  @Can('Billing', 'view') @Get('prepaid-ledger')
  ledger(@Query(new Valid(ledgerQuery)) q: z.infer<typeof ledgerQuery>) { return this.invoices.ledger(q) }
}
