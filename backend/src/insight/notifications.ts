/** Each person's notifications, what was sent to customers, and the wording of every message. */
import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, isCompanyWide, isManager, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { customerLink } from '../common/links.js'
import { FIELD, inr, tellCustomer } from '../common/notify.js'
import { pushAddress, webPushKey } from '../common/webpush.js'
import { whatsappConnected } from '../common/whatsapp.js'
import { Db } from '../db/db.js'
import { getInvoice } from '../finance/shared.js'
import { text } from '../org/places.js'

const mineQuery = z.object({ ...page, unread: z.stringbool().optional() })
const read = z.object({ ids: z.array(z.number().int()).max(500).optional() })
const historyQuery = z.object({ ...page, audience: z.enum(['Staff', 'Customer']).optional(), status: z.enum(['Delivered', 'Queued', 'Retrying', 'Sent', 'Failed', 'Not sent']).optional() })
const wording = z.object({ template: text(1000), whatsapp: z.boolean(), push: z.boolean() })
interface Rule { event: string; audience: string; template: string; fields: string[]; whatsapp: boolean; push: boolean }

@Injectable()
export class NotificationsService {
  constructor(@Inject(Db) private readonly db: Db) {}
  async mine(me: Me, q: z.infer<typeof mineQuery>) {
    const { unread } = (await this.db.one<{ unread: number }>('SELECT count(*) AS unread FROM notifications WHERE employee_id = $1 AND read_at IS NULL', [me.id]))!
    return { unread, ...paged(await this.db.many(`SELECT id, event, event AS title, body, link, at, read_at IS NOT NULL AS read, count(*) OVER () AS total_rows FROM notifications WHERE employee_id = $1 AND ($2::boolean IS NULL OR (read_at IS NULL) = $2) ORDER BY id DESC LIMIT $3 OFFSET $4`, [me.id, q.unread ?? null, q.limit, q.offset])) }
  }
  /** Without ids, everything is marked read. */
  read = async (me: Me, ids?: number[]) => ({ read: (await this.db.many('UPDATE notifications SET read_at = now() WHERE employee_id = $1 AND read_at IS NULL AND ($2::bigint[] IS NULL OR id = ANY($2)) RETURNING id', [me.id, ids ?? null])).length })
  async history(me: Me, q: z.infer<typeof historyQuery>) {
    if (!isManager(me) && !isCompanyWide(me)) throw new ForbiddenException('Only managers and Customer Care see everyone’s notifications.')
    return paged(await this.db.many(`SELECT n.id, n.event, n.body, n.channel, n.status, n.tries, n.error, n.link, n.at, CASE WHEN n.customer_id IS NULL THEN 'Staff' ELSE 'Customer' END AS audience, COALESCE(c.name, e.name) AS recipient, count(*) OVER () AS total_rows
      FROM notifications n LEFT JOIN customers c ON c.id = n.customer_id LEFT JOIN employees e ON e.id = n.employee_id WHERE ($1::boolean OR n.city_id = $2) AND ($3 = '' OR strpos(lower(n.event || ' ' || n.body || ' ' || COALESCE(c.name, e.name)), lower($3)) > 0)
      AND ($4::text IS NULL OR (n.customer_id IS NULL) = ($4 = 'Staff')) AND ($5::text IS NULL OR n.status = $5) ORDER BY n.id DESC LIMIT $6 OFFSET $7`, [...scopeOf(me).slice(0, 2), q.q, q.audience ?? null, q.status ?? null, q.limit, q.offset]))
  }
  async retry(id: string) {
    rule(whatsappConnected(), 'WhatsApp is not connected yet.')
    rule(/^\d{1,18}$/.test(id) && (await this.db.one(`UPDATE notifications SET status = 'Queued', next_try_at = now(), tries = 0, error = '' WHERE id = $1 AND status IN ('Failed', 'Not sent') AND event <> 'Delivery OTP' AND at > now() - interval '12 hours' RETURNING id`, [id])), 'Only a failed message from the last 12 hours can be sent again. For an OTP, issue a new one.')
    return { queued: true }
  }

  rules = async () => ({ whatsappConnected: whatsappConnected(), rules: await this.db.many<Rule>('SELECT event, audience, template, fields, whatsapp, push FROM notification_rules ORDER BY sort') })
  saveRule(me: Me, event: string, r: z.infer<typeof wording>) {
    return this.db.tx(async (sql) => {
      const old = await sql.one<Rule>('SELECT * FROM notification_rules WHERE event = $1 FOR UPDATE', [event])
      if (!old) throw new NotFoundException('Notification not found.')
      const unknown = [...r.template.matchAll(FIELD)].map((m) => m[1]!).find((f) => !old.fields.includes(f))
      rule(!unknown, `{{${unknown}}} is not available here. Use ${old.fields.map((f) => `{{${f}}}`).join(', ')}.`)
      rule(event !== 'Delivery OTP' || r.template.includes('{{otp}}'), 'The message must contain {{otp}}.')
      rule(old.audience === 'Customer' || !r.whatsapp, 'Staff notifications are shown in the app only.')
      await sql.many('UPDATE notification_rules SET template = $2, whatsapp = $3, push = $4 WHERE event = $1', [event, r.template, r.whatsapp, r.push])
      const say = (x: { template: string; whatsapp: boolean; push: boolean }) => `WhatsApp ${x.whatsapp ? 'on' : 'off'}, push ${x.push ? 'on' : 'off'}: ${x.template}`
      await audit(sql, me, 'Configuration', 'Notification changed', event, { before: say(old), after: say(r) })
      return sql.one('SELECT event, audience, template, fields, whatsapp, push FROM notification_rules WHERE event = $1', [event])
    })
  }
  /** Sent by a person, at most once a day for each invoice. */
  remind(me: Me, invoiceId: string) {
    return this.db.tx(async (sql) => {
      const v = await getInvoice(sql, me, invoiceId, 'FOR UPDATE OF v'), link = `/finance/invoices/${v.id}`
      rule(v.due > 0, 'Nothing is due on this invoice.')
      rule(!(await sql.one(`SELECT 1 FROM notifications WHERE link = $1 AND event = 'Payment reminder' AND status NOT IN ('Failed', 'Not sent') AND at > now() - interval '1 day'`, [link])), 'A reminder was already sent today.')
      rule(await tellCustomer(sql, 'Payment reminder', v.customerId, v.cityId, { invoice_id: v.code!, amount: inr(v.due), link: customerLink('i', v.id) }, link), whatsappConnected() ? 'This customer has not agreed to WhatsApp messages, or reminders are switched off.' : 'WhatsApp is not connected yet.')
      return { queued: true }
    })
  }
}

const AREA = 'SLA & notifications', device = z.object({ token: z.string().regex(/^Expo(nent)?PushToken\[[\w-]{1,100}\]$/, 'This is not an Expo push token.') })
/** A phone belongs to whoever signed in on it last. */
export const saveDevice = (db: Db, column: 'employee_id' | 'customer_id', id: string, token: string) => db.many(`INSERT INTO push_devices (token, ${column}) VALUES ($1, $2) ON CONFLICT (token) DO UPDATE SET employee_id = EXCLUDED.employee_id, customer_id = EXCLUDED.customer_id`, [token, id])
export { device as pushDevice }
const key = (bytes: number) => z.string().regex(/^[\w-]+=*$/).refine((v) => Buffer.from(v, 'base64url').length === bytes, 'This is not a browser push key.')
export const browser = z.object({ endpoint: z.string().max(1000).refine(pushAddress, 'This browser’s push service is not known.'), keys: z.object({ p256dh: key(65), auth: key(16) }) })
export const saveBrowser = (db: Db, column: 'employee_id' | 'customer_id', id: string, b: z.infer<typeof browser>) => db.many(`INSERT INTO push_devices (token, ${column}, p256dh, auth) VALUES ($1, $2, $3, $4) ON CONFLICT (token) DO UPDATE SET employee_id = EXCLUDED.employee_id, customer_id = EXCLUDED.customer_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`, [b.endpoint, id, b.keys.p256dh, b.keys.auth])

@Controller()
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService, @Inject(Db) private readonly db: Db) {}
  /** The staff and rider apps call this after sign-in, and remove the token at sign-out. */
  @Post('push-devices') @HttpCode(204)
  async addDevice(@CurrentUser() me: Me, @Body(new Valid(device)) b: { token: string }) { await saveDevice(this.db, 'employee_id', me.id, b.token) }
  @Delete('push-devices') @HttpCode(204)
  async removeDevice(@CurrentUser() me: Me, @Body(new Valid(device)) b: { token: string }) { await this.db.many('DELETE FROM push_devices WHERE token = $1 AND employee_id = $2', [b.token, me.id]) }
  /** The rider app runs in a browser: it subscribes with this key and sends what `PushManager.subscribe` gives. */
  @Get('web-push')
  browserKey() { return { key: webPushKey() } }
  @Post('web-push') @HttpCode(204)
  async addBrowser(@CurrentUser() me: Me, @Body(new Valid(browser)) b: z.infer<typeof browser>) { await saveBrowser(this.db, 'employee_id', me.id, b) }
  @Delete('web-push') @HttpCode(204)
  async removeBrowser(@CurrentUser() me: Me, @Body(new Valid(browser.pick({ endpoint: true }))) b: { endpoint: string }) { await this.db.many('DELETE FROM push_devices WHERE token = $1 AND employee_id = $2', [b.endpoint, me.id]) }
  /** Everyone, riders too, can read their own. */
  @Get('notifications')
  mine(@CurrentUser() me: Me, @Query(new Valid(mineQuery)) q: z.infer<typeof mineQuery>) { return this.notifications.mine(me, q) }
  @Post('notifications/read') @HttpCode(200)
  read(@CurrentUser() me: Me, @Body(new Valid(read)) b: z.infer<typeof read>) { return this.notifications.read(me, b.ids) }
  @Can(AREA, 'view') @Get('notifications/history')
  history(@CurrentUser() me: Me, @Query(new Valid(historyQuery)) q: z.infer<typeof historyQuery>) { return this.notifications.history(me, q) }
  @Can(AREA, 'edit') @Post('notifications/:id/retry') @HttpCode(200)
  retry(@Param('id') id: string) { return this.notifications.retry(id) }
  @Can(AREA, 'view') @Get('notification-rules')
  rules() { return this.notifications.rules() }
  @Can('Integrations', 'edit') @Put('notification-rules/:event')
  save(@CurrentUser() me: Me, @Param('event') event: string, @Body(new Valid(wording)) b: z.infer<typeof wording>) { return this.notifications.saveRule(me, event, b) }
  @Can('Billing', 'edit') @Post('invoices/:id/remind') @HttpCode(200)
  remind(@CurrentUser() me: Me, @Param('id') id: string) { return this.notifications.remind(me, id) }
}
