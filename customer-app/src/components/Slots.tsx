import clsx from 'clsx'
import { useState } from 'react'
import { Loading, Notice } from './ui'
import { useApi } from '@/lib/api'
import { day, dayParts, slotLabel } from '@/lib/format'
import type { SlotDay } from '@/lib/types'

const noon = (d: string) => `${d}T06:00:00Z`
export const useSlots = (addressId: string | null) => useApi<SlotDay[]>(addressId ? `/customer/pickup-slots?addressId=${addressId}` : null)
export const isOpen = (days: SlotDay[] | undefined, at: string | null) => !!at && !!days?.some((d) => d.slots.some((s) => s.at === at && s.open))
/** Days and times at which the Hub of this address works. */
export function Slots({ addressId, value, onValue }: { addressId: string; value: string | null; onValue: (at: string | null) => void }) {
  const { data, error, reload } = useSlots(addressId), [picked, setPicked] = useState<string | null>(null)
  if (!data) return <Loading error={error} retry={reload} rows={1} />
  const free = data.filter((d) => d.slots.some((s) => s.open)), holidays = data.filter((d) => d.closed && d.closed !== 'Closed'), chosen = free.find((d) => d.date === picked) ?? free.find((d) => d.slots.some((s) => s.at === value)) ?? free[0]
  if (!chosen) return <Notice tone="amber">We have no pickup time in the next 7 days. Please call us.</Notice>
  const look = (on: boolean) => (on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-strong bg-white')
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Day" className="scroll-none -mx-5 flex gap-2 overflow-x-auto px-5 pb-1">{data.filter((d) => d.closed || free.includes(d)).map((d) => { const p = dayParts(noon(d.date)), on = d.date === chosen.date; return (
        <button key={d.date} type="button" role="radio" aria-checked={on} aria-label={`${day(noon(d.date))}${d.closed ? ', closed' : ''}`} disabled={!!d.closed} onClick={() => { if (!on) { setPicked(d.date); onValue(null) } }} className={clsx('flex min-w-16 shrink-0 flex-col items-center rounded-2xl border px-3 py-2.5 transition-colors', d.closed ? 'border-transparent bg-line/70 text-ink-mute' : look(on))}><span className="text-[13px] font-medium">{p.top}</span><span className="tnum text-xl leading-tight font-bold">{p.number}</span>{d.closed && <span className="text-[11px]">Closed</span>}</button>
      ) })}</div>
      <div role="radiogroup" aria-label={`Time on ${day(noon(chosen.date))}`} className="grid grid-cols-2 gap-2">{chosen.slots.map((s) => <button key={s.at} type="button" role="radio" aria-checked={s.at === value} disabled={!s.open} onClick={() => onValue(s.at)} className={clsx('tnum min-h-12 rounded-xl border px-2 text-sm font-semibold transition-colors disabled:border-transparent disabled:bg-line/70 disabled:text-ink-mute disabled:line-through', look(s.at === value))}>{slotLabel(s.at, s.end)}</button>)}</div>
      {holidays.length > 0 && <p className="text-sm text-ink-mute">{holidays.map((d) => `${day(noon(d.date))}: closed, ${d.closed}`).join('. ')}</p>}
    </div>
  )
}
