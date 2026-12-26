/** Lists as CSV files that open in Excel. Every export is written to the audit log with its filters. */
import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, Post, Query, StreamableFile } from '@nestjs/common'
import { z } from 'zod'
import { CurrentUser, PERMISSION_MODULES, can, type Me, type PermissionModule } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, rule } from '../common/http.js'
import { Db } from '../db/db.js'
import { AT, ORDERS_AT, args, between, type Range } from './reports.js'

const MAX_ROWS = 50_000, range = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional(), cityId: z.string().optional(), locationId: z.string().optional() })
const at = (c: string) => `to_char(${c} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI')`, place = (id: string) => `(SELECT l.name FROM locations l WHERE l.id = ${id})`, customer = (id: string) => `(SELECT c.name FROM customers c WHERE c.id = ${id})`, person = (id: string) => `(SELECT n.name FROM employees n WHERE n.id = ${id})`
const fromScreen = z.object({ name: z.string().trim().min(1).max(100), module: z.enum(PERMISSION_MODULES), rows: z.number().int().min(1), filters: z.string().trim().max(500).default('') })
/** The column names are the headings in the file. */
const EXPORTS: Record<string, [PermissionModule, string]> = {
  orders: ['Orders', `SELECT o.code AS "Order", ${at('o.created_at')} AS "Received", ${customer('o.customer_id')} AS "Customer", ${place('o.receiving_location_id')} AS "Received at", o.intake AS "Intake", o.fulfilment AS "Return by", o.stage AS "Status", array_to_string(o.services, ', ') AS "Services", o.garment_count AS "Garments", o.weight_kg AS "Weight kg", o.amount AS "Amount", o.paid AS "Paid" FROM orders o WHERE ${ORDERS_AT} AND ${between('o.created_at')} ORDER BY o.number`],
  pickups: ['Pickups', `SELECT p.code AS "Pickup", ${at('p.created_at')} AS "Requested", ${at('p.scheduled_at')} AS "Scheduled", ${customer('p.customer_id')} AS "Customer", ${person('p.rider_id')} AS "Rider", p.status AS "Status", p.fail_reason AS "Reason" FROM pickups p WHERE ${AT('p', 'p.hub_id')} AND ${between('p.created_at')} ORDER BY p.created_at`],
  deliveries: ['Delivery', `SELECT o.code AS "Order", ${at('d.scheduled_at')} AS "Scheduled", ${customer('o.customer_id')} AS "Customer", ${person('d.rider_id')} AS "Rider", d.status AS "Status", ${at('d.delivered_at')} AS "Delivered", d.received_by AS "Received by" FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE ${ORDERS_AT} AND ${between('d.created_at')} ORDER BY d.created_at`],
  invoices: ['Billing', `SELECT v.code AS "Invoice", ${at('v.issued_at')} AS "Issued", ${customer('v.customer_id')} AS "Customer", v.buyer->>'gstin' AS "Customer GSTIN", v.kind AS "Type", v.taxable AS "Taxable", v.cgst AS "CGST", v.sgst AS "SGST", v.total AS "Total", v.credited AS "Credited", v.paid - v.refunded AS "Paid", greatest(0, v.total - v.credited - v.paid + v.refunded) AS "Due", ${at('v.due_at')} AS "Due by" FROM invoices v WHERE v.state = 'Issued' AND ${AT('v')} AND ${between('v.issued_at')} ORDER BY v.issued_at, v.code`],
  'credit-notes': ['Billing', `SELECT n.code AS "Credit note", ${at('n.issued_at')} AS "Issued", v.code AS "Invoice", ${customer('v.customer_id')} AS "Customer", n.taxable AS "Taxable", n.cgst AS "CGST", n.sgst AS "SGST", n.amount AS "Total", n.reason AS "Reason" FROM credit_notes n JOIN invoices v ON v.id = n.invoice_id WHERE n.status = 'Issued' AND ${AT('v')} AND ${between('n.issued_at')} ORDER BY n.issued_at, n.code`],
  payments: ['Billing', `SELECT p.code AS "Payment", ${at('p.received_at')} AS "Received", (SELECT v.code FROM invoices v WHERE v.id = p.invoice_id) AS "Invoice", ${customer('p.customer_id')} AS "Customer", s.method AS "Method", s.amount AS "Amount", s.ref AS "Reference", ${place('p.location_id')} AS "Location", p.received_by AS "Received by" FROM payments p JOIN payment_splits s ON s.payment_id = p.id WHERE ${AT('p')} AND ${between('p.received_at')} ORDER BY p.received_at, p.id, s.position`],
  expenses: ['Expenses', `SELECT e.code AS "Expense", ${at('e.raised_at')} AS "Raised", ${place('e.location_id')} AS "Location", e.category AS "Category", e.description AS "Description", e.amount AS "Amount", e.paid_from AS "Paid from", e.status AS "Status", ${person('e.raised_by')} AS "Raised by", ${person('e.decided_by')} AS "Decided by" FROM expenses e WHERE ${AT('e')} AND ${between('e.raised_at')} ORDER BY e.raised_at`],
  'stock-movements': ['Inventory', `SELECT m.code AS "Movement", ${at('m.at')} AS "When", i.name AS "Item", COALESCE(l.name, 'Central Stores') AS "Location", m.type AS "Type", m.qty AS "Quantity", i.unit AS "Unit", m.unit_cost AS "Unit cost", m.reason AS "Reason", m.by AS "By" FROM stock_movements m JOIN items i ON i.id = m.item_id LEFT JOIN locations l ON l.id = m.location_id WHERE ($1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR l.id = $3))) AND ($4::text IS NULL OR l.city_id = $4) AND ($5::text IS NULL OR l.id = $5) AND ${between('m.at')} ORDER BY m.id`],
}
/** A leading = + - @ in text would run as a formula in Excel, so it gets an apostrophe. Real numbers stay numbers. */
export function cell(v: unknown) {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

@Controller('exports')
export class ExportsController {
  constructor(@Inject(Db) private readonly db: Db) {}
  /** The panel saves the rows on screen as a file by itself, and reports it here first. */
  @Post('log') @HttpCode(204)
  async log(@CurrentUser() me: Me, @Body(new Valid(fromScreen)) b: z.infer<typeof fromScreen>) {
    if (!can(me, b.module, 'export')) throw new ForbiddenException('You do not have permission for this.')
    await audit(this.db, me, 'Export', 'List exported', b.name, { reason: b.filters, after: `${b.rows} rows`, cityId: me.cityId })
  }
  @Get(':name')
  async file(@CurrentUser() me: Me, @Param('name') name: string, @Query(new Valid(range)) q: Range) {
    const e = Object.hasOwn(EXPORTS, name) ? EXPORTS[name] : undefined
    if (!e) throw new NotFoundException('There is no such export.')
    if (!can(me, e[0], 'export')) throw new ForbiddenException('You do not have permission for this.')
    const v = args(me, q), rows = await this.db.many(`${e[1]} LIMIT ${MAX_ROWS + 1}`, v)
    rule(rows.length, 'There is nothing to export for these dates.')
    rule(rows.length <= MAX_ROWS, `This is more than ${MAX_ROWS.toLocaleString('en-IN')} rows. Choose fewer days.`)
    await audit(this.db, me, 'Export', 'Report exported', name, { reason: [`${v[5]} to ${v[6]}`, q.cityId && `city ${q.cityId}`, q.locationId && `location ${q.locationId}`].filter(Boolean).join(', '), after: `${rows.length} rows`, cityId: v[0] ? null : me.cityId })
    // The first character tells Excel that the file is UTF-8.
    return new StreamableFile(Buffer.from(`\uFEFF${[Object.keys(rows[0]!), ...rows.map((r) => Object.values(r))].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`), { type: 'text/csv; charset=utf-8', disposition: `attachment; filename="${name}-${v[5]}-${v[6]}.csv"` })
  }
}
