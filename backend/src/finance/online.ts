/**
 * Online payment through Razorpay. The customer pays on Razorpay's own checkout, so card data never reaches this server.
 * An answer from the browser is never trusted alone: every payment is read back from Razorpay before it is recorded.
 */
import { createHmac } from 'node:crypto'
import { Body, Controller, Get, Headers, HttpCode, Inject, Injectable, Logger, NotFoundException, Param, Post, Query, Req, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { z } from 'zod'
import { same } from '../auth/crypto.js'
import { Can, CurrentUser, Public, asMe, isManager, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { inr, tellStaff } from '../common/notify.js'
import { Db } from '../db/db.js'
import { text } from '../org/places.js'
import { InvoicesService } from './invoices.js'
import { getInvoice, lockInvoice } from './shared.js'

export const onlinePayments = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
const hmac = (secret: string, body: string | Buffer) => createHmac('sha256', secret).update(body).digest('hex')
const STATUSES = ['Started', 'Paid', 'To check', 'Settled'] as const
const query = z.object({ ...page, status: z.enum(STATUSES).optional() }), settled = z.object({ note: text(500) })
export const paid = z.object({ orderId: z.string().min(1).max(100), paymentId: z.string().regex(/^\w{1,100}$/), signature: z.string().min(1).max(200) })
interface Payment { id: string; order_id: string | null; status: string; amount: number; currency: string }
interface Row { id: string; code: string; invoiceId: string; customerId: string; amount: number; gatewayOrderId: string; gatewayPaymentId: string | null; status: (typeof STATUSES)[number] }
const ONLINE = `SELECT x.id, x.code, x.invoice_id AS "invoiceId", v.code AS "invoiceCode", v.customer_id AS "customerId", (SELECT c.name FROM customers c WHERE c.id = v.customer_id) AS "customerName", v.city_id AS "cityId", x.amount, x.gateway_order_id AS "gatewayOrderId", x.gateway_payment_id AS "gatewayPaymentId", x.status, x.note, x.settled_by AS "settledBy", x.created_at AS "createdAt", x.paid_at AS "paidAt" FROM online_payments x JOIN invoices v ON v.id = x.invoice_id`

@Injectable()
export class OnlineService {
  private readonly log = new Logger('Online payments')
  constructor(@Inject(Db) private readonly db: Db, @Inject(InvoicesService) private readonly invoices: InvoicesService) {}

  private async razorpay<T>(method: string, path: string, body?: object): Promise<T> {
    const r = await fetch(`${process.env.RAZORPAY_API_URL || 'https://api.razorpay.com/v1'}${path}`, {
      method, signal: AbortSignal.timeout(15_000), body: body && JSON.stringify(body),
      headers: { authorization: `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')}`, 'content-type': 'application/json' },
    }).catch((e: Error) => { this.log.error(e.message); return null })
    if (r?.ok) return (await r.json()) as T
    if (r) this.log.error(`Razorpay ${method} ${path}: ${r.status} ${(await r.text().catch(() => '')).slice(0, 300)}`)
    throw new ServiceUnavailableException('The payment service is not answering. Try again in a moment.')
  }

  /** Opens a payment for everything that is due. Asking again soon gives the same one, so the customer cannot pay twice by reloading. */
  async start(invoiceId: string, customerId: string) {
    if (!onlinePayments()) throw new ServiceUnavailableException('Online payment is not available yet.')
    const v = await getInvoice(this.db, asMe({ id: customerId, name: '' }), invoiceId)
    rule(v.code && v.due > 0, v.code ? 'Nothing is due on this invoice.' : 'This invoice is not ready yet.')
    const c = (await this.db.one<{ name: string; mobile: string; email: string }>('SELECT name, mobile, email FROM customers WHERE id = $1', [v.customerId]))!
    let orderId = (await this.db.one<{ id: string }>(`SELECT gateway_order_id AS id FROM online_payments WHERE invoice_id = $1 AND amount = $2 AND status = 'Started' AND created_at > now() - interval '1 hour' ORDER BY created_at DESC LIMIT 1`, [v.id, v.due]))?.id
    if (!orderId) {
      orderId = (await this.razorpay<{ id: string }>('POST', '/orders', { amount: Math.round(v.due * 100), currency: 'INR', receipt: v.code, notes: { invoice: v.code } })).id
      await this.db.many('INSERT INTO online_payments (invoice_id, amount, gateway_order_id) VALUES ($1, $2, $3)', [v.id, v.due, orderId])
    }
    return { keyId: process.env.RAZORPAY_KEY_ID!, orderId, amount: Math.round(v.due * 100), currency: 'INR', description: v.code, prefill: { name: c.name, contact: c.mobile, email: c.email } }
  }
  /** Called by the page after the checkout closes. */
  async confirm(p: z.infer<typeof paid>) {
    if (!onlinePayments() || !same(p.signature, hmac(process.env.RAZORPAY_KEY_SECRET!, `${p.orderId}|${p.paymentId}`))) throw new UnauthorizedException('This payment could not be verified.')
    return { status: await this.settle(p.orderId, p.paymentId) }
  }
  /** Razorpay calls this too, so a payment is recorded even if the customer closed the page. An error makes it try again later. */
  async webhook(raw: Buffer | undefined, signature: string) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET
    if (!secret || !raw || !same(signature, hmac(secret, raw))) throw new UnauthorizedException('Wrong signature.')
    const p = (JSON.parse(raw.toString('utf8')) as { payload?: { payment?: { entity?: Payment } } }).payload?.payment?.entity
    if (p?.order_id && ['authorized', 'captured'].includes(p.status)) await this.settle(p.order_id, p.id)
    return { ok: true }
  }

  private async settle(orderId: string, paymentId: string): Promise<'Paid' | 'To check' | 'Waiting'> {
    const known = await this.db.one<Row>(`${ONLINE} WHERE x.gateway_order_id = $1`, [orderId])
    if (!known) { this.log.warn(`Payment ${paymentId} is for an order this server did not make.`); return 'Waiting' }
    if (known.status !== 'Started') return known.status === 'Paid' ? 'Paid' : 'To check'
    const paise = Math.round(known.amount * 100)
    let p = await this.razorpay<Payment>('GET', `/payments/${encodeURIComponent(paymentId)}`)
    if (p.order_id !== orderId || p.amount !== paise || p.currency !== 'INR') { this.log.error(`Payment ${paymentId} does not match ${known.code}.`); return 'Waiting' }
    if (p.status === 'authorized') p = await this.razorpay<Payment>('POST', `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: paise, currency: 'INR' })
    if (p.status !== 'captured') return 'Waiting'
    return this.db.tx(async (sql) => {
      const me = asMe({ id: known.customerId, name: 'Online payment' })
      // The invoice is locked before this row, as everywhere else.
      const v = await lockInvoice(sql, me, known.invoiceId), now = (await sql.one<Row>(`${ONLINE} WHERE x.id = $1 FOR UPDATE OF x`, [known.id]))!
      if (now.status !== 'Started') return now.status === 'Paid' ? 'Paid' : 'To check'
      if (v.due >= known.amount) {
        const payment = await this.invoices.payIn(sql, me, v.id, { splits: [{ method: 'Online', amount: known.amount, ref: paymentId }], locationId: v.locationId, riderId: null })
        await sql.many(`UPDATE online_payments SET status = 'Paid', payment_id = $2, gateway_payment_id = $3, paid_at = now() WHERE id = $1`, [known.id, payment, paymentId])
        return 'Paid'
      }
      // Someone paid at the counter meanwhile. The money is real, so it is kept in view until a person refunds it.
      await sql.many(`UPDATE online_payments SET status = 'To check', gateway_payment_id = $2, paid_at = now() WHERE id = $1`, [known.id, paymentId])
      await tellStaff(sql, me, 'Online payment to check', { roles: ['owner', 'manager'], cityId: v.cityId }, { amount: inr(known.amount), invoice_id: v.code! }, '/finance/online')
      return 'To check'
    })
  }
  /** Asks Razorpay about payments that were started and never confirmed, in case both the page and the webhook failed. */
  async sweep() {
    if (!onlinePayments()) return 0
    const open = await this.db.many<{ orderId: string }>(`SELECT gateway_order_id AS "orderId" FROM online_payments WHERE status = 'Started' AND created_at BETWEEN now() - interval '3 days' AND now() - interval '5 minutes' ORDER BY created_at DESC LIMIT 100`)
    let done = 0
    for (const { orderId } of open) try {
      const { items } = await this.razorpay<{ items: Payment[] }>('GET', `/orders/${encodeURIComponent(orderId)}/payments`), p = items.find((x) => x.status === 'captured') ?? items.find((x) => x.status === 'authorized')
      if (p && (await this.settle(orderId, p.id)) !== 'Waiting') done++
    } catch (e) { this.log.error((e as Error).message) }
    return done
  }

  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`SELECT x.*, count(*) OVER () AS total_rows FROM (${ONLINE} WHERE $1::boolean OR (v.city_id = $2 AND ($3::text IS NULL OR v.location_id = $3))) x WHERE ($4 = '' OR strpos(lower(x.code || ' ' || x."invoiceCode" || ' ' || x."customerName" || ' ' || COALESCE(x."gatewayPaymentId", '')), lower($4)) > 0) AND ($5::text IS NULL OR x.status = $5) ORDER BY x."createdAt" DESC, x.id LIMIT $6 OFFSET $7`, [...scopeOf(me), q.q, q.status ?? null, q.limit, q.offset]))
  /** The money itself is returned in the Razorpay dashboard. This records how it was sorted out. */
  resolve(me: Me, id: string, note: string) {
    rule(isManager(me), 'Only a manager can settle this.')
    return this.db.tx(async (sql) => {
      const x = await sql.one<Row & { cityId: string }>(`${ONLINE} WHERE x.id = $1 AND ($2::boolean OR v.city_id = $3) FOR UPDATE OF x`, [id, ...scopeOf(me).slice(0, 2)])
      if (!x) throw new NotFoundException('Online payment not found.')
      rule(x.status === 'To check', 'This payment does not need checking.')
      await sql.many(`UPDATE online_payments SET status = 'Settled', note = $2, settled_by = $3 WHERE id = $1`, [id, note, me.name])
      await audit(sql, me, 'Financial', 'Online payment settled', x.code, { before: `₹${x.amount} to check`, after: 'Settled', reason: note, cityId: x.cityId })
      return sql.one(`${ONLINE} WHERE x.id = $1`, [id])
    })
  }
}

@Controller()
export class OnlineController {
  constructor(@Inject(OnlineService) private readonly online: OnlineService) {}
  @Public() @Post('payments/razorpay/webhook') @HttpCode(200)
  webhook(@Req() r: { rawBody?: Buffer }, @Headers('x-razorpay-signature') signature = '') { return this.online.webhook(r.rawBody, signature) }
  /** Needs no sign-in: the signature proves it, and only Washinton's own payments are known. */
  @Public() @Post('payments/online/confirm') @HttpCode(200)
  confirm(@Body(new Valid(paid)) b: z.infer<typeof paid>) { return this.online.confirm(b) }
  @Can('Billing', 'view') @Get('online-payments')
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.online.list(me, q) }
  @Can('Billing', 'edit') @Post('online-payments/:id/settle') @HttpCode(200)
  settle(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(settled)) b: { note: string }) { return this.online.resolve(me, id, b.note) }
}
