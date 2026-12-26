const TZ = 'Asia/Kolkata'
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const compact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 })
const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
const dayFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ })
const shortFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', timeZone: TZ })
const dtFmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ })
const timeFmt = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ })
const isoFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TZ })

export const inr = (v: number) => money.format(v)
export const inrCompact = (v: number) => compact.format(v)
export const number = (v: number) => num.format(v)
export const kg = (v: number) => `${num.format(Math.round(v * 10) / 10)} kg`
export const date = (iso: string | null | undefined) => (iso ? dayFmt.format(new Date(iso)) : '—')
export const shortDate = (iso: string) => shortFmt.format(new Date(iso))
export const dateTime = (iso: string | null | undefined) => (iso ? dtFmt.format(new Date(iso)) : '—')
export const time = (iso: string | null | undefined) => (iso ? timeFmt.format(new Date(iso)) : '—')
/** Calendar date (YYYY-MM-DD) in Washinton operating time. */
export const isoDay = (iso: string | Date) => isoFmt.format(new Date(iso))
export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`

export function duration(mins: number) {
  const m = Math.abs(Math.round(mins))
  if (m < 60) return `${m}m`
  if (m < 1440) return `${Math.floor(m / 60)}h ${m % 60}m`
  return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`
}
export const minutesSince = (iso: string, now = Date.now()) => (now - new Date(iso).getTime()) / 60_000
export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return 'Never'
  const m = minutesSince(iso, now)
  return m < 1 ? 'Just now' : `${duration(m)} ago`
}
export const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('')
export const maskMobile = (m: string) => `•••• ${m.slice(-4)}`

/** Values for <input type="datetime-local">, always in IST. */
export const toLocalInput = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 330 * 60_000)
  return d.toISOString().slice(0, 16)
}
export const fromLocalInput = (v: string) => new Date(`${v}:00+05:30`).toISOString()
/** "Chrome on Windows" from the browser's own long description. */
export function deviceName(agent: string) {
  const find = (list: [RegExp, string][]) => list.find(([r]) => r.test(agent))?.[1]
  const app = find([[/Edg/, 'Edge'], [/OPR/, 'Opera'], [/Firefox/, 'Firefox'], [/Chrome/, 'Chrome'], [/Safari/, 'Safari']]), system = find([[/Android/, 'Android'], [/iPhone|iPad/, 'iPhone or iPad'], [/Windows/, 'Windows'], [/Mac OS/, 'Mac'], [/Linux/, 'Linux']])
  return app && system ? `${app} on ${system}` : app ?? system ?? (agent.slice(0, 40) || 'Unknown device')
}
