/** Everything the customer app needs. Each query is limited to the signed-in customer, and shows nothing that is only for staff. */
import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { decrypt } from '../auth/crypto.js'
import { CurrentCustomer, ForCustomer, Public, asMe, type Customer } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { photoFile } from '../common/images.js'
import { webPushKey } from '../common/webpush.js'
import { Db } from '../db/db.js'
import { InvoicesService } from '../finance/invoices.js'
import { OnlineService, onlinePayments } from '../finance/online.js'
import type { InvoicePdf } from '../finance/pdf.js'
import { INVOICE } from '../finance/shared.js'
import { browser, pushDevice, saveBrowser, saveDevice } from '../insight/notifications.js'
import { BannersService } from '../org/banners.js'
import { phone, pin, text } from '../org/places.js'
import { CustomersService, address, email, type AddressInput } from '../sales/customers.js'
import { ComplaintsService, complaint, message } from '../sales/complaints.js'
import { OrdersService } from '../sales/orders.js'
import { PickupsService, ownPickup } from '../sales/pickups.js'
import { QuotationsService } from '../sales/quotations.js'
import { SERVICES, coverage, pickupSlots, reason, servedAddress, when } from '../sales/shared.js'
import { LINE, answer, pdfFile } from './links.js'

const profile = z.object({ name: text(120), email, altMobile: z.union([z.literal(''), phone]).default(''), whatsappConsent: z.boolean() })
const list = z.object({ limit: page.limit, offset: page.offset, open: z.stringbool().optional() }), area = z.object({ cityId: z.string().min(1), pin })
type List = z.infer<typeof list>
const newTime = z.object({ scheduledAt: when }), destination = z.object({ fulfilment: z.enum(['Home Delivery', 'Hub Collection', 'Spoke Collection']), destinationId: z.string().min(1) }), slotsFor = z.object({ addressId: z.string().min(1) })

/** Steps inside the laundry, such as a failed quality check, are one step for the customer. */
const STATUS = `CASE WHEN o.stage IN ('Received at Spoke', 'In Transit to Hub', 'Inspection') THEN 'Received' WHEN o.stage IN ('In Production', 'Quality Control', 'Packing') THEN 'In process' ELSE o.stage END`
const EVENTS = (column: 'order_id' | 'pickup_id', id: string) => `COALESCE((SELECT json_agg(json_build_object('at', t.at, 'title', t.title) ORDER BY t.id) FROM timeline_events t WHERE t.${column} = ${id} AND NOT t.internal AND t.title NOT LIKE 'Handover blocked%'), '[]')`
const PLACE = (id: string) => `(SELECT json_build_object('name', l.name, 'address', l.address, 'locality', l.locality, 'pin', l.pin, 'phone', l.phone) FROM locations l WHERE l.id = ${id})`
const ADDRESS = (id: string) => `(SELECT json_build_object('id', a.id, 'label', a.label, 'line', a.line, 'locality', a.locality, 'pin', a.pin, 'lat', a.lat, 'lng', a.lng) FROM addresses a WHERE a.id = ${id})`
/** Only while the rider is on the way to this customer, and only if it is recent. */
const RIDER = (id: string) => `(SELECT json_build_object('name', e.name, 'position', CASE WHEN r.located_at > now() - interval '10 minutes' THEN json_build_object('lat', r.lat, 'lng', r.lng, 'at', r.located_at) END) FROM riders r JOIN employees e ON e.id = r.employee_id WHERE r.employee_id = ${id})`
const PICKUP = `SELECT p.id, p.code, p.status, p.services, p.scheduled_at AS "scheduledAt", p.created_at AS "createdAt", p.order_id AS "orderId", CASE WHEN p.status IN ('Failed attempt', 'Cancelled') THEN p.fail_reason ELSE '' END AS reason, ${ADDRESS('p.address_id')} AS address, CASE WHEN p.status = 'On the way' THEN ${RIDER('p.rider_id')} END AS rider`
const ORDER = `SELECT o.id, o.code, ${STATUS} AS status, o.services, o.garment_count AS "garmentCount", o.amount, greatest(0, o.amount - o.paid) AS due, o.fulfilment, o.created_at AS "createdAt", o.due_at AS "dueAt", o.closed_at AS "closedAt", EXISTS (SELECT 1 FROM quotations q WHERE q.order_id = o.id AND q.status = 'Sent') AS "needsApproval"`

@Injectable()
export class CustomerAppService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(CustomersService) private readonly customers: CustomersService, @Inject(PickupsService) private readonly pickupsOf: PickupsService, @Inject(OrdersService) private readonly ordersOf: OrdersService, @Inject(QuotationsService) private readonly quotations: QuotationsService, @Inject(InvoicesService) private readonly invoicesOf: InvoicesService, @Inject(OnlineService) private readonly online: OnlineService, @Inject(ComplaintsService) readonly complaints: ComplaintsService, @Inject(BannersService) readonly banners: BannersService) {}
  /** Stops a change to a record of someone else. */
  private async own(from: string, c: Customer, id: string) {
    if (!(await this.db.one(`SELECT 1 FROM ${from} AND x.id = $2`, [c.id, id]))) throw new NotFoundException('Not found.')
  }

  /** What the first screen needs, before and after sign-in. */
  async about() {
    const [c, cities] = await Promise.all([this.db.one('SELECT brand_name AS brand, support_phone AS phone, support_email AS email FROM company_settings'), this.db.many(`SELECT id, name, pins FROM cities WHERE status = 'Active' ORDER BY name`)])
    return { support: c ?? null, services: SERVICES, cities, onlinePayments: onlinePayments(), webPushKey: webPushKey() }
  }
  async me(c: Customer) {
    return { ...(await this.db.one(`SELECT c.id, c.code, c.name, c.type, c.mobile, c.alt_mobile AS "altMobile", c.email, c.whatsapp_consent AS "whatsappConsent", c.prepaid_balance AS "prepaidBalance", c.loyalty_points AS "loyaltyPoints", c.status <> 'Blacklisted' AS "canBook" FROM customers c WHERE c.id = $1`, [c.id])), addresses: await this.addresses(c), credit: c.type === 'B2B' ? await this.invoicesOf.creditOf(c.id) : null }
  }
  addresses = (c: Customer) => this.db.many('SELECT id, label, line, locality, pin, city_id AS "cityId", is_default AS "isDefault", lat, lng FROM addresses WHERE customer_id = $1 AND removed_at IS NULL ORDER BY is_default DESC, id', [c.id])
  async saveProfile(c: Customer, p: z.infer<typeof profile>) {
    await this.db.tx(async (sql) => {
      const code = (await sql.one<{ code: string }>('UPDATE customers SET name = $2, email = $3, alt_mobile = $4, whatsapp_consent = $5 WHERE id = $1 RETURNING code', [c.id, p.name, p.email, p.altMobile, p.whatsappConsent]))!.code
      await audit(sql, asMe(c), 'Customer', 'Customer updated', code, { after: 'In the customer app' })
    })
    return this.me(c)
  }
  async saveAddress(c: Customer, a: AddressInput, id?: string) { await this.customers.saveAddress(c.id, a, id); return this.addresses(c) }
  async removeAddress(c: Customer, id: string) { await this.customers.removeAddress(c.id, id); return this.addresses(c) }

  pickups = async (c: Customer, q: List) => paged(await this.db.many(`${PICKUP}, count(*) OVER () AS total_rows FROM pickups p WHERE p.customer_id = $1 AND ($2::boolean IS NULL OR (p.status NOT IN ('Handed over at Hub', 'Cancelled')) = $2) ORDER BY p.created_at DESC, p.id LIMIT $3 OFFSET $4`, [c.id, q.open ?? null, q.limit, q.offset]))
  async pickup(c: Customer, id: string) {
    const p = await this.db.one(`${PICKUP}, ${EVENTS('pickup_id', 'p.id')} AS timeline FROM pickups p WHERE p.customer_id = $1 AND p.id = $2`, [c.id, id])
    if (!p) throw new NotFoundException('Pickup not found.')
    return p
  }
  async book(c: Customer, b: z.infer<typeof ownPickup>) {
    const p = (await this.pickupsOf.create(asMe(c), { ...b, customerId: c.id, source: 'Customer PWA' })) as { id: string; hubId: string }
    return { pickup: await this.pickup(c, p.id), warning: await this.pickupsOf.closedReason(asMe(c), p.hubId, b.scheduledAt) }
  }
  /** Pickup times at the Hub that serves this address. */
  async slots(c: Customer, addressId: string) { return pickupSlots(this.db, (await servedAddress(this.db, c.id, addressId)).hubId) }
  async reschedule(c: Customer, id: string, at: string) {
    await this.own('pickups x WHERE x.customer_id = $1', c, id)
    const p = (await this.pickupsOf.reschedule(asMe(c), id, at)) as unknown as { hubId: string }
    return { pickup: await this.pickup(c, id), warning: await this.pickupsOf.closedReason(asMe(c), p.hubId, at) }
  }
  async cancelPickup(c: Customer, id: string, why: string) { await this.own('pickups x WHERE x.customer_id = $1', c, id); await this.pickupsOf.cancel(asMe(c), id, why); return this.pickup(c, id) }

  orders = async (c: Customer, q: List) => paged(await this.db.many(`${ORDER}, count(*) OVER () AS total_rows FROM orders o WHERE o.customer_id = $1 AND ($2::boolean IS NULL OR (o.closed_at IS NULL) = $2) ORDER BY o.number DESC LIMIT $3 OFFSET $4`, [c.id, q.open ?? null, q.limit, q.offset]))
  async order(c: Customer, id: string) {
    const o = await this.db.one<{ otp: string | null }>(`${ORDER}, ${EVENTS('order_id', 'o.id')} AS timeline, ${ADDRESS('o.delivery_address_id')} AS "deliveryAddress", ${PLACE('o.collection_location_id')} AS "collectFrom",
      COALESCE((SELECT json_agg(json_build_object('id', g.id, 'type', g.type, 'colour', g.colour, 'service', g.service, 'condition', g.condition, 'onHold', g.hold_reason, 'photos', ARRAY(SELECT p.id FROM garment_photos p WHERE p.garment_id = g.id ORDER BY p.created_at, p.id)) ORDER BY g.number) FROM garments g WHERE g.order_id = o.id AND (g.inspected OR g.stage = 'Held')), '[]') AS garments,
      (SELECT json_build_object('id', q.id, 'code', q.code, 'status', q.status, 'total', q.total, 'changeReason', q.change_reason, 'lines', (SELECT json_agg(${LINE} ORDER BY l.position) FROM quotation_lines l WHERE l.quotation_id = q.id)) FROM quotations q WHERE q.order_id = o.id AND q.status IN ('Sent', 'Approved', 'Rejected') ORDER BY q.version DESC LIMIT 1) AS quotation,
      (SELECT json_build_object('id', v.id, 'code', v.code) FROM invoice_orders x JOIN invoices v ON v.id = x.invoice_id WHERE x.order_id = o.id AND v.state = 'Issued') AS invoice,
      (SELECT json_build_object('status', d.status, 'scheduledAt', d.scheduled_at, 'deliveredAt', d.delivered_at, 'receivedBy', d.received_by, 'rider', CASE WHEN d.status = 'Out for delivery' THEN ${RIDER('d.rider_id')} END) FROM deliveries d WHERE d.order_id = o.id AND d.status <> 'Cancelled') AS delivery,
      (SELECT d.otp FROM deliveries d WHERE d.order_id = o.id AND d.status = 'Out for delivery') AS otp FROM orders o WHERE o.customer_id = $1 AND o.id = $2`, [c.id, id])
    if (!o) throw new NotFoundException('Order not found.')
    const { otp, ...order } = o
    // Only the customer sees this. They tell it to the rider after receiving the order.
    return { ...order, deliveryOtp: otp && decrypt(otp) }
  }
  /** Where this order can go: the customer's own addresses in the same city, its Hub and its Spokes. */
  async destinations(c: Customer, id: string) {
    await this.own('orders x WHERE x.customer_id = $1', c, id)
    return this.db.many(`SELECT * FROM (SELECT 'Home Delivery' AS fulfilment, a.id, a.label AS name, a.line || ', ' || a.locality || ' ' || a.pin AS address, o.delivery_address_id IS NOT DISTINCT FROM a.id AS chosen, 0 AS sort FROM orders o JOIN cities c ON c.id = o.city_id AND c.status = 'Active' JOIN addresses a ON a.customer_id = o.customer_id AND a.city_id = o.city_id AND a.removed_at IS NULL AND a.pin = ANY(c.pins) WHERE o.id = $1
      UNION ALL SELECT l.type || ' Collection', l.id, l.name, l.address || ', ' || l.locality || ' ' || l.pin, o.collection_location_id IS NOT DISTINCT FROM l.id, CASE l.type WHEN 'Hub' THEN 1 ELSE 2 END FROM orders o JOIN locations l ON l.city_id = o.city_id AND l.status = 'Active' WHERE o.id = $1) x ORDER BY sort, name`, [id])
  }
  async redirect(c: Customer, id: string, d: z.infer<typeof destination>) {
    const to = ((await this.destinations(c, id)) as { id: string; fulfilment: string; chosen: boolean }[]).find((x) => x.id === d.destinationId && x.fulfilment === d.fulfilment)
    rule(to, 'Choose one of the places in the list.')
    if (!to.chosen) await this.ordersOf.changeFulfilment(asMe(c), id, { ...d, customerConfirmed: true })
    return this.order(c, id)
  }
  async photo(c: Customer, id: string) { return photoFile(await this.db.one<{ file: string; mime: string }>('SELECT p.file, p.mime FROM garment_photos p JOIN garments g ON g.id = p.garment_id JOIN orders o ON o.id = g.order_id WHERE o.customer_id = $1 AND p.id = $2', [c.id, id])) }
  async cancelOrder(c: Customer, id: string, why: string) { await this.own('orders x WHERE x.customer_id = $1', c, id); const { cancelled } = await this.ordersOf.cancel(asMe(c), id, why); return { cancelled, order: await this.order(c, id) } }
  async decide(c: Customer, id: string, a: z.infer<typeof answer>) {
    const q = await this.db.one<{ orderId: string }>('SELECT q.order_id AS "orderId" FROM quotations q JOIN orders o ON o.id = q.order_id WHERE o.customer_id = $1 AND q.id = $2', [c.id, id])
    if (!q) throw new NotFoundException('Quotation not found.')
    await this.quotations.decide(asMe(c), id, { ...a, channel: 'Customer PWA' })
    return this.order(c, q.orderId)
  }

  invoices = async (c: Customer, q: List) => paged(await this.db.many(`SELECT v.id, v.code, v.status, v.total, v.credited, v.due, v."issuedAt", v."dueAt", v.orders, count(*) OVER () AS total_rows FROM (${INVOICE} WHERE v.customer_id = $1 AND v.state = 'Issued') v WHERE ($2::boolean IS NULL OR (v.due > 0) = $2) ORDER BY v."issuedAt" DESC, v.id LIMIT $3 OFFSET $4`, [c.id, q.open ?? null, q.limit, q.offset]))
  private async invoice(c: Customer, id: string) { await this.own(`invoices x WHERE x.customer_id = $1 AND x.state = 'Issued'`, c, id); return (await this.invoicesOf.get(asMe(c), id)) as unknown as InvoicePdf }
  pdf = async (c: Customer, id: string) => pdfFile(await this.invoice(c, id))
  async pay(c: Customer, id: string) { await this.own('invoices x WHERE x.customer_id = $1', c, id); return this.online.start(id, c.id) }
  prepaid = async (c: Customer, q: List) => paged(await this.db.many('SELECT id, type, amount, balance_after AS "balanceAfter", at, count(*) OVER () AS total_rows FROM prepaid_txns WHERE customer_id = $1 ORDER BY at DESC, id LIMIT $2 OFFSET $3', [c.id, q.limit, q.offset]))

  notifications = async (c: Customer, q: List) => paged(await this.db.many(`SELECT id, event AS title, body, link, at, read_at IS NOT NULL AS read, count(*) OVER () AS total_rows FROM notifications WHERE customer_id = $1 AND channel = 'In-app' ORDER BY id DESC LIMIT $2 OFFSET $3`, [c.id, q.limit, q.offset]))
  readAll = (c: Customer) => this.db.many(`UPDATE notifications SET read_at = now() WHERE customer_id = $1 AND channel = 'In-app' AND read_at IS NULL`, [c.id])
  addDevice = (c: Customer, token: string) => saveDevice(this.db, 'customer_id', c.id, token)
  addBrowser = (c: Customer, b: z.infer<typeof browser>) => saveBrowser(this.db, 'customer_id', c.id, b)
  removeDevice = (c: Customer, token: string) => this.db.many('DELETE FROM push_devices WHERE token = $1 AND customer_id = $2', [token, c.id])
  coverage = (cityId: string, code: string) => coverage(this.db, cityId, code)
}

@ForCustomer()
@Controller('customer')
export class CustomerAppController {
  constructor(@Inject(CustomerAppService) private readonly app: CustomerAppService) {}
  @Public() @Get('about')
  about() { return this.app.about() }
  @Get('banners')
  banners(@CurrentCustomer() c: Customer) { return this.app.banners.shownTo(c.id) }
  /** A new picture has a new name, so a kept one is never out of date. */
  @Public() @Get('banners/:file') @Header('Cache-Control', 'public, max-age=31536000, immutable') @Header('X-Content-Type-Options', 'nosniff')
  picture(@Param('file') file: string) { return this.app.banners.picture(file) }
  @Get('me')
  me(@CurrentCustomer() c: Customer) { return this.app.me(c) }
  @Put('me')
  save(@CurrentCustomer() c: Customer, @Body(new Valid(profile)) b: z.infer<typeof profile>) { return this.app.saveProfile(c, b) }
  @Post('addresses')
  addAddress(@CurrentCustomer() c: Customer, @Body(new Valid(address)) b: AddressInput) { return this.app.saveAddress(c, b) }
  @Put('addresses/:id')
  editAddress(@CurrentCustomer() c: Customer, @Param('id') id: string, @Body(new Valid(address)) b: AddressInput) { return this.app.saveAddress(c, b, id) }
  @Delete('addresses/:id')
  removeAddress(@CurrentCustomer() c: Customer, @Param('id') id: string) { return this.app.removeAddress(c, id) }
  @Get('coverage')
  coverage(@Query(new Valid(area)) q: z.infer<typeof area>) { return this.app.coverage(q.cityId, q.pin) }
  @Get('pickups')
  pickups(@CurrentCustomer() c: Customer, @Query(new Valid(list)) q: List) { return this.app.pickups(c, q) }
  @Get('pickups/:id')
  pickup(@CurrentCustomer() c: Customer, @Param('id') id: string) { return this.app.pickup(c, id) }
  /** `warning` says so if the place is closed at that time. The booking is made anyway. */
  @Post('pickups')
  book(@CurrentCustomer() c: Customer, @Body(new Valid(ownPickup)) b: z.infer<typeof ownPickup>) { return this.app.book(c, b) }
  @Get('pickup-slots')
  slots(@CurrentCustomer() c: Customer, @Query(new Valid(slotsFor)) q: { addressId: string }) { return this.app.slots(c, q.addressId) }
  @Post('pickups/:id/reschedule') @HttpCode(200)
  reschedule(@CurrentCustomer() c: Customer, @Param('id') id: string, @Body(new Valid(newTime)) b: { scheduledAt: string }) { return this.app.reschedule(c, id, b.scheduledAt) }
  @Post('pickups/:id/cancel') @HttpCode(200)
  cancelPickup(@CurrentCustomer() c: Customer, @Param('id') id: string, @Body(new Valid(reason)) b: { reason: string }) { return this.app.cancelPickup(c, id, b.reason) }
  @Get('orders')
  orders(@CurrentCustomer() c: Customer, @Query(new Valid(list)) q: List) { return this.app.orders(c, q) }
  @Get('orders/:id') @Header('Cache-Control', 'no-store')
  order(@CurrentCustomer() c: Customer, @Param('id') id: string) { return this.app.order(c, id) }
  @Get('orders/:id/destinations')
  destinations(@CurrentCustomer() c: Customer, @Param('id') id: string) { return this.app.destinations(c, id) }
  /** Until the order is on the way to the customer. */
  @Post('orders/:id/destination') @HttpCode(200)
  redirect(@CurrentCustomer() c: Customer, @Param('id') id: string, @Body(new Valid(destination)) b: z.infer<typeof destination>) { return this.app.redirect(c, id, b) }
  /** Cancels only before production starts. After that the request is recorded and `cancelled` is false. */
  @Post('orders/:id/cancel') @HttpCode(200)
  cancelOrder(@CurrentCustomer() c: Customer, @Param('id') id: string, @Body(new Valid(reason)) b: { reason: string }) { return this.app.cancelOrder(c, id, b.reason) }
  @Get('photos/:id') @Header('Cache-Control', 'private, max-age=86400') @Header('X-Content-Type-Options', 'nosniff')
  photo(@CurrentCustomer() c: Customer, @Param('id') id: string) { return this.app.photo(c, id) }
  @Post('quotations/:id/decide') @HttpCode(200)
  decide(@CurrentCustomer() c: Customer, @Param('id') id: string, @Body(new Valid(answer)) b: z.infer<typeof answer>) { return this.app.decide(c, id, b) }
  /** `open=true` gives only the invoices with something due. */
  @Get('invoices')
  invoices(@CurrentCustomer() c: Customer, @Query(new Valid(list)) q: List) { return this.app.invoices(c, q) }
  @Get('invoices/:id/pdf') @Header('Cache-Control', 'no-store')
  pdf(@CurrentCustomer() c: Customer, @Param('id') id: string) { return this.app.pdf(c, id) }
  /** Opens a payment. Afterwards the app calls POST payments/online/confirm. */
  @Post('invoices/:id/pay') @HttpCode(200)
  pay(@CurrentCustomer() c: Customer, @Param('id') id: string) { return this.app.pay(c, id) }
  @Get('prepaid')
  prepaid(@CurrentCustomer() c: Customer, @Query(new Valid(list)) q: List) { return this.app.prepaid(c, q) }
  @Get('notifications')
  notifications(@CurrentCustomer() c: Customer, @Query(new Valid(list)) q: List) { return this.app.notifications(c, q) }
  @Post('notifications/read') @HttpCode(204)
  async read(@CurrentCustomer() c: Customer) { await this.app.readAll(c) }
  @Get('complaints')
  complaints(@CurrentCustomer() c: Customer, @Query(new Valid(list)) q: List) { return this.app.complaints.mine(c, q) }
  @Get('complaints/:id')
  complaint(@CurrentCustomer() c: Customer, @Param('id') id: string) { return this.app.complaints.mineOne(c, id) }
  @Post('complaints')
  report(@CurrentCustomer() c: Customer, @Body(new Valid(complaint)) b: z.infer<typeof complaint>) { return this.app.complaints.report(c, b) }
  @Post('complaints/:id/messages')
  write(@CurrentCustomer() c: Customer, @Param('id') id: string, @Body(new Valid(message)) b: { text: string }) { return this.app.complaints.write(c, id, b.text) }
  /** What `PushManager.subscribe` of the browser gives, with `webPushKey` of `about` as its key. */
  @Post('web-push') @HttpCode(204)
  async addBrowser(@CurrentCustomer() c: Customer, @Body(new Valid(browser)) b: z.infer<typeof browser>) { await this.app.addBrowser(c, b) }
  @Delete('web-push') @HttpCode(204)
  async removeBrowser(@CurrentCustomer() c: Customer, @Body(new Valid(browser.pick({ endpoint: true }))) b: { endpoint: string }) { await this.app.removeDevice(c, b.endpoint) }
  @Post('push-devices') @HttpCode(204)
  async addDevice(@CurrentCustomer() c: Customer, @Body(new Valid(pushDevice)) b: { token: string }) { await this.app.addDevice(c, b.token) }
  @Delete('push-devices') @HttpCode(204)
  async removeDevice(@CurrentCustomer() c: Customer, @Body(new Valid(pushDevice)) b: { token: string }) { await this.app.removeDevice(c, b.token) }
}
