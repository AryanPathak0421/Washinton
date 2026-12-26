/** Pages a customer opens from a message, without signing in. The link itself is the key: it carries a signature only this server can make. */
import { Body, Controller, Get, Header, HttpCode, Inject, Injectable, NotFoundException, Param, Post, StreamableFile } from '@nestjs/common'
import { z } from 'zod'
import { same, sign } from '../auth/crypto.js'
import { Can, CurrentUser, Public, asMe, type Me } from '../common/access.js'
import { Valid, rule } from '../common/http.js'
import { customerPath } from '../common/links.js'
import { Db } from '../db/db.js'
import { InvoicesService } from '../finance/invoices.js'
import { OnlineService, onlinePayments } from '../finance/online.js'
import { invoicePdf, type InvoicePdf } from '../finance/pdf.js'
import { getInvoice } from '../finance/shared.js'
import { QuotationsService } from '../sales/quotations.js'

export const answer = z.object({ approved: z.boolean(), note: z.string().trim().max(500).default('') })
export const pdfFile = (v: InvoicePdf) => new StreamableFile(invoicePdf(v), { type: 'application/pdf', disposition: `attachment; filename="${(v.code ?? 'invoice').replace(/[^\w-]/g, '')}.pdf"` })
interface Quote { id: string; code: string; status: string; total: number; sentAt: Date; changeReason: string; orderCode: string; customerId: string; customerName: string; lines: unknown[] }
/** The Owner decides in Company settings whether customers see the price of each item, or only the total. */
export const LINE = `json_build_object('garment', l.garment, 'service', l.service, 'qty', l.qty, 'amount', CASE WHEN (SELECT show_item_prices FROM company_settings) THEN l.amount END)`
/** What the customer sees. */
const QUOTE = `SELECT q.id, q.code, q.status, q.total, q.sent_at AS "sentAt", q.change_reason AS "changeReason", o.code AS "orderCode", c.id AS "customerId", c.name AS "customerName", (SELECT json_agg(${LINE} ORDER BY l.position) FROM quotation_lines l WHERE l.quotation_id = q.id) AS lines
  FROM quotations q JOIN orders o ON o.id = q.order_id JOIN customers c ON c.id = o.customer_id WHERE q.id = $1 AND q.sent_at > now() - interval '30 days'`

@Injectable()
export class LinksService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(QuotationsService) private readonly quotations: QuotationsService, @Inject(InvoicesService) private readonly invoices: InvoicesService, @Inject(OnlineService) private readonly online: OnlineService) {}
  private open(kind: 'q' | 'i', token: string) {
    const [id = '', signature = ''] = token.split('.')
    if (!same(signature, sign(`${kind} link`, id))) throw new NotFoundException('This link is not valid.')
    return id
  }
  private async quote(token: string) {
    const q = await this.db.one<Quote>(QUOTE, [this.open('q', token)])
    if (!q) throw new NotFoundException('This link has expired. Contact Washinton for a new one.')
    return q
  }
  private support = async () => (await this.db.one<{ brand: string; phone: string }>('SELECT brand_name AS brand, support_phone AS phone FROM company_settings')) ?? { brand: 'Washinton', phone: '' }
  async quotation(token: string) {
    const { customerId: _, id: __, ...q } = await this.quote(token)
    return { ...q, support: await this.support() }
  }
  async decide(token: string, a: z.infer<typeof answer>) {
    const q = await this.quote(token)
    await this.quotations.decide(asMe({ id: q.customerId, name: q.customerName }), q.id, { ...a, channel: 'Secure WhatsApp link' })
    return this.quotation(token)
  }

  /** A year is enough to pay it and to keep a copy. */
  private async bill(token: string) {
    const id = this.open('i', token), v = await this.db.one<{ customerId: string }>(`SELECT customer_id AS "customerId" FROM invoices WHERE id = $1 AND state = 'Issued' AND issued_at > now() - interval '1 year'`, [id])
    if (!v) throw new NotFoundException('This link has expired. Contact Washinton for a new one.')
    return (await this.invoices.get(asMe({ id: v.customerId, name: '' }), id)) as unknown as InvoicePdf & { id: string; customerId: string }
  }
  async invoice(token: string) {
    const v = await this.bill(token)
    return { code: v.code, status: v.status, issuedAt: v.issuedAt, dueAt: v.dueAt, taxable: v.taxable, tax: v.tax, total: v.total, paid: Math.round((v.paid - v.refunded) * 100) / 100, credited: v.credited, due: v.due, buyer: v.buyer.name, orders: v.orders.map((o) => ({ code: o.code, amount: o.amount })), canPay: onlinePayments() && v.due > 0, support: await this.support() }
  }
  pdf = async (token: string) => pdfFile(await this.bill(token))
  pay = async (token: string) => { const v = await this.bill(token); return this.online.start(v.id, v.customerId) }

  /** For staff, to send by hand. */
  async quotationLink(me: Me, id: string) {
    const q = (await this.quotations.get(me, id)) as { id: string; status: string }
    rule(q.status === 'Sent', 'Send the quotation first.')
    return { path: customerPath('q', q.id) }
  }
  async invoiceLink(me: Me, id: string) {
    const v = await getInvoice(this.db, me, id)
    rule(v.code, 'Issue the invoice first.')
    return { path: customerPath('i', v.id) }
  }
  invoicePdf = async (me: Me, id: string) => { const v = (await this.invoices.get(me, id)) as unknown as InvoicePdf; rule(v.code, 'Issue the invoice first.'); return pdfFile(v) }
}

@Controller()
export class LinksController {
  constructor(@Inject(LinksService) private readonly links: LinksService) {}
  @Public() @Get('public/quotations/:token') @Header('Cache-Control', 'no-store')
  quotation(@Param('token') t: string) { return this.links.quotation(t) }
  @Public() @Post('public/quotations/:token') @HttpCode(200)
  decide(@Param('token') t: string, @Body(new Valid(answer)) b: z.infer<typeof answer>) { return this.links.decide(t, b) }
  @Public() @Get('public/invoices/:token') @Header('Cache-Control', 'no-store')
  invoice(@Param('token') t: string) { return this.links.invoice(t) }
  @Public() @Get('public/invoices/:token/pdf') @Header('Cache-Control', 'no-store')
  pdf(@Param('token') t: string) { return this.links.pdf(t) }
  @Public() @Post('public/invoices/:token/pay') @HttpCode(200)
  pay(@Param('token') t: string) { return this.links.pay(t) }

  @Can('Quotations', 'edit') @Get('quotations/:id/link')
  quotationLink(@CurrentUser() me: Me, @Param('id') id: string) { return this.links.quotationLink(me, id) }
  @Can('Billing', 'edit') @Get('invoices/:id/link')
  invoiceLink(@CurrentUser() me: Me, @Param('id') id: string) { return this.links.invoiceLink(me, id) }
  @Can('Billing', 'view') @Get('invoices/:id/pdf') @Header('Cache-Control', 'no-store')
  invoicePdf(@CurrentUser() me: Me, @Param('id') id: string) { return this.links.invoicePdf(me, id) }
}
