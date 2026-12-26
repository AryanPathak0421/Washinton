import { NotFoundException } from '@nestjs/common'
import { z } from 'zod'
import { atPlace, scopeOf, type Me } from '../common/access.js'
import { rule } from '../common/http.js'
import type { Sql } from '../db/db.js'
import { money } from '../sales/shared.js'

export const METHODS = ['Cash', 'UPI', 'Card', 'Online', 'Prepaid'] as const
export const positive = money.refine((v) => v > 0, 'Enter an amount.')
export const ref = z.string().trim().max(100).default('')
export const needsRef = (method: string) => method !== 'Cash' && method !== 'Prepaid'
/** Adds amounts in paise, so that 0.1 + 0.2 is 0.3. */
export const total = (list: number[]) => list.reduce((s, v) => s + Math.round(v * 100), 0) / 100
export const minus = (a: number, b: number) => total([a, -b])

/** The place where this person works, or the one they named. Company-wide staff and managers must name one. */
export async function workplace(sql: Sql, me: Me, given: string | null | undefined, refuse = 'Choose the location.') {
  const id = given ?? scopeOf(me)[2] ?? me.locationId
  rule(id, refuse)
  const l = await sql.one<{ id: string; name: string; cityId: string }>('SELECT id, name, city_id AS "cityId" FROM locations WHERE id = $1', [id])
  rule(l, 'Choose a Hub or Spoke.')
  atPlace(me, l.cityId, l.id)
  return l
}
/** Records cash going into or out of a location's drawer. It is counted at the next closing. */
export const drawer = (sql: Sql, me: Me, locationId: string, kind: 'Receipt' | 'Rider cash' | 'Expense' | 'Refund', amount: number, what: string) => sql.many('INSERT INTO cash_entries (location_id, kind, amount, ref, by) VALUES ($1, $2, $3, $4, $5)', [locationId, kind, amount, what, me.name])

/** Changes a retail customer's prepaid balance and writes the ledger line. */
export async function prepaid(sql: Sql, me: Me, customerId: string, type: 'Top-up' | 'Redeemed' | 'Refund', amount: number, method: string, what: string) {
  const c = await sql.one<{ type: string; balance: number }>('SELECT type, prepaid_balance AS balance FROM customers WHERE id = $1 FOR UPDATE', [customerId])
  if (!c) throw new NotFoundException('Customer not found.')
  rule(c.type === 'Retail', 'Prepaid balances are for retail customers.')
  rule(c.balance + amount >= 0, `The prepaid balance is ₹${c.balance}.`)
  const { balance } = (await sql.one<{ balance: number }>('UPDATE customers SET prepaid_balance = prepaid_balance + $2 WHERE id = $1 RETURNING prepaid_balance AS balance', [customerId, amount]))!
  await sql.many('INSERT INTO prepaid_txns (customer_id, type, amount, balance_after, method, ref, by) VALUES ($1, $2, $3, $4, $5, $6, $7)', [customerId, type, amount, balance, method, what, me.name])
}

/** The next number of the financial year (April to March), such as INV-2627-0001. Call it last: it makes others wait. */
export async function nextNumber(sql: Sql, series: 'invoice' | 'credit note') {
  const n = await sql.one<{ code: string }>(`WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata') - interval '3 months' AS d),
    n AS (INSERT INTO document_counters (series, year, last) SELECT $1, to_char(d, 'YY') || to_char(d + interval '1 year', 'YY'), 1 FROM d ON CONFLICT (series, year) DO UPDATE SET last = document_counters.last + 1 RETURNING year, last)
    SELECT CASE WHEN $1 = 'invoice' THEN invoice_prefix ELSE credit_note_prefix END || '-' || n.year || '-' || lpad(n.last::text, greatest(4, length(n.last::text)), '0') AS code FROM n, company_settings`, [series])
  rule(n, 'Fill in the company settings first.')
  return n.code
}

export interface Invoice { id: string; code: string | null; kind: 'Retail' | 'B2B periodic'; status: string; customerId: string; cityId: string; locationId: string; taxable: number; total: number; paid: number; refunded: number; credited: number; due: number; owed: number }
const BALANCE = '(v.total - v.credited - v.paid + v.refunded)'
/** `due` is what the customer still pays. `owed` is what Washinton owes back after a credit note. */
export const INVOICE = `SELECT v.id, v.code, v.kind, CASE WHEN v.state <> 'Issued' THEN v.state WHEN ${BALANCE} <= 0 THEN 'Paid' WHEN v.paid > v.refunded OR v.credited > 0 THEN 'Part paid' ELSE 'Issued' END AS status, v.customer_id AS "customerId", (SELECT c.name FROM customers c WHERE c.id = v.customer_id) AS "customerName", v.city_id AS "cityId", v.location_id AS "locationId", v.taxable,
  CASE WHEN v.cgst_rate IS NOT NULL THEN json_build_object('cgstRate', v.cgst_rate, 'sgstRate', v.sgst_rate, 'cgst', v.cgst, 'sgst', v.sgst) END AS tax, v.total, v.paid, v.refunded, v.credited, CASE WHEN v.state = 'Issued' THEN greatest(0, ${BALANCE}) ELSE 0 END AS due, CASE WHEN v.state = 'Issued' THEN greatest(0, -${BALANCE}) ELSE 0 END AS owed,
  v.created_at AS "createdAt", v.issued_at AS "issuedAt", v.due_at AS "dueAt", (SELECT json_agg(json_build_object('id', o.id, 'code', o.code, 'amount', x.amount) ORDER BY o.number) FROM invoice_orders x JOIN orders o ON o.id = x.order_id WHERE x.invoice_id = v.id) AS orders FROM invoices v`
/** A Spoke sees the invoices of its own orders, although the Hub issues them. */
export const INVOICE_SCOPE = '($1::boolean OR (v.city_id = $2 AND ($3::text IS NULL OR v.location_id = $3 OR EXISTS (SELECT 1 FROM invoice_orders x JOIN orders o ON o.id = x.order_id WHERE x.invoice_id = v.id AND $3 IN (o.receiving_location_id, o.collection_location_id, o.location_id)))))'

export async function getInvoice(sql: Sql, me: Me, id: string, lock = '') {
  const v = await sql.one<Invoice>(`${INVOICE} WHERE ${INVOICE_SCOPE} AND v.id = $4 ${lock}`, [...scopeOf(me), id])
  if (!v) throw new NotFoundException('Invoice not found.')
  return v
}
/** Every change to money on an invoice starts here: its orders are locked first, then the invoice. */
export async function lockInvoice(sql: Sql, me: Me, id: string) {
  await getInvoice(sql, me, id)
  await sql.many('SELECT o.id FROM orders o WHERE o.id IN (SELECT order_id FROM invoice_orders WHERE invoice_id = $1) ORDER BY o.id FOR UPDATE', [id])
  return getInvoice(sql, me, id, 'FOR UPDATE OF v')
}
/** A retail order carries its invoice's figures, because the garments are released on them. */
export const syncOrder = (sql: Sql, invoiceId: string) => sql.many(`UPDATE orders o SET amount = v.total - v.credited, paid = v.paid - v.refunded FROM invoices v JOIN invoice_orders x ON x.invoice_id = v.id WHERE v.id = $1 AND v.kind = 'Retail' AND v.state = 'Issued' AND o.id = x.order_id`, [invoiceId])
