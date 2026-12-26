import { CalendarClock, ChevronDown, PackageOpen, Phone, Truck, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Badge, Button, Card, Choice, Empty, Fact, Input, Loading, Notice, Page, ReasonSheet, Row, Rows, Search, Select, Sheet, Tabs, Tick, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, useMe, usePlaces, useRiders, useSettled } from '@/lib/data'
import { ago, dayTime, inr, plural, tel } from '@/lib/format'
import { fromLocal, STAGE_TEXT, STAGE_TONE, toLocal } from '@/lib/rules'
import type { Customer, Delivery, Fulfilment, Garment, List, Order, OrderFull } from '@/lib/types'

/** An approved order keeps its stage until the labels are made. */
const isApproved = (o: Order) => o.stage === 'Awaiting Approval' && o.approved
export const StageBadge = ({ o }: { o: Order }) => (isApproved(o) ? <Badge tone="green">Approved</Badge> : <Badge tone={STAGE_TONE[o.stage]}>{STAGE_TEXT[o.stage]}</Badge>)
/** One order in a list. `note` replaces the usual second line. */
export function OrderRow({ o, to, note }: { o: Order; to?: string; note?: string }) {
  return (
    <li><Link to={to ?? `/orders/${o.id}`} className="block px-4 py-3.5 active:bg-canvas">
      <span className="flex items-start justify-between gap-3"><span className="min-w-0 truncate font-semibold">{o.customer.name}</span><StageBadge o={o} /></span>
      <span className="tnum mt-0.5 flex flex-wrap justify-between gap-x-3 text-sm text-ink-mute"><span>{o.code}</span><span>{note ?? `${plural(o.garmentCount, 'garment')}${o.dueAt && !o.closedAt ? `, due ${dayTime(o.dueAt)}` : ''}`}</span></span>
    </Link></li>
  )
}
const FILTERS = [{ value: 'open', label: 'Open' }, { value: 'Ready', label: 'Ready' }, { value: 'Inspection', label: 'Inspection' }, { value: 'Awaiting Approval', label: 'Waiting for approval' }, { value: 'closed', label: 'Finished' }] as const
export function Orders() {
  const [text, setText] = useState(''), q = useSettled(text), [show, setShow] = useState<(typeof FILTERS)[number]['value']>('open'), [limit, setLimit] = useState(40)
  // A search looks through every order, finished ones too.
  const by = q ? '' : show === 'open' ? '&open=true' : show === 'closed' ? '&open=false' : `&stage=${encodeURIComponent(show)}`
  const { data, error, reload } = useApi<List<Order>>(`/orders?limit=${limit}&q=${encodeURIComponent(q)}${by}`, 60)
  return (
    <Page title="Orders">
      <Search label="Order, customer or mobile" autoFocus={!!(useLocation().state as { find?: boolean } | null)?.find} value={text} onValue={setText} />
      {!q && <Tabs label="Show" options={[...FILTERS]} value={show} onValue={(v) => { setShow(v); setLimit(40) }} />}
      {!data ? <Loading error={error} retry={reload} /> : data.rows.length ? <><Rows>{data.rows.map((o) => <OrderRow key={o.id} o={o} />)}</Rows>{data.total > limit && limit < 200 && <Button look="plain" className="w-full" onClick={() => setLimit(200)}>Show more</Button>}</> : <Empty icon={PackageOpen} title="No orders here">{q ? 'Check the spelling, or search by mobile number.' : undefined}</Empty>}
    </Page>
  )
}

const OVER: Order['stage'][] = ['Delivered', 'Returned Unprocessed', 'Cancelled']
const HOW: Record<Fulfilment, string> = { 'Home Delivery': 'Home delivery', 'Hub Collection': 'Customer collects', 'Spoke Collection': 'Customer collects' }
export function OrderScreen() {
  const { id } = useParams(), { data: o, error, reload } = useApi<OrderFull>(`/orders/${id}`, 60), can = useCan(), { name } = usePlaces(), { attempt, say } = useFeedback(), [sheet, setSheet] = useState<'back' | 'cancel' | null>(null), [all, setAll] = useState(false)
  const { data: garments } = useApi<Garment[]>(o && can('Garments') ? `/orders/${id}/garments` : null)
  if (!o) return <Page title="Order" back="/orders"><Loading error={error} retry={reload} /></Page>
  const events = o.timeline.toReversed(), started = ['In Production', 'Quality Control', 'Packing', 'Ready', 'Out for Delivery'].includes(o.stage), edit = can('Orders', 'edit') && !o.closedAt
  return (
    <Page title={o.code} back="/orders" action={<StageBadge o={o} />} hero={OVER.includes(o.stage) ? undefined : <NextStep o={o} />}>
      <Card>
        <div className="mb-3 flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate text-lg font-bold">{can('Customers') ? <Link to={`/customers/${o.customerId}`} className="underline decoration-line-strong underline-offset-4">{o.customer.name}</Link> : o.customer.name}</p>{can('Customers') && <p className="tnum text-ink-soft">{o.customer.mobile}</p>}</div>{can('Customers') && <a href={tel(o.customer.mobile)} aria-label={`Call ${o.customer.name}`} className="grid size-12 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600"><Phone className="size-5" aria-hidden /></a>}</div>
        <dl className="space-y-2">
          <Fact label="Garments">{o.garmentCount} in {plural(o.bagCount, 'bag')}, {o.weightKg} kg</Fact>
          <Fact label="Services">{o.services.join(', ')}</Fact>
          <Fact label="Goes back by">{HOW[o.fulfilment]}{o.fulfilment === 'Home Delivery' ? `, ${o.locality}` : ` at ${name(o.destinationId)}`}</Fact>
          <Fact label="Now at">{name(o.locationId)}</Fact>
          {o.dueAt && <Fact label="Due">{dayTime(o.dueAt)}</Fact>}
          {o.amount > 0 && can('Billing') && <Fact label="Price">{inr(o.amount)}{o.paid > 0 && `, ${inr(o.paid)} paid`}</Fact>}
        </dl>
      </Card>
      {o.cancelRequest && !o.closedAt && <Notice tone="amber">Cancellation was asked for: {o.cancelRequest}</Notice>}
      <Rows>
        {can('Garments') && garments?.some((g) => g.code) && <Row title="QR labels" note="Show or print them again" to={`/orders/${o.id}/labels`} />}
        {can('Quotations') && !['Received at Spoke', 'In Transit to Hub'].includes(o.stage) && <Row title="Quotation" to={`/orders/${o.id}/quotation`} />}
        {can('Billing') && o.invoice && <Row title={o.invoice.code ? `Bill ${o.invoice.code}` : 'Bill, not issued yet'} to={`/bills/${o.invoice.id}`} />}
        {can('Refunds', 'create') && o.stage !== 'Received at Spoke' && o.stage !== 'In Transit to Hub' && <Row title="Ask for a refund" to={`/refunds/new?order=${o.id}`} />}
        {edit && o.stage !== 'Out for Delivery' && <Row title="Change how it goes back" onClick={() => setSheet('back')} />}
        {edit && !started && <Row title="Cancel this order" onClick={() => setSheet('cancel')} />}
      </Rows>
      {garments && !['Received at Spoke', 'In Transit to Hub'].includes(o.stage) && <Garments o={o} list={garments} />}
      <Card title="What happened"><ol className="space-y-3">{(all ? events : events.slice(0, 4)).map((e, i) => <li key={i}><p className="font-medium">{e.title}</p>{e.note && <p className="break-words text-sm text-ink-soft">{e.note}</p>}<p className="text-sm text-ink-mute">{ago(e.at)}, {e.by}</p></li>)}</ol>{!all && events.length > 4 && <Button look="quiet" icon={ChevronDown} className="mt-2 -mb-2 w-full" onClick={() => setAll(true)}>Show all {events.length}</Button>}</Card>
      {sheet === 'back' && <GoesBack o={o} onClose={() => setSheet(null)} />}
      {sheet === 'cancel' && <ReasonSheet title="Cancel this order?" label="Why" yes="Cancel order" help={`${o.code} is closed and the garments go back unwashed. This cannot be taken back.`} onClose={() => setSheet(null)} run={(reason) => attempt(async () => { const r = await save<{ cancelled: boolean }>('POST', `/orders/${o.id}/cancel`, { reason }); say(r.cancelled ? 'Order cancelled.' : 'Production has started, so it was not cancelled. The request is noted.', !r.cancelled) })} />}
    </Page>
  )
}
function Garments({ o, list }: { o: Order; list: Garment[] }) {
  const [all, setAll] = useState(false), state = (g: Garment) => (g.stage === 'Awaiting Approval' && isApproved(o) ? 'Approved' : g.stage === 'Ready' && o.stage === 'Delivered' ? 'Handed over' : undefined)
  return <section><h2 className="mb-2 font-bold">Garments</h2><Rows>{(all ? list : list.slice(0, 6)).map((g) => <GarmentRow key={g.id} g={g} state={state(g)} />)}</Rows>{!all && list.length > 6 && <Button look="quiet" className="mt-1 w-full" onClick={() => setAll(true)}>Show all {list.length}</Button>}</section>
}
export function GarmentRow({ g, note, state }: { g: Garment; note?: string; state?: string }) {
  return <li><Link to={`/garments/${g.id}`} className="flex items-center justify-between gap-3 px-4 py-3 active:bg-canvas"><span className="min-w-0"><span className="block truncate font-semibold">{g.inspected ? `${g.type}, ${g.colour.toLowerCase()}` : `Garment ${g.number}`}</span><span className="tnum block text-sm text-ink-mute">{note ?? [g.code, g.service].filter(Boolean).join(', ')}</span></span><Badge tone={g.stage === 'Held' || g.qcStatus === 'Failed' ? 'red' : state || g.stage === 'Ready' ? 'green' : 'grey'}>{g.qcStatus === 'Failed' && g.standardStage === 'QC' ? 'QC failed' : state ?? g.stage}</Badge></Link></li>
}

/** The one thing to do now, for the person who can do it. For everyone else: whom the order waits for. */
function NextStep({ o }: { o: OrderFull }) {
  const can = useCan(), { data: me } = useMe(), { name, place } = usePlaces(), [plan, setPlan] = useState(false)
  const { data: garments } = useApi<Garment[]>(can('Garments') && o.stage === 'Inspection' ? `/orders/${o.id}/garments` : null)
  const { data: found } = useApi<List<Delivery>>(can('Delivery') && o.fulfilment === 'Home Delivery' && o.stage === 'Ready' ? `/deliveries?q=${encodeURIComponent(o.code)}` : null), delivery = found?.rows.find((d) => d.orderId === o.id)
  const atHub = !me?.locationId || me.locationId === o.hubId, here = !me?.locationId || me.locationId === o.locationId
  const say = (text: string, action?: { label: string; to?: string; onClick?: () => void; icon?: LucideIcon }) => (
    <div><p className="text-sm text-brand-200">Next step</p><p className="text-xl leading-snug font-bold">{text}</p>{action && <Button {...action} className="mt-3 w-full !bg-mint-400 !text-brand-950">{action.label}</Button>}</div>
  )
  switch (o.stage) {
    case 'Received at Spoke': return say(`Send it to ${name(o.hubId)}`, here && can('Transfers', 'create') ? { label: 'Plan the transfer', to: `/transfers/new?order=${o.id}`, icon: Truck } : undefined)
    case 'In Transit to Hub': return say(`${name(o.hubId)} counts and receives the bags`, atHub && can('Transfers', 'edit') ? { label: 'Open transfers', to: '/transfers' } : undefined)
    case 'Inspection': {
      const left = garments?.filter((g) => !g.inspected && g.stage !== 'Held').length
      if (left === undefined) return say('Hub inspection')
      if (left) return say(`${plural(left, 'garment')} to inspect`, atHub && can('Garments', 'edit') ? { label: 'Inspect garments', to: `/inspect/${o.id}` } : undefined)
      return say(can('Quotations', 'create') ? 'Every garment is inspected. Make the quotation' : 'Every garment is inspected. The store makes the quotation', can('Quotations', 'create') ? { label: 'Make quotation', to: `/orders/${o.id}/quotation` } : undefined)
    }
    case 'Awaiting Approval': {
      if (o.approved) return say('Approved. Print the QR labels', atHub && can('Garments', 'create') ? { label: 'Make QR labels', to: `/orders/${o.id}/labels` } : undefined)
      return say('The customer has to approve the quotation', can('Quotations') ? { label: 'Open quotation', to: `/orders/${o.id}/quotation` } : undefined)
    }
    case 'In Production': return say('Garments are on the floor', can('Production') && atHub ? { label: 'Open the floor', to: '/floor' } : undefined)
    case 'Quality Control': return say('Quality check', can('Quality control', 'edit') && atHub ? { label: 'Open quality check', to: '/quality' } : undefined)
    case 'Packing': return say('Scan every garment and pack', can('Production', 'edit') && atHub ? { label: 'Pack this order', to: `/packing/${o.id}` } : undefined)
    case 'Ready': {
      const travels = o.fulfilment !== 'Home Delivery' && o.locationId !== o.destinationId
      if (!travels && !o.release.ok && can('Billing', 'edit') && o.invoice) return say(`Take ${inr(o.release.due)} before it leaves`, { label: 'Open the bill', to: `/bills/${o.invoice.id}` })
      if (o.fulfilment !== 'Home Delivery') {
        if (travels) return say(`Send it to ${name(o.destinationId)}`, here && can('Transfers', 'create') ? { label: 'Plan the transfer', to: `/transfers/new?order=${o.id}`, icon: Truck } : undefined)
        return say('The customer can collect it', here && can('Delivery', 'edit') ? { label: 'Hand over to the customer', to: `/orders/${o.id}/handover` } : undefined)
      }
      const waits = !delivery || ['To schedule', 'Failed attempt'].includes(delivery.status)
      return <>{say(waits ? 'Give the delivery to a rider' : `Delivery is planned for ${dayTime(delivery.scheduledAt!)}`, delivery && can('Delivery', 'edit') && place(o.locationId) ? { label: waits ? 'Plan the delivery' : 'Change rider or time', onClick: () => setPlan(true), icon: CalendarClock } : undefined)}{plan && delivery && <PlanDelivery d={delivery} onClose={() => setPlan(false)} />}</>
    }
    case 'Out for Delivery': return say('The rider is on the way')
    default: return null
  }
}
function PlanDelivery({ d, onClose }: { d: Delivery; onClose: () => void }) {
  const riders = useRiders(), [rider, setRider] = useState(d.riderId ?? ''), [at, setAt] = useState(toLocal(d.scheduledAt && Date.parse(d.scheduledAt) > Date.now() ? Date.parse(d.scheduledAt) : Date.now() + 3_600_000)), { attempt, busy } = useFeedback(), last = d.attempts.at(-1)
  return (
    <Sheet title="Plan the delivery" onClose={onClose}><div className="space-y-5">
      {last && <Notice tone="amber">Last try, {dayTime(last.at)}: {last.reason}</Notice>}
      <p className="text-ink-soft">{d.address.line}, {d.address.locality} {d.address.pin}</p>
      <Select label="Rider" value={rider} onValue={setRider} options={riders.map((r) => ({ value: r.id, label: `${r.name}${r.onDuty ? '' : ' (off duty)'}` }))} />
      <Input label="Time" type="datetime-local" value={at} onValue={setAt} />
      <Button className="w-full" busy={busy} disabled={!rider || !at} onClick={async () => { if (await attempt(() => save('POST', `/deliveries/${d.id}/schedule`, { riderId: rider, scheduledAt: fromLocal(at) }), 'Delivery planned. The rider sees it now.')) onClose() }}>Save</Button>
    </div></Sheet>
  )
}
/** Home delivery, or collection at a store. Only after the customer said so. */
function GoesBack({ o, onClose }: { o: Order; onClose: () => void }) {
  const { locations, name } = usePlaces(), can = useCan(), { data: c } = useApi<Customer>(can('Customers') ? `/customers/${o.customerId}` : null), { attempt, busy } = useFeedback(), navigate = useNavigate(), [to, setTo] = useState(o.destinationId), [asked, setAsked] = useState(false)
  const spokes = locations.filter((l) => l.type === 'Spoke' && l.cityId === o.cityId && l.status === 'Active'), homes = c?.addresses.filter((a) => a.cityId === o.cityId) ?? []
  const send = () => save('POST', `/orders/${o.id}/fulfilment`, { fulfilment: homes.some((a) => a.id === to) ? 'Home Delivery' : to === o.hubId ? 'Hub Collection' : 'Spoke Collection', destinationId: to, customerConfirmed: true })
  return (
    <Sheet title="How does it go back?" onClose={onClose}><div className="space-y-5">
      <Choice label="Where to" className="flex-col *:min-h-13 *:py-2 *:text-left" options={[{ value: o.hubId, label: `Collect at ${name(o.hubId)}` }, ...spokes.map((s) => ({ value: s.id, label: `Collect at ${s.name}` })), ...homes.map((a) => ({ value: a.id, label: `Deliver to ${a.label.toLowerCase()}: ${a.line}, ${a.locality}` }))]} value={to} onValue={setTo} />
      <Button look="quiet" className="w-full" onClick={() => navigate(`/customers/${o.customerId}`)}>Add another address</Button>
      <Tick label="The customer agreed to this" checked={asked} onValue={setAsked} />
      <Button className="w-full" busy={busy} disabled={!asked || to === o.destinationId} onClick={async () => { if (await attempt(send, 'Changed.')) onClose() }}>Save</Button>
    </div></Sheet>
  )
}
