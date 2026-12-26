import clsx from 'clsx'
import { MessageSquareText } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge, Button, Choice, Empty, Loading, Notice, Page, Row, Rows, TextArea, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { ago, dayTime } from '@/lib/format'
import type { Complaint, List, Order } from '@/lib/types'
import { complaintState } from '@/lib/words'

const ABOUT = ['Damaged item', 'Missing item', 'Not clean', 'Late', 'Payment', 'Something else']
const State = ({ of }: { of: Complaint }) => { const s = complaintState(of); return <Badge tone={s.tone}>{s.text}</Badge> }

export function Complaints() {
  const { data, error, reload } = useApi<List<Complaint>>('/customer/complaints?limit=50')
  return (
    <Page title="My complaints" back="/help" foot={<Button to="/complaints/new">New complaint</Button>}>
      {!data ? <Loading error={error} retry={reload} /> : !data.rows.length ? <Empty icon={MessageSquareText} title="No complaints">If something is wrong, write to us here. You see our answer in the same place.</Empty> : <Rows>{data.rows.map((c) => <Row key={c.id} title={c.category} note={<>{c.orderCode ?? c.code} · {ago(c.messages.at(-1)!.at)}<span className="mt-1 block"><State of={c} /></span></>} to={`/complaints/${c.id}`} />)}</Rows>}
    </Page>
  )
}
export function NewComplaint() {
  const [search] = useSearchParams(), { data: orders, error, reload } = useApi<List<Order>>('/customer/orders?limit=20'), { attempt, busy } = useFeedback(), navigate = useNavigate(), requestId = useRef(crypto.randomUUID())
  const [category, setCategory] = useState<string | null>(null), [orderId, setOrderId] = useState(search.get('order') ?? ''), [text, setText] = useState('')
  if (!orders) return <Page title="New complaint" back="/complaints"><Loading error={error} retry={reload} /></Page>
  const list = orders.rows, asked = search.get('order'), send = () => attempt(async () => {
    const c = await save<Complaint>('POST', '/customer/complaints', { category, text: text.trim(), orderId: orderId || null, requestId: requestId.current })
    navigate(`/complaints/${c.id}`, { replace: true })
  }, 'Sent. We answer you here.')
  return (
    <Page title="New complaint" back="/complaints" foot={<Button busy={busy} disabled={!category || !text.trim()} onClick={send}>Send</Button>}>
      <section><h2 className="mb-2.5 font-bold">What is wrong?</h2><Choice label="What is wrong?" className="flex-wrap" options={ABOUT.map((a) => ({ value: a, label: a }))} value={category} onValue={setCategory} /></section>
      {(list.length > 0 || asked) && <section><h2 className="mb-2.5 font-bold">Which order?</h2><Choice label="Which order?" className="flex-wrap" options={[...list.slice(0, 5).map((o) => ({ value: o.id, label: o.code })), ...(asked && !list.slice(0, 5).some((o) => o.id === asked) ? [{ value: asked, label: list.find((o) => o.id === asked)?.code ?? 'The order you opened' }] : []), { value: '', label: 'Not about an order' }]} value={orderId} onValue={setOrderId} /></section>}
      <TextArea label="Tell us what happened" rows={5} maxLength={2000} value={text} onValue={setText} help="Say which item, and what you would like us to do." />
    </Page>
  )
}
export function ComplaintScreen() {
  const { id } = useParams(), path = `/customer/complaints/${id}`, { data: c, error, reload } = useApi<Complaint>(path, 30), [text, setText] = useState(''), { attempt, busy } = useFeedback()
  if (!c) return <Page title="Complaint" back="/complaints"><Loading error={error} retry={reload} /></Page>
  return (
    <Page title={c.category} back="/complaints">
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-ink-mute">{c.code}{c.orderCode && ` · ${c.orderCode}`}</p><State of={c} /></div>
      <ol className="space-y-3">{c.messages.map((m, i) => <li key={i} className={clsx('max-w-[85%] rounded-2xl px-4 py-3', !m.fromCustomer && 'rounded-bl-md', m.fromCustomer ? 'ml-auto rounded-br-md bg-brand-600 text-white' : 'bg-white shadow-card')}><p className="break-words whitespace-pre-wrap">{m.text}</p><p className={clsx('mt-1 text-xs', m.fromCustomer ? 'text-brand-100' : 'text-ink-mute')}>{m.fromCustomer ? 'You' : m.by} · {dayTime(m.at)}</p></li>)}</ol>
      {c.status === 'Resolved' && <Notice tone="green">We closed this complaint. If something is still wrong, write again and it opens.</Notice>}
      <TextArea label="Write to us" maxLength={2000} value={text} onValue={setText} />
      <Button className="w-full" busy={busy} disabled={!text.trim()} onClick={async () => { if (await attempt(() => save('POST', `${path}/messages`, { text: text.trim() }), 'Sent.')) setText('') }}>Send</Button>
    </Page>
  )
}
