import { HandCoins } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, Card, Empty, Fact, Input, Loading, Notice, Page, Rows, Search, Tick, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useMe, usePlaces, useSettled } from '@/lib/data'
import { inr } from '@/lib/format'
import { whole } from '@/lib/rules'
import type { List, Order, OrderFull } from '@/lib/types'
import { OrderRow } from './Orders'

/** Finished orders that wait in this store for their customer. */
export function HandOverList() {
  const { data: me } = useMe(), [text, setText] = useState(''), q = useSettled(text), { data, error, reload } = useApi<List<Order>>(`/orders?stage=Ready&limit=200&q=${encodeURIComponent(q)}`, 60)
  const list = data?.rows.filter((o) => o.fulfilment !== 'Home Delivery' && o.locationId === o.destinationId && (!me?.locationId || o.destinationId === me.locationId))
  return (
    <Page title="Hand over" back="/">
      <Search label="Order, customer or mobile" value={text} onValue={setText} />
      {!list ? <Loading error={error} retry={reload} /> : list.length ? <Rows>{list.map((o) => <OrderRow key={o.id} o={o} to={`/orders/${o.id}/handover`} note={o.amount > o.paid ? `${inr(o.amount - o.paid)} to pay` : 'Paid'} />)}</Rows> : <Empty icon={HandCoins} title={q ? 'No ready order found' : 'Nobody is waiting'}>{q ? 'It may not be ready yet. Look under Orders.' : 'Orders that customers collect here show up when they are ready.'}</Empty>}
    </Page>
  )
}
export function HandOver() {
  const { id } = useParams(), { data: o, error, reload } = useApi<OrderFull>(`/orders/${id}`), { name } = usePlaces(), navigate = useNavigate(), { attempt, busy } = useFeedback(), [who, setWho] = useState<string | null>(null), [count, setCount] = useState(''), [verified, setVerified] = useState(false)
  if (!o) return <Page title="Hand over" back="/handover"><Loading error={error} retry={reload} /></Page>
  const collector = who ?? o.customer.name, ready = o.stage === 'Ready' && o.fulfilment !== 'Home Delivery' && o.locationId === o.destinationId
  if (!ready) return <Page title="Hand over" back={`/orders/${o.id}`}><Empty icon={HandCoins} title={o.stage === 'Delivered' ? 'Already handed over' : 'Not ready to hand over'} action={<Button to={`/orders/${o.id}`}>Open the order</Button>}>{o.stage === 'Ready' ? o.fulfilment === 'Home Delivery' ? 'This order goes home with a rider.' : `It is not at ${name(o.destinationId)} yet.` : undefined}</Empty></Page>
  return (
    <Page title="Hand over" back="/handover" foot={o.release.ok ? <Button busy={busy} disabled={!verified || !collector.trim() || !whole(count)} onClick={async () => { if (await attempt(() => save('POST', `/orders/${o.id}/collect`, { mobileVerified: true, collector: collector.trim(), count: whole(count) }), 'Handed over.')) navigate(`/orders/${o.id}`, { replace: true }) }}>Hand over</Button> : <Button to={`/bills/${o.invoice?.id}`} disabled={!o.invoice}>Take the payment</Button>}>
      <Card><p className="text-lg font-bold">{o.customer.name}</p><dl className="mt-2 space-y-2"><Fact label="Order">{o.code}</Fact><Fact label="Services">{o.services.join(', ')}</Fact><Fact label="To pay">{o.release.due ? inr(o.release.due) : 'Nothing'}</Fact></dl></Card>
      {!o.release.ok ? <Notice tone="red">{o.release.message}</Notice> : <>
        {o.release.due > 0 && <Notice>{o.release.message}</Notice>}
        <div className="rounded-2xl bg-white p-4 ring-1 ring-line"><p className="text-ink-soft">Ask for the mobile number. It has to be</p><p className="tnum my-1 text-2xl font-bold tracking-wide">{o.customer.mobile}</p><div className="mt-3"><Tick label="The number is right" checked={verified} onValue={setVerified} /></div></div>
        <Input label="Garments you hand over" inputMode="numeric" value={count} onValue={(v) => setCount(v.replace(/\D/g, '').slice(0, 3))} help="Count them together with the customer." />
        <Input label="Who takes them" maxLength={120} autoCapitalize="words" value={collector} onValue={setWho} />
      </>}
    </Page>
  )
}
