import type { Order } from '@/types'
import { isoDay, shortDate } from './format'
import { inRange, type DateRange } from './range'

/** Orders that count as revenue: quotation approved and not returned or cancelled. */
const NOT_REVENUE = ['Received at Spoke', 'In Transit to Hub', 'Inspection', 'Awaiting Approval', 'Returned Unprocessed', 'Cancelled']
export const isRevenue = (o: Order) => !NOT_REVENUE.includes(o.stage)
export const revenueOf = (list: Order[]) => list.reduce((s, o) => s + (isRevenue(o) ? o.amount : 0), 0)
export const isOpen = (o: Order) => !o.closedAt
export const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0)

export function groupBy<T>(list: T[], key: (x: T) => string) {
  const map = new Map<string, T[]>()
  list.forEach((x) => { const k = key(x); map.set(k, [...(map.get(k) ?? []), x]) })
  return map
}
/** Daily points up to 31 days, weekly beyond that. Empty periods are kept so gaps stay honest. */
export function trend<T>(list: T[], at: (x: T) => string, range: DateRange, measures: Record<string, (group: T[]) => number>) {
  const dated = list.filter((x) => inRange(at(x), range))
  const first = range.from || dated.map((x) => isoDay(at(x))).sort()[0]
  if (!first) return []
  const start = new Date(`${first}T00:00:00Z`).getTime()
  const end = new Date(`${range.to || isoDay(new Date())}T00:00:00Z`).getTime()
  const days = Math.round((end - start) / 86_400_000) + 1
  const step = days > 31 ? 7 : 1
  const buckets: T[][] = Array.from({ length: Math.max(1, Math.ceil(days / step)) }, () => [])
  dated.forEach((x) => buckets[Math.floor((new Date(`${isoDay(at(x))}T00:00:00Z`).getTime() - start) / 86_400_000 / step)]?.push(x))
  return buckets.map((g, i) => ({ label: shortDate(new Date(start + i * step * 86_400_000).toISOString()), ...Object.fromEntries(Object.entries(measures).map(([k, f]) => [k, f(g)])) }))
}
