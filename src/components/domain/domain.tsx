import clsx from 'clsx'
import { Check, Network } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { StatusBadge, TagId } from '@/components/ui/status'
import { Button } from '@/components/ui/primitives'
import { useCollection, useLookup } from '@/hooks/useData'
import type { SlaState, WorkItem } from '@/hooks/useWorkItems'
import type { City, Order, TimelineEvent } from '@/types'
import { ago, dateTime, duration } from '@/utils/format'

export const OrderLink = ({ id }: { id: string | null | undefined }) => {
  const o = useLookup('orders')(id)
  return o ? <Link to={`/orders/${o.id}`} onClick={(e) => e.stopPropagation()} className="rounded hover:brightness-95"><TagId>{o.code}</TagId></Link> : <TagId>{null}</TagId>
}
export function CustomerName({ id, link = true }: { id: string; link?: boolean }) {
  const c = useLookup('customers')(id)
  if (!c) return <>—</>
  const name = <span className="inline-flex items-center gap-1.5"><span>{c.name}</span>{c.type === 'B2B' && <span className="rounded bg-violet-50 px-1 text-[11px] font-medium text-violet-800">B2B</span>}</span>
  return link ? <Link to={`/customers/${c.id}`} onClick={(e) => e.stopPropagation()} className="hover:text-brand-700 hover:underline">{name}</Link> : name
}
export const TwoLine = ({ top, bottom }: { top: ReactNode; bottom: ReactNode }) => <div className="min-w-0"><div className="font-medium">{top}</div><div className="text-xs text-ink-mute">{bottom}</div></div>

/** The short status customers see. Inspection, QC and handover detail stays internal. */
export function customerStatus(o: Order) {
  if (['Received at Spoke', 'In Transit to Hub', 'Inspection'].includes(o.stage)) return 'Picked up'
  if (o.stage === 'Awaiting Approval') return 'Quotation to review'
  if (['In Production', 'Quality Control', 'Packing'].includes(o.stage)) return 'Processing'
  if (o.stage === 'Out for Delivery') return 'Picked Up for Delivery'
  return o.stage === 'Returned Unprocessed' ? 'Returned' : o.stage
}

const slaTone: Record<SlaState, 'green' | 'amber' | 'red' | 'neutral'> = { 'On track': 'green', 'Approaching limit': 'amber', Overdue: 'red', 'No limit set': 'neutral' }
export function SlaBadge({ item, now }: { item: WorkItem; now: number }) {
  const mins = item.dueAt ? (new Date(item.dueAt).getTime() - now) / 60_000 : 0
  return <StatusBadge status={item.state} tone={slaTone[item.state]} label={item.state === 'Overdue' ? `Overdue ${duration(mins)}` : item.state === 'No limit set' ? item.state : `${duration(mins)} left`} />
}

export function Timeline({ events }: { events: TimelineEvent[] }) {
  return (
    <ol>
      {[...events].reverse().map((e, i) => (
        <li key={`${e.at}-${e.title}`} className="relative flex gap-3 pb-5 last:pb-0">
          {i < events.length - 1 && <span className="absolute top-4 bottom-0 left-[5px] w-px bg-line-strong" aria-hidden />}
          <span className={clsx('mt-1.5 size-[11px] shrink-0 rounded-full border-2', i === 0 ? 'border-brand-600 bg-brand-600' : 'border-line-strong bg-white')} aria-hidden />
          <div className="min-w-0"><p className="font-medium">{e.title}{e.internal && <span className="ml-2 text-xs font-normal text-ink-mute">Internal</span>}</p><p className="text-[13px] text-ink-mute">{dateTime(e.at)} · {e.by}</p>{e.note && <p className="mt-0.5 text-[13px] text-ink-soft">{e.note}</p>}</div>
        </li>
      ))}
    </ol>
  )
}
export function Stepper({ steps, current, done }: { steps: string[]; current: string; done?: boolean }) {
  const at = steps.indexOf(current)
  return (
    <ol className="scroll-slim flex overflow-x-auto pb-1">
      {steps.map((s, i) => {
        const past = done || i < at
        const here = !done && i === at
        return (
          <li key={s} aria-current={here ? 'step' : undefined} className="relative flex min-w-24 flex-1 flex-col items-center gap-1.5 px-1 text-center">
            {i > 0 && <span className={clsx('absolute top-3 right-1/2 h-0.5 w-full', past || here ? 'bg-brand-600' : 'bg-line')} aria-hidden />}
            <span className={clsx('relative z-10 flex size-6 items-center justify-center rounded-full border-2 text-[11px] font-semibold', past ? 'border-brand-600 bg-brand-600 text-white' : here ? 'border-brand-600 bg-white text-brand-700' : 'border-line-strong bg-white text-ink-mute')}>{past ? <Check className="size-3.5" aria-label="Done" /> : i + 1}</span>
            <span className={clsx('text-xs', here ? 'font-semibold text-brand-800' : 'text-ink-mute')}>{s}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** Hub in the middle, Spokes around it: the shape of every Washinton city. */
export function HubSpokeMap({ city, activeId, onSelect }: { city: City; activeId?: string; onSelect?: (id: string) => void }) {
  const list = useCollection('locations').filter((l) => l.cityId === city.id)
  const hub = list.find((l) => l.type === 'Hub')
  const spokes = list.filter((l) => l.type === 'Spoke')
  const at = (i: number) => { const a = -Math.PI / 2 + ((i + 0.5) / Math.max(spokes.length, 1)) * Math.PI * 2; return { x: 50 + Math.cos(a) * 36, y: 50 + Math.sin(a) * 33 } }
  if (!hub) return null
  const node = (id: string, name: string, kind: string, x: number, y: number, active: boolean, status: string) => (
    <button key={id} type="button" disabled={!onSelect} onClick={() => onSelect?.(id)} style={{ left: `${x}%`, top: `${y}%` }} className={clsx('absolute max-w-28 -translate-x-1/2 -translate-y-1/2 rounded-lg border-2 px-2.5 py-1.5 text-center text-xs leading-tight font-medium shadow-card disabled:cursor-default', kind === 'Hub' ? 'border-brand-800 bg-brand-800 text-white' : clsx('bg-white', status === 'Active' ? 'border-brand-400' : 'border-dashed border-line-strong text-ink-mute'), active && 'ring-3 ring-brand-200')}>
      {name}<span className={clsx('block text-[11px] font-normal', kind === 'Hub' ? 'text-brand-200' : 'text-ink-mute')}>{kind === 'Hub' ? 'Processing' : status === 'Active' ? 'Collection' : status}</span>
    </button>
  )
  return (
    <div className="relative h-64 w-full overflow-hidden rounded-lg border bg-canvas">
      <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{spokes.map((s, i) => <line key={s.id} x1="50" y1="50" x2={at(i).x} y2={at(i).y} stroke={s.status === 'Active' ? 'var(--color-brand-400)' : 'var(--color-line-strong)'} strokeWidth="1.5" strokeDasharray={s.status === 'Active' ? undefined : '4 4'} vectorEffect="non-scaling-stroke" />)}</svg>
      {node(hub.id, hub.name, 'Hub', 50, 50, activeId === hub.id, hub.status)}
      {spokes.map((s, i) => node(s.id, s.name, 'Spoke', at(i).x, at(i).y, activeId === s.id, s.status))}
      {!spokes.length && <p className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-1.5 text-xs text-ink-mute"><Network className="size-3.5" aria-hidden />No Spokes yet. The Hub receives customers directly.</p>}
    </div>
  )
}
export function UpdatedAt({ now, refresh }: { now: number; refresh: () => void }) {
  return <Button variant="ghost" size="sm" onClick={refresh} title="Refreshes every minute">Updated {ago(new Date(now).toISOString(), Date.now()).toLowerCase()}</Button>
}
