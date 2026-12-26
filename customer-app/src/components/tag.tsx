/** Orders and pickups look like the paper tag a laundry pins to your clothes. */
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { day, dayIn, dayTime, inr, plural, when } from '@/lib/format'
import type { Order, Pickup } from '@/lib/types'
import { orderState, orderSteps, pickupState, serviceIcon } from '@/lib/words'
import { Badge, Steps } from './ui'

function Tag({ to, code, services, badge, stub, children }: { to: string; code: string; services: string[]; badge: ReactNode; stub: ReactNode; children?: ReactNode }) {
  const Icon = serviceIcon(services[0] ?? '')
  return (
    <Link to={to} className="block rounded-2xl bg-white ring-1 ring-line active:ring-brand-300">
      <div className="p-4 pb-3.5">
        <div className="flex items-start gap-3"><span className="tag-hole mt-1 shrink-0" aria-hidden /><div className="min-w-0 flex-1"><p className="tnum text-sm font-semibold tracking-wide text-ink-mute">{code}</p><p className="mt-0.5 flex items-center gap-1.5 text-[17px] leading-snug font-bold"><Icon className="size-4.5 shrink-0 text-brand-600" aria-hidden />{services.join(', ')}</p></div><ChevronRight className="mt-1 size-5 shrink-0 text-ink-mute" aria-hidden /></div>
        <div className="mt-2.5 pl-6.5">{badge}</div>{children}
      </div>
      <div className="tag-tear flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-ink-soft">{stub}</div>
    </Link>
  )
}
export function OrderTag({ o, steps }: { o: Order; steps?: boolean }) {
  const s = orderState(o), p = orderSteps(o)
  return <Tag to={`/orders/${o.id}`} code={o.code} services={o.services} badge={<Badge tone={s.tone}>{s.text}</Badge>} stub={<><span>{o.closedAt ? day(o.closedAt) : o.dueAt ? `Expected ${dayIn(o.dueAt)}` : `Given ${dayIn(o.createdAt)}`}</span><span className="tnum">{plural(o.garmentCount, 'item')}{o.amount > 0 && <> · <b className="text-ink">{inr(o.amount)}</b></>}</span></>}>{steps && !p.stopped && <div className="mt-4"><Steps names={p.names} at={p.at} /></div>}</Tag>
}
export function PickupTag({ p }: { p: Pickup }) {
  const s = pickupState(p)
  return <Tag to={`/pickups/${p.id}`} code={p.code} services={p.services} badge={<Badge tone={s.tone}>{s.text}</Badge>} stub={<><span>{p.status === 'Cancelled' ? `Booked ${dayTime(p.createdAt)}` : when(p.scheduledAt)}</span><span>{p.address.label}</span></>} />
}
