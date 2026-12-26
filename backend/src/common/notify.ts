/** Writes notifications inside the change that causes them. Staff see theirs in the app; customers get WhatsApp, sent afterwards by the outbox. */
import { encrypt } from '../auth/crypto.js'
import type { Sql } from '../db/db.js'
import type { Me } from './access.js'
import { whatsappConnected } from './whatsapp.js'

export const inr = (v: number) => `₹${v.toLocaleString('en-IN')}`
export const slot = (at: string | Date) => new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const FIELD = /\{\{(\w+)\}\}/g
type Vars = Record<string, string>
async function wording(sql: Sql, event: string, vars: Vars) {
  const r = await sql.one<{ template: string; whatsapp: boolean; push: boolean }>('SELECT template, whatsapp, push FROM notification_rules WHERE event = $1', [event])
  if (!r) throw new Error(`Unknown notification: ${event}`)
  return { ...r, body: r.template.replace(FIELD, (_, k: string) => vars[k] ?? ''), params: [...r.template.matchAll(FIELD)].map((m) => vars[m[1]!] ?? '') }
}

/** Tells everyone with one of these roles, except the person who made the change. A place limits it to that city or location. */
export async function tellStaff(sql: Sql, me: Pick<Me, 'id'>, event: string, to: { roles: ('owner' | 'manager' | 'store' | 'production' | 'care')[]; cityId: string | null; locationId?: string }, vars: Vars, link: string) {
  const { body, push } = await wording(sql, event, vars)
  await sql.many(`INSERT INTO notifications (event, employee_id, city_id, channel, body, link, status, push_next_at) SELECT $1, e.id, $2, 'In-app', $3, $4, 'Delivered', CASE WHEN $8 AND EXISTS (SELECT 1 FROM push_devices p WHERE p.employee_id = e.id) THEN now() END FROM employees e WHERE e.status = 'Active' AND e.id <> $5
    AND EXISTS (SELECT 1 FROM employee_roles r WHERE r.employee_id = e.id AND r.role_id = ANY($6) AND (r.role_id IN ('owner', 'care') OR (e.city_id = $2 AND (r.role_id = 'manager' OR $7::text IS NULL OR e.location_id = $7))))`, [event, to.cityId, body, link, me.id, to.roles, to.locationId ?? null, push])
}

/** Tells one employee about work given to them. */
export async function tellRider(sql: Sql, me: Pick<Me, 'id'>, event: string, riderId: string, cityId: string, vars: Vars, link: string) {
  if (riderId === me.id) return
  const { body, push } = await wording(sql, event, vars)
  await sql.many(`INSERT INTO notifications (event, employee_id, city_id, channel, body, link, status, push_next_at) VALUES ($1, $2, $3, 'In-app', $4, $5, 'Delivered', CASE WHEN $6 AND EXISTS (SELECT 1 FROM push_devices p WHERE p.employee_id = $2) THEN now() END)`, [event, riderId, cityId, body, link, push])
}
/**
 * In the customer app if they are signed in there, and by WhatsApp if they agreed to it.
 * Returns false if it reaches them in neither way.
 */
export async function tellCustomer(sql: Sql, event: string, customerId: string, cityId: string | null, vars: Vars, link: string, otp?: string) {
  const w = await wording(sql, event, { ...vars, ...(otp && { otp: '••••••' }) }), on = whatsappConnected()
  const c = (await sql.one<{ consent: boolean; app: boolean }>('SELECT whatsapp_consent AS consent, EXISTS (SELECT 1 FROM customer_sessions s WHERE s.customer_id = c.id AND s.revoked_at IS NULL AND s.expires_at > now()) AS app FROM customers c WHERE c.id = $1', [customerId]))!
  if (c.app) await sql.many(`INSERT INTO notifications (event, customer_id, city_id, channel, body, link, status, push_next_at) VALUES ($1, $2, $3, 'In-app', $4, $5, 'Delivered', CASE WHEN $6 AND EXISTS (SELECT 1 FROM push_devices p WHERE p.customer_id = $2) THEN now() END)`,
    [event, customerId, cityId, otp ? 'Open the order to see your delivery OTP. Share it only when you have received your order.' : w.body, link, w.push])
  if (!w.whatsapp || (otp && !on) || !c.consent) return c.app
  await sql.many(`INSERT INTO notifications (event, customer_id, city_id, channel, body, link, params, secret, status, next_try_at, error) VALUES ($1, $2, $3, 'WhatsApp', $4, $5, $6, $7, $8, CASE WHEN $9 THEN now() END, $10)`,
    [event, customerId, cityId, w.body, link, otp ? [] : w.params, otp ? encrypt(otp) : null, on ? 'Queued' : 'Not sent', on, on ? '' : 'WhatsApp is not connected.'])
  return on || c.app
}
export async function tellOrderCustomer(sql: Sql, event: string, orderId: string, vars: Vars = {}, otp?: string) {
  const o = (await sql.one<{ code: string; customerId: string; cityId: string }>('SELECT code, customer_id AS "customerId", city_id AS "cityId" FROM orders WHERE id = $1', [orderId]))!
  return tellCustomer(sql, event, o.customerId, o.cityId, { order_id: o.code, ...vars }, `/orders/${orderId}`, otp)
}
