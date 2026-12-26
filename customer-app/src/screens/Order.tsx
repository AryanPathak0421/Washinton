import { MapPin, MessageSquareText, Phone, ReceiptIndianRupee, Store } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { CancelSheet } from '@/components/CancelSheet'
import { DestinationSheet } from '@/components/DestinationSheet'
import { Photo } from '@/components/Photo'
import { RiderLine } from '@/components/RiderLine'
import { Badge, Button, Card, Fact, Hero, Loading, Notice, Page, Row, Rows, Sheet, Steps, Timeline, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { date, dayIn, inr, plural, tel, when } from '@/lib/format'
import type { Me, OrderDetails } from '@/lib/types'
import { atHome, events, orderState, orderSteps } from '@/lib/words'

type Garment = OrderDetails['garments'][number]
const nameOf = (g: Garment) => [g.colour, g.type].filter(Boolean).join(' ') || 'Item'
export function OrderScreen() {
  const { id } = useParams(), path = `/customer/orders/${id}`, [fast, setFast] = useState(false), { data: o, error, reload } = useApi<OrderDetails>(path, fast ? 20 : 60), { data: me } = useApi<Me>('/customer/me'), { attempt, busy } = useFeedback()
  const [ask, setAsk] = useState<'move' | 'cancel' | 'approve' | 'reject' | null>(null), [shown, setShown] = useState<Garment | null>(null)
  if (!o) return <Page title="Order" back="/orders"><Loading error={error} retry={reload} /></Page>
  const out = o.status === 'Out for Delivery'
  if (out !== fast) setFast(out)
  const s = orderState(o), p = orderSteps(o), q = o.quotation, waiting = q?.status === 'Sent' && o.needsApproval, early = o.status === 'Received' || o.status === 'Awaiting Approval', place = o.deliveryAddress, shop = o.collectFrom
  const decide = async (approved: boolean, note = '') => { await save('POST', `/customer/quotations/${q!.id}/decide`, { approved, note }) }
  return (
    <Page title={o.code} back="/orders" hero={<><Hero value={s.text}><p className="mt-1 text-brand-100">{o.services.join(', ')} · {plural(o.garmentCount, 'item')}</p>{!o.closedAt && o.dueAt ? <p className="mt-0.5 text-brand-100">Expected <b className="text-white">{dayIn(o.dueAt)}</b></p> : <p className="mt-0.5 text-brand-200">Given {dayIn(o.createdAt)}</p>}</Hero>{!p.stopped && <div className="-mx-2 mt-6"><Steps light names={p.names} at={p.at} /></div>}</>} foot={waiting ? <><Button look="plain" onClick={() => setAsk('reject')}>Reject</Button><Button look="fresh" onClick={() => setAsk('approve')}>Approve {inr(q.total)}</Button></> : undefined}>
      {o.deliveryOtp && <section className="rounded-2xl bg-mint-400 p-5 text-center text-brand-950"><h2 className="font-semibold">Your delivery OTP</h2><p className="tnum my-1 text-[44px] leading-tight font-bold tracking-[0.2em]" aria-label={o.deliveryOtp.split('').join(' ')}>{o.deliveryOtp}</p><p className="mx-auto max-w-72 text-sm">Tell it to the rider only after your clothes are in your hands.</p></section>}
      {o.delivery?.rider && <RiderLine rider={o.delivery.rider} text="is bringing your order" to={place} />}
      {o.status === 'Ready' && o.due > 0 && me?.type === 'Retail' && <Notice tone="amber" action={o.invoice && <Button to={`/bills/${o.invoice.id}`} className="min-h-10 px-4 text-sm">See the bill</Button>}>{inr(o.due)} is due before we can {atHome(o) ? 'deliver' : 'hand over'} your clothes.</Notice>}

      {q && !(p.stopped && q.status === 'Sent') && <Card title="Quotation" action={<Badge tone={q.status === 'Sent' ? 'amber' : q.status === 'Approved' ? 'green' : 'red'}>{q.status === 'Sent' ? 'Your answer needed' : q.status}</Badge>}>
        {q.changeReason && <div className="mb-3"><Notice tone="amber">What changed: {q.changeReason}</Notice></div>}
        <ul className="divide-y">{q.lines.map((l, i) => <li key={i} className="flex justify-between gap-4 py-2.5 first:pt-0"><span>{l.garment}<span className="block text-sm text-ink-mute">{l.service}</span></span><span className="tnum text-right">{l.amount === null ? `× ${l.qty}` : <>{inr(l.amount)}<span className="block text-sm text-ink-mute">× {l.qty}</span></>}</span></li>)}</ul>
        <dl className="border-t pt-3"><Fact label="Total before tax" strong>{inr(q.total)}</Fact></dl>
      </Card>}

      {o.garments.length > 0 && <Card title="Your clothes"><ul className="grid grid-cols-3 gap-3">{o.garments.map((g) => <li key={g.id}><button type="button" onClick={() => setShown(g)} className="block w-full text-left">{g.photos[0] ? <Photo id={g.photos[0]} alt="" className="aspect-square w-full rounded-xl object-cover" /> : <span className="grid aspect-square w-full place-items-center rounded-xl bg-canvas text-sm text-ink-mute">No photo</span>}<span className="mt-1.5 block truncate text-sm font-semibold">{nameOf(g)}</span>{g.onHold && <span className="block text-[13px] font-semibold text-amber-800">On hold</span>}</button></li>)}</ul></Card>}

      <Rows>
        {o.invoice && <Row icon={ReceiptIndianRupee} title={`Bill ${o.invoice.code}`} note={o.due > 0 ? `${inr(o.due)} due` : 'Paid'} to={`/bills/${o.invoice.id}`} />}
        {atHome(o) && place && <Row icon={MapPin} title={`Delivery to ${place.label}`} note={<>{place.line}, {place.locality} {place.pin}{o.delivery?.scheduledAt && !o.delivery.deliveredAt && o.delivery.status !== 'Failed attempt' && <b className="block text-ink">{when(o.delivery.scheduledAt)}</b>}{o.delivery?.deliveredAt && <span className="block">Received by {o.delivery.receivedBy} on {date(o.delivery.deliveredAt)}</span>}</>} />}
        {!atHome(o) && shop && <Row icon={Store} title={`Collect from ${shop.name}`} note={`${shop.address}, ${shop.locality} ${shop.pin}`} end={<a href={tel(shop.phone)} aria-label={`Call ${shop.name}`} className="grid size-11 place-items-center rounded-full bg-brand-50 text-brand-600"><Phone className="size-5" aria-hidden /></a>} />}
        <Row icon={MessageSquareText} title="Something wrong?" note="Send a complaint about this order" to={`/complaints/new?order=${o.id}`} />
      </Rows>
      {!o.closedAt && !out && <Button look="plain" className="w-full" onClick={() => setAsk('move')}>{atHome(o) ? 'Change delivery or collect it' : 'Get it delivered or change store'}</Button>}
      <Card title="Updates"><Timeline list={events(o.timeline)} /></Card>
      {early && <Button look="quiet" className="w-full !text-red-700" onClick={() => setAsk('cancel')}>Cancel this order</Button>}

      {ask === 'move' && <DestinationSheet path={path} onClose={() => setAsk(null)} />}
      {ask === 'approve' && q && <Sheet title={`Approve ${inr(q.total)}?`} onClose={() => setAsk(null)}><p className="mb-5 text-ink-soft">We start cleaning at once. After that, the order cannot be cancelled. Any tax is added on the bill.</p><div className="flex gap-3 *:flex-1"><Button look="plain" onClick={() => setAsk(null)}>Go back</Button><Button busy={busy} onClick={async () => { await attempt(() => decide(true), 'Approved. We are starting on your clothes.'); setAsk(null) }}>Approve</Button></div></Sheet>}
      {ask === 'reject' && <CancelSheet optional title="Reject the quotation?" note="We return your clothes without cleaning them, at no charge." reasons={['Too expensive', 'The items are not right', 'I changed my mind']} button="Reject" onClose={() => setAsk(null)} send={async (r) => { await decide(false, r); return 'Rejected. We will return your clothes.' }} />}
      {ask === 'cancel' && <CancelSheet title="Cancel this order?" note="This is possible until we start cleaning." reasons={['I changed my mind', 'It takes too long', 'Booked by mistake']} button="Cancel order" onClose={() => setAsk(null)} send={async (reason) => ((await save<{ cancelled: boolean }>('POST', `${path}/cancel`, { reason })).cancelled ? 'Order cancelled.' : 'We have already started, so this order cannot be cancelled. Our team has your request.')} />}
      {shown && <Sheet title={nameOf(shown)} onClose={() => setShown(null)}>
        <div className="scroll-none -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5">{shown.photos.map((x, i) => <Photo key={x} id={x} alt={`${nameOf(shown)}, photo ${i + 1}`} className="aspect-square w-full shrink-0 snap-center rounded-2xl object-cover" />)}</div>
        {shown.onHold && <div className="mt-4"><Notice tone="amber">On hold: {shown.onHold}</Notice></div>}
        <dl className="mt-4 space-y-2">{shown.service && <Fact label="Service">{shown.service}</Fact>}{shown.condition && <Fact label="Condition when we got it">{shown.condition}</Fact>}</dl>
      </Sheet>}
    </Page>
  )
}
