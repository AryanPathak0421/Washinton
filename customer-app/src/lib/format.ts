const TZ = 'Asia/Kolkata', fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { ...o, timeZone: TZ })
const whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }), exact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const dayFmt = fmt({ weekday: 'short', day: 'numeric', month: 'short' }), dateFmt = fmt({ day: 'numeric', month: 'short', year: 'numeric' }), timeFmt = fmt({ hour: 'numeric', minute: '2-digit', hour12: true })
const isoFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TZ })

/** Paise are shown only when there are some. */
export const inr = (v: number) => (Number.isInteger(v) ? whole : exact).format(v)
export const isoDay = (v: string | Date = new Date()) => isoFmt.format(new Date(v))
export const addDays = (n: number) => isoDay(new Date(Date.now() + n * 86_400_000))
export const date = (v: string) => dateFmt.format(new Date(v))
export const time = (v: string) => timeFmt.format(new Date(v)).replace(':00', '')
export function day(v: string) {
  const d = isoDay(v)
  return d === addDays(0) ? 'Today' : d === addDays(1) ? 'Tomorrow' : d === addDays(-1) ? 'Yesterday' : dayFmt.format(new Date(v))
}
/** For a day button: “Mon” over “28”. */
const weekdayFmt = fmt({ weekday: 'short' }), numberFmt = fmt({ day: 'numeric' })
export const dayParts = (v: string) => { const d = day(v); return { top: d === 'Today' ? d : weekdayFmt.format(new Date(v)), number: numberFmt.format(new Date(v)) } }
export const dayTime = (v: string) => `${day(v)}, ${time(v)}`
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const ago = (v: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(v)) / 60_000)); return m < 1 ? 'just now' : m < 60 ? `${plural(m, 'minute')} ago` : dayTime(v) }
/** Pickups are booked for a two-hour window and stored with its start. A time that staff set to the minute is shown as it is. */
export const slotLabel = (at: string, end: string) => `${time(at)} to ${time(end)}`
export const when = (v: string) => (Date.parse(v) % 900_000 ? dayTime(v) : `${day(v)}, ${slotLabel(v, new Date(Date.parse(v) + 7_200_000).toISOString())}`)
export const tel = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`
/** A day inside a sentence: “expected today”, “expected Mon, 4 Jan”. */
export const dayIn = (v: string) => { const d = day(v); return /^(Today|Tomorrow|Yesterday)$/.test(d) ? d.toLowerCase() : d }
