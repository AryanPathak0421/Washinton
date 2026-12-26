/** Orders and pickups look like the paper tag a laundry pins to your clothes. */
import clsx from 'clsx'
import { ArrowRight, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { day, dayIn, inr, plural, time, when } from '@/lib/format'
import type { Order, Pickup } from '@/lib/types'
import { orderState, orderSteps, PICKUP_STEPS, pickupState, pickupStep, serviceIcon, serviceTint, type Tone } from '@/lib/words'
import { Bars } from './ui'

/** What the customer has to do shows as a coloured stub. */
export const orderAction = (o: Order) => (o.needsApproval ? 'See the price and approve' : o.status === 'Out for Delivery' ? 'See your delivery OTP' : null)
export const ServiceMark = ({ of, className }: { of: string; className?: string }) => { const Icon = serviceIcon(of); return <span className={clsx('grid size-12 shrink-0 place-items-center rounded-2xl', serviceTint(of), className)}><Icon className="size-6" strokeWidth={1.9} aria-hidden /></span> }
const words: Record<Tone, string> = { blue: 'text-ink', green: 'text-emerald-700', amber: 'text-amber-800', red: 'text-red-700', grey: 'text-ink-soft' }

function Tag({ to, code, services, state, tone, steps, action, stub }: { to: string; code: string; services: string[]; state: string; tone: Tone; steps?: [number, number]; action?: string | null; stub: ReactNode }) {
  return (
    <Link to={to} className="block overflow-hidden rounded-2xl bg-white shadow-card transition active:scale-[0.99]">
      <div className="p-4">
        <div className="flex items-center gap-3"><ServiceMark of={services[0] ?? ''} /><div className="min-w-0 flex-1"><p className={clsx('text-[17px] leading-snug font-bold', words[tone])}>{state}</p><p className="truncate text-sm text-ink-soft">{services.join(', ')}</p><p className="tnum text-[13px] text-ink-mute">{code}</p></div>{!action && <ChevronRight className="size-5 shrink-0 text-ink-mute" aria-hidden />}</div>
        {steps && <div className="mt-3.5"><Bars of={steps[0]} at={steps[1]} /></div>}
      </div>
      <div className="tag-tear flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-ink-soft">{stub}</div>
      {action && <p className="flex min-h-12 items-center justify-between gap-3 bg-amber-100 px-4 font-semibold text-amber-950">{action}<ArrowRight className="size-5 shrink-0" aria-hidden /></p>}
    </Link>
  )
}
export function OrderTag({ o, steps }: { o: Order; steps?: boolean }) {
  const s = orderState(o), p = orderSteps(o)
  return <Tag to={`/orders/${o.id}`} code={o.code} services={o.services} state={s.text} tone={s.tone} steps={steps && !p.stopped ? [p.names.length, p.at] : undefined} action={orderAction(o)} stub={<><span>{o.closedAt ? day(o.closedAt) : o.dueAt ? `Expected ${dayIn(o.dueAt)}` : `Given ${dayIn(o.createdAt)}`}</span><span className="tnum">{plural(o.garmentCount, 'item')}{o.amount > 0 && <> · <b className="text-ink">{inr(o.amount)}</b></>}</span></>} />
}
export function PickupTag({ p }: { p: Pickup }) {
  const s = pickupState(p), live = p.status !== 'Cancelled' && p.status !== 'Failed attempt'
  return <Tag to={`/pickups/${p.id}`} code={p.code} services={p.services} state={s.text} tone={s.tone} steps={live ? [PICKUP_STEPS.length, pickupStep(p)] : undefined} stub={<><span>{p.status === 'Cancelled' ? `Booked ${dayIn(p.createdAt)}, ${time(p.createdAt)}` : when(p.scheduledAt)}</span><span>{p.address.label}</span></>} />
}
