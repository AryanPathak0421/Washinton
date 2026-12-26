import { ArrowRight, Bike, PackageOpen, Plus, Truck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, Choice, Empty, Fact, Input, Loading, Notice, Page, ReasonSheet, Row, Rows, Select, Tick, useFeedback, type Tone } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, useMe, usePlaces, useRiders } from '@/lib/data'
import { dayTime, plural } from '@/lib/format'
import { fromLocal, newId, toLocal, whole } from '@/lib/rules'
import type { List, Order, Pickup, Transfer } from '@/lib/types'

const TONE: Record<Transfer['status'], Tone> = { Scheduled: 'grey', 'In transit': 'blue', Arrived: 'amber', 'Count mismatch': 'red', Completed: 'green', Cancelled: 'grey' }
const TEXT: Record<Transfer['status'], string> = { Scheduled: 'Waiting for the rider', 'In transit': 'On the way', Arrived: 'Arrived, to count', 'Count mismatch': 'Count does not match', Completed: 'Received', Cancelled: 'Cancelled' }
export function Transfers() {
  const can = useCan(), { data: me } = useMe(), { here, name, locations } = usePlaces(), t = useApi<List<Transfer>>('/transfers?open=true&limit=200', 60), p = useApi<List<Pickup>>(can('Pickups') && here?.type !== 'Spoke' ? '/pickups?open=true&limit=200' : null, 60)
  const bags = p.data?.rows.filter((x) => x.status === 'Picked up' && (!me?.locationId || x.hubId === me.locationId)) ?? [], rows = t.data?.rows ?? [], coming = rows.filter((x) => x.toId === me?.locationId || !me?.locationId), going = rows.filter((x) => !coming.includes(x))
  const List = ({ title, list }: { title: string; list: Transfer[] }) => list.length > 0 && <section><h2 className="mb-2 font-bold">{title}</h2><Rows>{list.map((x) => <Row key={x.id} icon={Truck} to={`/transfers/${x.id}`} title={<span className="flex flex-wrap items-center gap-x-1.5">{name(x.fromId)}<ArrowRight className="size-4 text-ink-mute" aria-label="to" />{name(x.toId)}</span>} note={<><span className="tnum">{plural(x.expectedBags, 'bag')}, {dayTime(x.scheduledAt)}</span><span className="mt-1 block"><Badge tone={TONE[x.status]}>{TEXT[x.status]}</Badge></span></>} />)}</Rows></section>
  return (
    <Page title="Bags and transfers" back="/" action={can('Transfers', 'create') && locations.some((l) => l.type === 'Spoke') && <Button look="quiet" icon={Plus} to="/transfers/new" className="-mr-3 px-3">Plan</Button>}>
      {!t.data ? <Loading error={t.error} retry={t.reload} /> : !rows.length && !bags.length ? <Empty icon={PackageOpen} title="Nothing on the way">Bags from riders and from other stores show up here.</Empty> : <>
        {bags.length > 0 && <section><h2 className="mb-2 font-bold">With riders</h2><Rows>{bags.map((x) => <Row key={x.id} icon={Bike} to={`/pickups/${x.id}`} title={x.customer.name} note={<span className="tnum">{x.bag?.code}, {plural(x.bag?.bags ?? 0, 'bag')}</span>} end={x.bag?.received != null && x.bag.received !== x.bag.bags ? <Badge tone="red">Count again</Badge> : undefined} />)}</Rows></section>}
        <List title="Coming here" list={coming} /><List title="Leaving here" list={going} />
      </>}
    </Page>
  )
}
/** Bags that a rider collected at a customer's home. With the count they become an order. */
export function PickupScreen() {
  const { id } = useParams(), { data: p, error, reload } = useApi<Pickup>(`/pickups/${id}`), can = useCan(), { data: me } = useMe(), navigate = useNavigate(), { attempt, say, busy } = useFeedback(), [bags, setBags] = useState(''), [garments, setGarments] = useState(''), [note, setNote] = useState('')
  if (!p) return <Page title="Pickup" back="/transfers"><Loading error={error} retry={reload} /></Page>
  const receive = p.status === 'Picked up' && can('Transfers', 'edit') && (!me?.locationId || me.locationId === p.hubId), n = whole(bags), wrong = n !== null && n !== p.bag?.bags
  const send = () => attempt(async () => {
    const r = await save<{ received: boolean; pickup: Pickup }>('POST', `/pickups/${p.id}/receive`, { bags: n, garmentCount: whole(garments) || 1, note: note.trim() })
    if (r.received) { say('Received. The order is made.'); navigate(`/orders/${r.pickup.orderId}`, { replace: true }) } else { say(`Not received: ${p.bag?.bags} expected, ${n} counted. Count again when it is solved.`, true); setBags('') }
  })
  return (
    <Page title={p.code} back="/transfers" foot={receive && <Button busy={busy} look={wrong ? 'danger' : 'primary'} disabled={n === null || (wrong ? !note.trim() : !whole(garments))} onClick={send}>{wrong ? 'Save the wrong count' : 'Receive'}</Button>}>
      <Card><p className="text-lg font-bold">{p.customer.name}</p><dl className="mt-2 space-y-2">{p.bag && <><Fact label="Bag number">{p.bag.code}</Fact><Fact label="Bags">{p.bag.bags}</Fact></>}{p.estWeightKg !== null && <Fact label="Weight">{p.estWeightKg} kg</Fact>}<Fact label="Services">{p.services.join(', ')}</Fact></dl></Card>
      {receive ? <>
        <Input label="Bags you counted" inputMode="numeric" value={bags} onValue={(v) => setBags(v.replace(/\D/g, '').slice(0, 3))} />
        {wrong ? <><Notice tone="red">{p.bag?.bags} should be here. Nothing is received until the count is right.</Notice><Input label="What is different" value={note} maxLength={500} onValue={setNote} /></> : <Input label="Garments inside" inputMode="numeric" value={garments} onValue={(v) => setGarments(v.replace(/\D/g, '').slice(0, 3))} help="Open the bags and count. The order is made with this number." />}
      </> : p.orderId ? <Button className="w-full" to={`/orders/${p.orderId}`}>Open the order</Button> : <Notice>{p.status === 'Picked up' ? 'The store at the Hub counts and receives these bags.' : p.status === 'Failed attempt' ? `Not collected: ${p.failReason}. Customer Care plans a new time.` : `The rider has not collected this yet. Planned for ${dayTime(p.scheduledAt)}.`}</Notice>}
    </Page>
  )
}
export function TransferScreen() {
  const { id } = useParams(), { data: t, error, reload } = useApi<Transfer>(`/transfers/${id}`, 30), can = useCan(), { data: me } = useMe(), { name } = usePlaces(), riders = useRiders(), { attempt, say, busy } = useFeedback(), [bags, setBags] = useState(''), [note, setNote] = useState(''), [cancel, setCancel] = useState(false)
  if (!t) return <Page title="Transfer" back="/transfers"><Loading error={error} retry={reload} /></Page>
  const edit = can('Transfers', 'edit'), sender = !me?.locationId || me.locationId === t.fromId, receiver = !me?.locationId || me.locationId === t.toId, n = whole(bags), wrong = n !== null && n !== t.expectedBags
  const sending = edit && sender && t.status === 'Scheduled', receiving = edit && receiver && ['In transit', 'Arrived', 'Count mismatch'].includes(t.status), same = receiving && t.senderAck?.employeeId === me?.id
  const send = async () => {
    if (sending) { if (await attempt(() => save('POST', `/transfers/${t.id}/send`, { bags: n, note: '' }), 'Handed to the rider.')) setBags('') } else await attempt(async () => { const r = await save<{ received: boolean }>('POST', `/transfers/${t.id}/receive`, { bags: n, note: note.trim() }); if (r.received) say('Received.'); else say(`Not received: ${t.expectedBags} expected, ${n} counted.`, true); setBags(''); setNote('') })
  }
  return (
    <Page title={t.code} back="/transfers" action={<Badge tone={TONE[t.status]}>{TEXT[t.status]}</Badge>} foot={(sending || (receiving && !same)) && <Button busy={busy} look={wrong ? 'danger' : 'primary'} disabled={n === null || (wrong && (sending || !note.trim()))} onClick={send}>{sending ? 'Hand to the rider' : wrong ? 'Save the wrong count' : 'Receive'}</Button>}>
      <Card><p className="flex flex-wrap items-center gap-x-2 text-lg font-bold">{name(t.fromId)}<ArrowRight className="size-5 text-ink-mute" aria-label="to" />{name(t.toId)}</p><dl className="mt-2 space-y-2"><Fact label="Bags">{t.expectedBags}</Fact><Fact label="Rider">{riders.find((r) => r.id === t.riderId)?.name ?? 'Assigned'}</Fact><Fact label="Time">{dayTime(t.scheduledAt)}</Fact>{t.senderAck && <Fact label="Handed over by">{t.senderAck.name}, {dayTime(t.senderAck.at)}</Fact>}{t.receiverAck && <Fact label="Received by">{t.receiverAck.name}, {dayTime(t.receiverAck.at)}</Fact>}</dl></Card>
      {t.status === 'Count mismatch' && <Notice tone="red">{t.receivedBags} of {plural(t.expectedBags, 'bag')} counted. {t.note} Count again when it is solved.</Notice>}
      {t.status === 'Cancelled' && t.note && <Notice>{t.note}</Notice>}
      {same ? <Notice tone="amber">You handed these bags over, so someone else has to receive them.</Notice> : (sending || receiving) && <><Input label={sending ? 'Bags you give to the rider' : 'Bags you counted'} inputMode="numeric" value={bags} onValue={(v) => setBags(v.replace(/\D/g, '').slice(0, 3))} />{wrong && (sending ? <Notice tone="red">{t.expectedBags} should go. Find the difference first.</Notice> : <><Notice tone="red">{t.expectedBags} should be here. Nothing is received until the count is right.</Notice><Input label="What is different" value={note} maxLength={500} onValue={setNote} /></>)}</>}
      <Rows>{t.orders.map((o) => <Row key={o.id} title={o.code} note={plural(o.packages, 'bag')} to={`/orders/${o.id}`} />)}</Rows>
      {sending && <Button look="danger" className="w-full" onClick={() => setCancel(true)}>Cancel this transfer</Button>}
      {cancel && <ReasonSheet title="Cancel this transfer?" label="Why" yes="Cancel transfer" help="The orders stay where they are and can go another time." onClose={() => setCancel(false)} run={(reason) => attempt(() => save('POST', `/transfers/${t.id}/cancel`, { reason }), 'Transfer cancelled.')} />}
    </Page>
  )
}
/** Orders that have to move from here, to the Hub for washing or to a Spoke for collection. */
export function NewTransfer() {
  const [q] = useSearchParams(), { data: me } = useMe(), { here, locations, name } = usePlaces(), riders = useRiders(), o = useApi<List<Order>>('/orders?open=true&limit=200'), t = useApi<List<Transfer>>('/transfers?open=true&limit=200'), navigate = useNavigate(), { attempt, busy } = useFeedback()
  const [from, setFrom] = useState(''), [to, setTo] = useState<string | null>(null), [ids, setIds] = useState<string[]>(q.get('order') ? [q.get('order')!] : []), [rider, setRider] = useState(''), [at, setAt] = useState(toLocal(Date.now() + 3_600_000)), [requestId] = useState(newId)
  if (!o.data || !t.data) return <Page title="Plan a transfer" back="/transfers"><Loading error={o.error ?? t.error} retry={() => { void o.reload(); void t.reload() }} /></Page>
  const start = here ?? locations.find((l) => l.id === from), moving = new Set(t.data.rows.flatMap((x) => x.orders.map((y) => y.id)))
  const goal = (x: Order) => (x.stage === 'Received at Spoke' ? x.hubId : x.stage === 'Ready' && x.fulfilment !== 'Home Delivery' && x.destinationId !== x.locationId ? (start?.type === 'Hub' ? x.destinationId : x.hubId) : null)
  const all = o.data.rows.filter((x) => start && x.locationId === start.id && !moving.has(x.id) && goal(x)), goals = [...new Set(all.map((x) => goal(x)!))], first = all.find((x) => x.id === ids[0]), target = to ?? (first ? goal(first) : goals[0]) ?? null, fits = all.filter((x) => goal(x) === target), chosen = fits.filter((x) => ids.includes(x.id)), bags = chosen.reduce((s, x) => s + (x.stage === 'Ready' ? 1 : x.bagCount), 0)
  const send = async () => {
    let id = ''
    if (await attempt(async () => { id = (await save<Transfer>('POST', '/transfers', { kind: start!.type === 'Hub' ? 'Hub → Spoke' : 'Spoke → Hub', spokeId: start!.type === 'Hub' ? target : start!.id, riderId: rider, scheduledAt: fromLocal(at), orderIds: chosen.map((x) => x.id), requestId })).id }, 'Planned. The rider sees it now.')) navigate(`/transfers/${id}`, { replace: true })
  }
  return (
    <Page title="Plan a transfer" back="/transfers" foot={fits.length > 0 && <Button busy={busy} disabled={!chosen.length || !rider || !at} onClick={send}>Plan {bags ? plural(bags, 'bag') : 'transfer'}</Button>}>
      {me && !me.locationId && <Select label="From" value={from} onValue={(v) => { setFrom(v); setTo(null); setIds([]) }} options={locations.map((l) => ({ value: l.id, label: l.name }))} />}
      {!start ? null : !all.length ? <Empty icon={Truck} title="Nothing has to move">{start.type === 'Hub' ? 'Ready orders that customers collect at a Spoke show up here.' : 'New orders that go to the Hub show up here.'}</Empty> : <>
        {goals.length > 1 ? <div><p className="mb-2 text-sm font-semibold">To</p><Choice label="To" className="flex-wrap" options={goals.map((g) => ({ value: g, label: name(g) }))} value={target} onValue={(g) => { setTo(g); setIds([]) }} /></div> : <p className="text-lg font-bold">To {name(target)}</p>}
        <Card title="Orders" action={<Button look="quiet" className="-my-2 -mr-3 min-h-10 px-3" onClick={() => setIds(chosen.length === fits.length ? [] : fits.map((x) => x.id))}>{chosen.length === fits.length ? 'None' : 'All'}</Button>}><div className="space-y-4">{fits.map((x) => <Tick key={x.id} label={`${x.code}, ${x.customer.name}`} note={x.stage === 'Ready' ? '1 package' : plural(x.bagCount, 'bag')} checked={ids.includes(x.id)} onValue={(on) => setIds(on ? [...ids, x.id] : ids.filter((i) => i !== x.id))} />)}</div></Card>
        <Select label="Rider" value={rider} onValue={setRider} options={riders.map((r) => ({ value: r.id, label: `${r.name}${r.onDuty ? '' : ' (off duty)'}` }))} />
        <Input label="Time" type="datetime-local" value={at} onValue={setAt} />
      </>}
    </Page>
  )
}
