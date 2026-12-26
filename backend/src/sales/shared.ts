import { z } from 'zod'
import { inCity, type Me } from '../common/access.js'
import { rule } from '../common/http.js'
import type { Sql } from '../db/db.js'

export const SERVICES = ['Wash & Fold', 'Wash & Iron', 'Dry Clean', 'Steam Iron', 'Shoe Care', 'Home Linen'] as const
export const GARMENT_TYPES = ['Shirt', 'Trousers', 'Saree', 'Kurta', 'Blazer', 'Mundu', 'Bedsheet', 'Curtain', 'T-shirt', 'Dress', 'Jacket', 'Towel'] as const
export const CARE_RESTRICTIONS = ['Cold wash only', 'Do not tumble dry', 'Dry clean only', 'Do not iron'] as const

export const services = z.array(z.enum(SERVICES)).min(1, 'Choose at least one service.').transform((v) => [...new Set(v)])
export const when = z.iso.datetime({ offset: true, error: 'Enter a date and time.' })
export const money = z.number().min(0).max(9_999_999).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use at most two decimals.')
export const weight = z.number().min(0.01, 'Enter the weight.').max(2000)
export const requestId = z.uuid().optional()
export const reason = z.object({ reason: z.string().trim().min(1, 'Give a reason.').max(500) })

export const pickupEvent = (sql: Sql, me: Pick<Me, 'name'>, id: string, title: string, note = '') => sql.many('INSERT INTO timeline_events (pickup_id, title, by, note) VALUES ($1, $2, $3, $4)', [id, title, me.name, note])
export const orderEvent = (sql: Sql, me: Pick<Me, 'name'>, id: string, title: string, note = '', internal = false) => sql.many('INSERT INTO timeline_events (order_id, title, by, note, internal) VALUES ($1, $2, $3, $4, $5)', [id, title, me.name, note, internal])
export const TIMELINE = (column: 'pickup_id' | 'order_id', id: string) => `COALESCE((SELECT json_agg(json_build_object('at', t.at, 'title', t.title, 'by', t.by, 'note', t.note, 'internal', t.internal) ORDER BY t.id) FROM timeline_events t WHERE t.${column} = ${id}), '[]')`

export async function activeRider(sql: Sql, id: string, cityId: string) {
  const r = await sql.one<{ name: string }>(`SELECT e.name FROM employees e JOIN riders r ON r.employee_id = e.id WHERE e.id = $1 AND e.status = 'Active' AND e.city_id = $2`, [id, cityId])
  rule(r, 'Choose an active rider from this city.')
  return r
}
export const future = (at: string) => rule(Date.parse(at) > Date.now() - 5 * 60_000, 'Choose a time in the future.')

/** Runs `create` once per request id. A repeat waits for the first one and returns its record. */
export async function once(sql: Sql, me: Me, id: string | undefined, create: () => Promise<string>) {
  if (!id) return create()
  const mine = await sql.one('INSERT INTO request_keys (employee_id, customer_id, request_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING request_id', [me.id || null, me.customerId ?? null, id])
  if (!mine) return (await sql.one<{ recordId: string }>('SELECT record_id AS "recordId" FROM request_keys WHERE COALESCE(employee_id, customer_id) = $1 AND request_id = $2', [me.id || me.customerId, id]))!.recordId
  const record = await create()
  await sql.many('UPDATE request_keys SET record_id = $3 WHERE COALESCE(employee_id, customer_id) = $1 AND request_id = $2', [me.id || me.customerId, id, record])
  return record
}

export interface Served { addressId: string; cityId: string; city: string; cityCode: string; locality: string; pin: string; hubId: string }
/** Pickup and home delivery need an active city that covers the PIN code. Walk-ins never need this. */
export async function coverage(sql: Sql, cityId: string, pin: string) {
  const c = await sql.one<{ name: string; status: string; covered: boolean }>('SELECT name, status, $2 = ANY(pins) AS covered FROM cities WHERE id = $1', [cityId, pin])
  if (!c) return { ok: false, message: 'This address is outside every Washinton city.' }
  if (c.status !== 'Active') return { ok: false, message: `${c.name} is not open for service yet. The address can stay saved.` }
  if (!c.covered) return { ok: false, message: `PIN ${pin} is outside ${c.name}’s service coverage.` }
  return { ok: true, message: `Covered by ${c.name} Hub.` }
}
/** The customer's saved address, checked for coverage. Locked so that it cannot be moved or removed meanwhile. */
export async function servedAddress(sql: Sql, customerId: string, addressId: string | null | undefined): Promise<Served> {
  const a = await sql.one<Served>(`SELECT a.id AS "addressId", a.city_id AS "cityId", c.name AS city, c.code AS "cityCode", a.locality, a.pin, h.id AS "hubId" FROM addresses a JOIN cities c ON c.id = a.city_id JOIN locations h ON h.city_id = c.id AND h.type = 'Hub'
    WHERE a.id = $1 AND a.customer_id = $2 AND a.removed_at IS NULL FOR SHARE OF a`, [addressId, customerId])
  rule(a, 'Choose one of the customer’s saved addresses.')
  const c = await coverage(sql, a.cityId, a.pin)
  rule(c.ok, c.message)
  return a
}

const SLOT = 120, NOTICE = 30, WEEK = 7
/** The two-hour pickup times of the next seven days, inside the working hours of the place. Without any hours: 9 am to 7 pm. */
export async function pickupSlots(sql: Sql, locationId: string) {
  const days = await sql.many<{ date: string; holiday: string | null; closed: boolean | null; open: string | null; close: string | null }>(`SELECT to_char(d, 'YYYY-MM-DD') AS date, x.name AS holiday, h.closed, to_char(h.open, 'HH24:MI') AS open, to_char(h.close, 'HH24:MI') AS close FROM locations l CROSS JOIN generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date, (now() AT TIME ZONE 'Asia/Kolkata')::date + ${WEEK - 1}, interval '1 day') d
    LEFT JOIN LATERAL (SELECT name FROM holidays WHERE date = d::date AND (location_id = l.id OR city_id = l.city_id OR num_nonnulls(city_id, location_id) = 0) LIMIT 1) x ON true
    LEFT JOIN LATERAL (SELECT closed, open, close FROM working_hours WHERE weekday = extract(isodow FROM d) AND (location_id = l.id OR city_id = l.city_id OR num_nonnulls(city_id, location_id) = 0) ORDER BY location_id IS NULL, city_id IS NULL LIMIT 1) h ON true WHERE l.id = $1 ORDER BY d`, [locationId])
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), soon = Date.now() + NOTICE * 60_000
  return days.map((d) => {
    const midnight = Date.parse(`${d.date}T00:00:00+05:30`), at = (m: number) => new Date(midnight + m * 60_000).toISOString(), slots: { at: string; end: string; open: boolean }[] = []
    if (!d.holiday && !d.closed) {
      const from = d.open ? mins(d.open) : 9 * 60, to = d.close ? (d.close === '23:59' ? 24 * 60 : mins(d.close)) : 19 * 60
      for (let m = from; m < to && (m === from || m + SLOT <= to); m += SLOT) slots.push({ at: at(m), end: at(Math.min(to, m + SLOT)), open: midnight + m * 60_000 > soon })
    }
    return { date: d.date, closed: d.holiday ?? (d.closed ? 'Closed' : null), slots }
  })
}

/** Says why a place is closed at a time, or null if it is open. Own hours win over the city's, then the company's. */
export async function closedReason(sql: Sql, me: Me, locationId: string, at: string) {
  const l = await sql.one<{ name: string; cityId: string }>('SELECT name, city_id AS "cityId" FROM locations WHERE id = $1', [locationId])
  rule(l, 'Choose a Hub or Spoke.')
  inCity(me, l.cityId)
  const holiday = await sql.one<{ name: string; kind: string }>(`SELECT name, kind FROM holidays WHERE date = ($3::timestamptz AT TIME ZONE 'Asia/Kolkata')::date AND (location_id = $1 OR city_id = $2 OR num_nonnulls(city_id, location_id) = 0) LIMIT 1`, [locationId, l.cityId, at])
  if (holiday) return `${l.name} is closed that day: ${holiday.name}.`
  const h = await sql.one<{ closed: boolean; open: string; close: string; inside: boolean }>(`SELECT closed, to_char(open, 'HH24:MI') AS open, to_char(close, 'HH24:MI') AS close, ($3::timestamptz AT TIME ZONE 'Asia/Kolkata')::time BETWEEN open AND close AS inside FROM working_hours
    WHERE weekday = extract(isodow FROM $3::timestamptz AT TIME ZONE 'Asia/Kolkata') AND (location_id = $1 OR city_id = $2 OR num_nonnulls(city_id, location_id) = 0) ORDER BY location_id IS NULL, city_id IS NULL LIMIT 1`, [locationId, l.cityId, at])
  if (h?.closed) return `${l.name} is closed on that day of the week.`
  return h && !h.inside ? `${l.name} works from ${h.open} to ${h.close} that day.` : null
}
