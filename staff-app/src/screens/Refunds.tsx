import { PackageOpen, Plus, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, Choice, Empty, Input, Loading, Notice, Page, Row, Rows, Search, Select, Sheet, TextArea, useFeedback, type Tone } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, usePlaces, useSettled } from '@/lib/data'
import { ago, inr } from '@/lib/format'
import { amount, METHODS, newId, total } from '@/lib/rules'
import type { Customer, InvoiceFull, List, Order, OrderFull, Refund } from '@/lib/types'

const TONE: Record<Refund['status'], Tone> = { 'Awaiting Owner': 'amber', Approved: 'blue', Rejected: 'red', Paid: 'green' }
const TEXT: Record<Refund['status'], string> = { 'Awaiting Owner': 'With the Owner', Approved: 'To pay out', Rejected: 'Rejected', Paid: 'Paid out' }
export function Refunds() {
  const [text, setText] = useState(''), q = useSettled(text), can = useCan(), { data, error, reload } = useApi<List<Refund>>(`/refunds?limit=100&q=${encodeURIComponent(q)}`, 60), [pay, setPay] = useState<Refund | null>(null), rows = data?.rows.toSorted((a, b) => Number(b.status === 'Approved') - Number(a.status === 'Approved'))
  return (
    <Page title="Refunds" back="/more" foot={can('Refunds', 'create') && <Button icon={Plus} to="/refunds/new">Ask for a refund</Button>}>
      <Search label="Order or refund number" value={text} onValue={setText} />
      {!rows ? <Loading error={error} retry={reload} /> : rows.length ? <Rows>{rows.map((r) => <Row key={r.id} title={r.customerName} note={<><span className="block">{r.orderCode}{r.kind === 'Compensation' && ', compensation'}</span><span className="block break-words">{r.reason}</span><span className="block">{r.code}, {r.raisedBy}, {ago(r.raisedAt)}</span>{r.decisionNote && <span className="block break-words text-ink-soft">Owner: {r.decisionNote}</span>}</>} end={<span className="text-right"><span className="tnum block font-bold">{inr(r.amount)}</span><Badge tone={TONE[r.status]}>{TEXT[r.status]}</Badge></span>} onClick={r.status === 'Approved' && can('Billing', 'edit') ? () => setPay(r) : undefined} />)}</Rows> : <Empty icon={Undo2} title={q ? 'No refund found' : 'No refunds yet'}>{q ? undefined : 'The Owner decides on each request.'}</Empty>}
      {pay && <PayOut r={pay} onClose={() => setPay(null)} />}
    </Page>
  )
}
/** First the order, then how much and why. `?order=` comes from the page of an order. */
export function NewRefund() {
  const [p, setP] = useSearchParams(), id = p.get('order'), [text, setText] = useState(''), q = useSettled(text), list = useApi<List<Order>>(id ? null : `/orders?limit=30&q=${encodeURIComponent(q)}`), one = useApi<OrderFull>(id ? `/orders/${id}` : null)
  if (id) return one.data ? <Form key={id} o={one.data} change={() => setP({}, { replace: true })} /> : <Page title="Ask for a refund" back="/refunds"><Loading error={one.error} retry={one.reload} /></Page>
  return (
    <Page title="Ask for a refund" back="/refunds">
      <p className="text-ink-soft">For which order?</p>
      <Search label="Order, customer or mobile" value={text} onValue={setText} />
      {!list.data ? <Loading error={list.error} retry={list.reload} /> : list.data.rows.length ? <Rows>{list.data.rows.map((o) => <Row key={o.id} title={o.customer.name} note={<span className="tnum">{o.code}</span>} end={<span className="tnum text-sm text-ink-mute">{o.paid ? `${inr(o.paid)} paid` : 'Nothing paid'}</span>} onClick={() => setP({ order: o.id })} />)}</Rows> : <Empty icon={PackageOpen} title="No order found" />}
    </Page>
  )
}
function Form({ o, change }: { o: OrderFull; change: () => void }) {
  const can = useCan(), v = useApi<InvoiceFull>(o.invoice && can('Billing') ? `/invoices/${o.invoice.id}` : null), r = useApi<List<Refund>>(`/refunds?limit=200&q=${encodeURIComponent(o.code)}`), navigate = useNavigate(), { attempt, busy } = useFeedback(), [picked, setKind] = useState<Refund['kind'] | null>(null), [value, setValue] = useState(''), [reason, setReason] = useState(''), [requestId] = useState(newId)
  if ((o.invoice && !v.data) || !r.data) return <Page title="Ask for a refund" back="/refunds"><Loading error={v.error ?? r.error} retry={() => { void v.reload(); void r.reload() }} /></Page>
  const asked = r.data.rows.filter((x) => x.orderId === o.id && (x.status === 'Awaiting Owner' || x.status === 'Approved')), waiting = asked.filter((x) => x.kind === 'Refund').map((x) => x.amount), left = v.data ? Math.max(0, total([v.data.paid, -v.data.refunded, ...waiting.map((a) => -a)])) : 0
  const kind = picked ?? (left > 0 ? 'Refund' : 'Compensation'), n = amount(value), over = kind === 'Refund' && n !== null && n > left
  const send = async () => { if (await attempt(() => save('POST', '/refunds', { orderId: o.id, kind, amount: n, reason: reason.trim(), requestId }), 'Sent to the Owner.')) navigate('/refunds', { replace: true }) }
  return (
    <Page title="Ask for a refund" back="/refunds" foot={<Button busy={busy} disabled={!n || over || !reason.trim()} onClick={send}>Send to the Owner</Button>}>
      <Card><div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate text-lg font-bold">{o.customer.name}</p><p className="tnum text-ink-soft">{o.code}</p></div><Button look="quiet" className="-mr-3 min-h-10 px-3" onClick={change}>Change</Button></div></Card>
      {asked.length > 0 && <Notice tone="amber">{inr(total(asked.map((x) => x.amount)))} was already asked for on this order.</Notice>}
      <Choice label="What for" className="flex-col *:min-h-13 *:py-2 *:text-left" options={[{ value: 'Refund' as const, label: left > 0 ? `Give money back, up to ${inr(left)}` : 'Give money back: nothing is left to refund', off: left <= 0 }, { value: 'Compensation' as const, label: 'Compensation for damage or loss' }]} value={kind} onValue={setKind} />
      <Input label="Amount" prefix="₹" inputMode="decimal" value={value} onValue={(x) => setValue(x.replace(/[^\d.]/g, ''))} error={over ? `Only ${inr(left)} can be refunded.` : value && !n ? 'Enter an amount with at most two decimals.' : ''} />
      <TextArea label="What happened" rows={3} maxLength={500} value={reason} onValue={setReason} />
      <Notice>Do not promise the money to the customer before the Owner approves it.</Notice>
    </Page>
  )
}
function PayOut({ r, onClose }: { r: Refund; onClose: () => void }) {
  const can = useCan(), { here, locations } = usePlaces(), { data: c } = useApi<Customer>(can('Customers') ? `/customers/${r.customerId}` : null), [method, setMethod] = useState('Cash'), [ref, setRef] = useState(''), [place, setPlace] = useState(''), { attempt, busy } = useFeedback(), needsRef = method !== 'Cash' && method !== 'Prepaid'
  return (
    <Sheet title={`Pay out ${inr(r.amount)}`} onClose={onClose}><div className="space-y-5">
      <p className="text-ink-soft">Give the money to {r.customerName} first, then save it here.</p>
      <Choice label="Paid by" className="flex-wrap" options={METHODS.filter((m) => m !== 'Prepaid' || c?.type === 'Retail').map((m) => ({ value: m, label: m === 'Prepaid' ? 'Prepaid balance' : m }))} value={method} onValue={(m) => { setMethod(m); setRef('') }} />
      {method === 'Prepaid' && <p className="text-sm text-ink-mute">The amount is added to their balance now.</p>}
      {needsRef && <Input label="Transaction reference" maxLength={100} value={ref} onValue={setRef} />}
      {method === 'Cash' && !here && <Select label="From the drawer of" value={place} onValue={setPlace} options={locations.map((l) => ({ value: l.id, label: l.name }))} />}
      <Button className="w-full" busy={busy} disabled={(needsRef && !ref.trim()) || (method === 'Cash' && !here && !place)} onClick={async () => { if (await attempt(() => save('POST', `/refunds/${r.id}/pay`, { method, ref: ref.trim(), locationId: method === 'Cash' ? here?.id ?? place : null }), 'Payout saved.')) onClose() }}>I have paid {inr(r.amount)}</Button>
    </div></Sheet>
  )
}
