import { CalendarX2 } from 'lucide-react'
import { useState } from 'react'
import { Choice, Loading, Notice } from './ui'
import { useApi } from '@/lib/api'
import { day, slotLabel } from '@/lib/format'
import type { SlotDay } from '@/lib/types'

const noon = (d: string) => `${d}T06:00:00Z`
export const useSlots = (addressId: string | null) => useApi<SlotDay[]>(addressId ? `/customer/pickup-slots?addressId=${addressId}` : null)
export const isOpen = (days: SlotDay[] | undefined, at: string | null) => !!at && !!days?.some((d) => d.slots.some((s) => s.at === at && s.open))
/** Days and times at which the Hub of this address works. */
export function Slots({ addressId, value, onValue }: { addressId: string; value: string | null; onValue: (at: string | null) => void }) {
  const { data, error, reload } = useSlots(addressId), [picked, setPicked] = useState<string | null>(null)
  if (!data) return <Loading error={error} retry={reload} rows={1} />
  const free = data.filter((d) => d.slots.some((s) => s.open)), chosen = free.find((d) => d.date === picked) ?? free.find((d) => d.slots.some((s) => s.at === value)) ?? free[0], closed = data.filter((d) => d.closed)
  if (!chosen) return <Notice tone="amber">We have no pickup time in the next 7 days. Please call us.</Notice>
  return (
    <div className="space-y-3">
      <Choice label="Day" className="scroll-none -mx-5 overflow-x-auto px-5 pb-1" options={data.filter((d) => d.closed || free.includes(d)).map((d) => ({ value: d.date, label: day(noon(d.date)), off: !!d.closed }))} value={chosen.date} onValue={(d) => { if (d !== chosen.date) { setPicked(d); onValue(null) } }} />
      <Choice label="Time" className="flex-wrap" options={chosen.slots.map((s) => ({ value: s.at, label: slotLabel(s.at, s.end), off: !s.open }))} value={value} onValue={onValue} />
      {closed.length > 0 && <p className="flex items-start gap-2 text-sm text-ink-mute"><CalendarX2 className="mt-px size-4 shrink-0" aria-hidden />{closed.map((d) => `${day(noon(d.date))}: ${d.closed === 'Closed' ? 'closed' : `closed, ${d.closed}`}`).join('. ')}</p>}
    </div>
  )
}
