/** Sends queued WhatsApp messages and push notifications. */
import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common'
import { decrypt } from '../auth/crypto.js'
import { sendWebPush, type Browser } from '../common/webpush.js'
import { Refused, sendWhatsApp, whatsappConnected } from '../common/whatsapp.js'
import { Db } from '../db/db.js'

const MAX_TRIES = 4, WAIT_MINUTES = [1, 5, 15]
interface Waiting { id: number; event: string; params: string[]; secret: string | null; tries: number; mobile: string; mobileKey: string; late: boolean }

@Injectable()
export class Outbox implements OnApplicationShutdown {
  private readonly log = new Logger('Outbox')
  private timer?: NodeJS.Timeout
  private busy: Promise<number> | null = null
  constructor(@Inject(Db) private readonly db: Db) {}
  start() { this.timer = setInterval(() => void this.run().catch((e: Error) => this.log.error(e.message)), 5000) }
  async onApplicationShutdown() { clearInterval(this.timer); await this.busy?.catch(() => 0) }
  /** Sends what is due and returns how many were tried. */
  run() { return (this.busy ??= Promise.all([this.send(), this.push()]).then(([a, b]) => a + b).finally(() => { this.busy = null })) }

  private async send() {
    if (!whatsappConnected()) return 0
    // Taking a message also sets its next try, so two servers never send it together and a crash only delays it.
    const list = await this.db.many<Waiting>(`UPDATE notifications n SET status = 'Retrying', tries = tries + 1, next_try_at = now() + interval '5 minutes' FROM customers c WHERE c.id = n.customer_id AND n.id IN (SELECT id FROM notifications WHERE next_try_at <= now() ORDER BY next_try_at LIMIT 20 FOR UPDATE SKIP LOCKED)
      RETURNING n.id, n.event, n.params, n.secret, n.tries, c.mobile, c.mobile_key AS "mobileKey", n.at < now() - CASE WHEN n.secret IS NULL THEN interval '12 hours' ELSE interval '15 minutes' END AS late`)
    await Promise.all(list.map(async (n) => {
      try {
        if (n.late) throw new Refused('Too old to send.')
        await sendWhatsApp(n.mobile.startsWith('+') ? n.mobile.replace(/\D/g, '') : `91${n.mobileKey}`, n.event, n.params, n.secret && decrypt(n.secret))
        await this.db.many(`UPDATE notifications SET status = 'Sent', next_try_at = NULL, secret = NULL, error = '' WHERE id = $1`, [n.id])
      } catch (e) {
        const stop = e instanceof Refused || n.tries >= MAX_TRIES, message = (e instanceof Error ? e.message : String(e)).slice(0, 300)
        await this.db.many(`UPDATE notifications SET status = CASE WHEN $2 THEN 'Failed' ELSE 'Retrying' END, next_try_at = CASE WHEN NOT $2 THEN now() + make_interval(mins => $3) END, secret = CASE WHEN NOT $2 THEN secret END, error = $4 WHERE id = $1`, [n.id, stop, WAIT_MINUTES[n.tries - 1] ?? 15, message])
      }
    }))
    return list.length
  }

  /** Push to an app goes through Expo, which passes it on to Android and iPhone. Push to a browser goes to its own service. A lost push is not serious: the message is also in the app. */
  private async push() {
    const list = await this.db.many<{ id: number; title: string; body: string; link: string; tries: number; devices: { token: string; p256dh: string | null; auth: string | null }[] }>(`UPDATE notifications n SET push_tries = push_tries + 1, push_next_at = now() + interval '5 minutes' WHERE n.id IN (SELECT id FROM notifications WHERE push_next_at <= now() ORDER BY push_next_at LIMIT 50 FOR UPDATE SKIP LOCKED)
      RETURNING n.id, n.event AS title, n.body, n.link, n.push_tries AS tries, CASE WHEN n.at < now() - interval '1 hour' THEN '[]' ELSE COALESCE((SELECT json_agg(json_build_object('token', p.token, 'p256dh', p.p256dh, 'auth', p.auth)) FROM push_devices p LEFT JOIN employees e ON e.id = p.employee_id WHERE (p.employee_id = n.employee_id AND e.status = 'Active') OR p.customer_id = n.customer_id), '[]') END AS devices`)
    if (!list.length) return 0
    const messages = list.flatMap((n) => n.devices.filter((d) => !d.auth).map((d) => ({ to: d.token, title: n.title, body: n.body, sound: 'default', data: { link: n.link } })))
    await this.browsers(list.flatMap((n) => n.devices.filter((d): d is Browser => !!d.auth).map((to) => ({ to, message: { title: n.title, body: n.body, link: n.link } }))))
    let sent = true
    for (let i = 0; i < messages.length && sent; i += 100) try {
      const part = messages.slice(i, i + 100), r = await fetch(process.env.EXPO_PUSH_URL || 'https://exp.host/--/api/v2/push/send', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/json', ...(process.env.EXPO_ACCESS_TOKEN && { authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` }) }, body: JSON.stringify(part) })
      if (!r.ok) throw new Error(`Push ${r.status}`)
      const { data } = (await r.json()) as { data: { status: string; details?: { error?: string } }[] }, gone = part.filter((_, k) => data[k]?.details?.error === 'DeviceNotRegistered').map((m) => m.to)
      if (gone.length) await this.db.many('DELETE FROM push_devices WHERE token = ANY($1)', [gone])
    } catch (e) { sent = false; this.log.error((e as Error).message) }
    await this.db.many('UPDATE notifications SET push_next_at = CASE WHEN $2 OR push_tries >= $3 THEN NULL ELSE now() + interval \'1 minute\' END WHERE id = ANY($1)', [list.map((n) => n.id), sent, MAX_TRIES])
    return list.length
  }
  /** Not tried again: the other devices of this person may already have shown the message. */
  private async browsers(list: { to: Browser; message: object }[]) {
    if (!list.length) return
    const email = (await this.db.one<{ email: string }>('SELECT support_email AS email FROM company_settings'))?.email, site = process.env.PUBLIC_URL ?? '', contact = site.startsWith('https:') ? site : `mailto:${email || 'support@example.com'}`
    await Promise.all(list.map(async ({ to, message }) => {
      try { if (!(await sendWebPush(to, message, contact))) await this.db.many('DELETE FROM push_devices WHERE token = $1', [to.token]) } catch (e) { this.log.error((e as Error).message) }
    }))
  }
}
