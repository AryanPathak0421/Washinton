import { ReceiptText, Send, Share2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Badge, Button, Card, Choice, Empty, Input, Loading, Notice, Page, Sheet, TextArea, useFeedback, type Tone } from '@/components/ui'
import { call, save, useApi } from '@/lib/api'
import { useCan } from '@/lib/data'
import { dayTime, inr, plural } from '@/lib/format'
import { amount, total } from '@/lib/rules'
import type { Garment, Line, List, OrderFull, Quotation } from '@/lib/types'

const TONE: Record<Quotation['status'], Tone> = { Draft: 'grey', Sent: 'amber', Approved: 'green', Rejected: 'red', Superseded: 'grey' }
const TEXT: Record<Quotation['status'], string> = { Draft: 'Not sent', Sent: 'Waiting for the customer', Approved: 'Approved', Rejected: 'Rejected', Superseded: 'Old version' }
/** Opens the phone's share menu, so that the link goes out by WhatsApp or any other app. */
export async function share(kind: 'quotations' | 'invoices', id: string, title: string) {
  const url = location.origin + (await call<{ path: string }>('GET', `/${kind}/${id}/link`)).path
  if (navigator.share) { await navigator.share({ title, url }).catch((e: Error) => { if (e.name !== 'AbortError') throw e }); return false }
  await navigator.clipboard.writeText(url)
  return true
}
export function QuotationScreen() {
  const { id } = useParams(), can = useCan(), { data: o, error, reload } = useApi<OrderFull>(`/orders/${id}`), list = useApi<List<Quotation>>(`/quotations?orderId=${id}&limit=50`), { data: garments } = useApi<Garment[]>(`/orders/${id}/garments`), [editing, setEditing] = useState(false), [decide, setDecide] = useState<boolean | null>(null), { attempt, say, busy } = useFeedback(), back = `/orders/${id}`
  if (!o || !list.data || !garments) return <Page title="Quotation" back={back}><Loading error={error ?? list.error} retry={() => { void reload(); void list.reload() }} /></Page>
  const versions = list.data.rows.toSorted((a, b) => b.version - a.version), q = versions[0], live = q && q.status !== 'Superseded' ? q : undefined, open = o.stage === 'Inspection' || o.stage === 'Awaiting Approval', waiting = garments.filter((g) => !g.inspected && g.stage !== 'Held').length
  if (open && can('Quotations', 'create') && (editing || !live)) {
    if (waiting) return <Page title="Quotation" back={back}><Empty icon={ReceiptText} title="Inspection is not finished" action={can('Garments', 'edit') && <Button to={`/inspect/${o.id}`}>Go to the inspection</Button>}>{plural(waiting, 'garment')} still to inspect. The price comes after that.</Empty></Page>
    return <Editor key={q?.id} o={o} garments={garments} last={q} onDone={() => setEditing(false)} />
  }
  const link = () => attempt(async () => { if (await share('quotations', live!.id, `Quotation ${live!.code}`)) say('Link copied. Paste it in the chat with the customer.') })
  return (
    <Page title="Quotation" back={back} foot={live && open && can('Quotations', 'edit') && (live.status === 'Draft' ? <><Button look="plain" onClick={() => setEditing(true)}>Change</Button><Button icon={Send} busy={busy} onClick={() => attempt(() => save('POST', `/quotations/${live.id}/send`), 'Sent. The order waits for the answer.')}>Send</Button></> : live.status === 'Sent' && <Button icon={Share2} busy={busy} onClick={link}>Share the link</Button>)}>
      {!live ? <Empty icon={ReceiptText} title="No quotation">{o.closedAt ? 'This order was closed without one.' : 'The store makes it after the inspection.'}</Empty> : <>
        <Card title={live.code} action={<Badge tone={TONE[live.status]}>{TEXT[live.status]}</Badge>}>
          <Lines lines={live.lines} /><p className="tnum mt-3 flex justify-between border-t pt-3 text-xl font-bold"><span>Total</span><span>{inr(live.total)}</span></p>
          {live.riderEstimate !== null && <p className="tnum mt-1 flex justify-between text-sm text-ink-mute"><span>Rider’s first estimate</span><span>{inr(live.riderEstimate)}</span></p>}
        </Card>
        {live.status === 'Sent' && <><p className="text-ink-soft">Sent {live.sentAt && dayTime(live.sentAt)} to {o.customer.name}. They can answer in their app or through the link.</p>{can('Quotations', 'edit') && <Card title="Did they answer you directly?"><div className="flex gap-3 *:flex-1"><Button look="danger" onClick={() => setDecide(false)}>Rejected</Button><Button look="plain" onClick={() => setDecide(true)}>Approved</Button></div></Card>}</>}
        {live.status === 'Approved' && <Notice tone="green">Approved {live.decidedAt && dayTime(live.decidedAt)}.{open ? ' The garments can get their QR labels.' : ''}</Notice>}
        {open && live.status !== 'Draft' && can('Quotations', 'create') && <Button look="quiet" className="w-full" onClick={() => setEditing(true)}>Change the price</Button>}
        {versions.length > 1 && <p className="text-sm text-ink-mute">Version {live.version}. {live.changeReason}</p>}
      </>}
      {decide !== null && live && <Decide q={live} yes={decide} onClose={() => setDecide(null)} />}
    </Page>
  )
}
export const Lines = ({ lines }: { lines: Line[] }) => <ul className="divide-y">{lines.map((l, i) => <li key={i} className="flex justify-between gap-4 py-2.5 first:pt-0"><span>{l.qty} × {l.garment}<span className="block text-sm text-ink-mute">{l.service}</span></span><span className="tnum">{inr(l.amount)}</span></li>)}</ul>
/** The lines come from the inspected garments, so only the prices are typed. */
function Editor({ o, garments, last, onDone }: { o: OrderFull; garments: Garment[]; last?: Quotation; onDone: () => void }) {
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(last?.lines.map((l) => [`${l.garment}|${l.service}`, String(l.amount)]) ?? [])), [reason, setReason] = useState(''), { attempt, busy } = useFeedback(), navigate = useNavigate()
  const counts = new Map<string, number>()
  for (const g of garments) if (g.stage !== 'Held') counts.set(`${g.type}|${g.service}`, (counts.get(`${g.type}|${g.service}`) ?? 0) + 1)
  const lines = [...counts].map(([key, qty]) => ({ key, garment: key.split('|')[0]!, service: key.split('|')[1]!, qty, amount: amount(prices[key] ?? '') })), held = garments.filter((g) => g.stage === 'Held').length, ready = lines.length > 0 && lines.every((l) => l.amount !== null && l.amount > 0) && (!last || !!reason.trim())
  const send = async (now: boolean) => {
    if (await attempt(async () => { const q = await save<Quotation>('POST', '/quotations', { orderId: o.id, changeReason: reason.trim(), lines: lines.map(({ key: _, ...l }) => l) }); if (now) await save('POST', `/quotations/${q.id}/send`) }, now ? 'Quotation sent.' : 'Saved, not sent yet.')) { onDone(); if (now) navigate(`/orders/${o.id}`, { replace: true }) }
  }
  return (
    <Page title={last ? 'New price' : 'Make quotation'} back={`/orders/${o.id}`} foot={<><Button look="plain" busy={busy} disabled={!ready} onClick={() => void send(false)}>Save only</Button><Button icon={Send} busy={busy} disabled={!ready} onClick={() => void send(true)}>Send</Button></>}>
      <p className="text-ink-soft">For {o.customer.name}. Take the prices from the price list of this city.</p>
      {held > 0 && <Notice tone="amber">{plural(held, 'garment is', 'garments are')} on hold and not in this quotation.</Notice>}
      {lines.length ? <Card><div className="space-y-5">{lines.map((l) => <Input key={l.key} label={`${l.qty} × ${l.garment}, ${l.service}`} prefix="₹" inputMode="decimal" placeholder={l.qty > 1 ? `Price for all ${l.qty}` : 'Price'} value={prices[l.key] ?? ''} onValue={(v) => setPrices((p) => ({ ...p, [l.key]: v.replace(/[^\d.]/g, '') }))} error={prices[l.key] && l.amount === null ? 'Use a number with at most two decimals.' : ''} />)}</div><p className="tnum mt-5 flex justify-between border-t pt-3 text-xl font-bold"><span>Total</span><span>{inr(total(lines.map((l) => l.amount ?? 0)))}</span></p></Card> : <Notice tone="amber">Every garment is on hold, so there is nothing to price yet.</Notice>}
      {last && <Input label="What changed" help="The customer has to approve again." value={reason} maxLength={500} onValue={setReason} />}
      {last && last.status !== 'Superseded' && <Button look="quiet" className="w-full" onClick={onDone}>Keep the old one</Button>}
    </Page>
  )
}
function Decide({ q, yes, onClose }: { q: Quotation; yes: boolean; onClose: () => void }) {
  const [channel, setChannel] = useState<string | null>(null), [note, setNote] = useState(''), { attempt, busy } = useFeedback()
  return (
    <Sheet title={yes ? 'Customer approved?' : 'Customer rejected?'} onClose={onClose}><div className="space-y-5">
      {!yes && <Notice tone="red">The order closes and all garments go back unwashed. This cannot be taken back.</Notice>}
      <Choice label="How they answered" className="flex-col *:min-h-13 *:text-left" options={[{ value: 'Customer Care (verbal)', label: 'They told us, at the counter or by phone' }, { value: 'Secure WhatsApp link', label: 'On WhatsApp' }]} value={channel} onValue={setChannel} />
      {!yes && <TextArea label="Why" value={note} maxLength={500} onValue={setNote} />}
      <Button look={yes ? 'primary' : 'danger'} className="w-full" busy={busy} disabled={!channel || (!yes && !note.trim())} onClick={async () => { if (await attempt(() => save('POST', `/quotations/${q.id}/decide`, { approved: yes, channel, note: note.trim() }), yes ? 'Approved. Your name is noted with it.' : 'Rejected. Give the garments back.')) onClose() }}>{yes ? `Approved for ${inr(q.total)}` : 'Reject and close the order'}</Button>
    </div></Sheet>
  )
}
