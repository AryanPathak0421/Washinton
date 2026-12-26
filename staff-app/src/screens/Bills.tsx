import { FileText, Plus, ReceiptText, Share2, X } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge, Button, Card, Confirm, Empty, Fact, Input, Loading, Notice, Page, Row, Rows, Search, Select, Sheet, Tabs, useFeedback, type Tone } from '@/components/ui'
import { callBlob, save, useApi } from '@/lib/api'
import { useCan, usePlaces, useRiders, useSettled } from '@/lib/data'
import { dayTime, inr } from '@/lib/format'
import { amount, METHODS, newId, total } from '@/lib/rules'
import type { Customer, Invoice, InvoiceFull, List } from '@/lib/types'
import { Lines, share } from './Quotation'

const TONE: Record<Invoice['status'], Tone> = { Draft: 'grey', Issued: 'amber', 'Part paid': 'amber', Paid: 'green', Cancelled: 'red' }
const TEXT: Record<Invoice['status'], string> = { Draft: 'Not issued', Issued: 'To pay', 'Part paid': 'Part paid', Paid: 'Paid', Cancelled: 'Cancelled' }
export function Bills() {
  const [text, setText] = useState(''), q = useSettled(text), [show, setShow] = useState<'due' | 'draft' | 'paid'>('due'), by = q ? '' : show === 'due' ? '&unpaid=true' : `&status=${show === 'draft' ? 'Draft' : 'Paid'}`, { data, error, reload } = useApi<List<Invoice>>(`/invoices?limit=60&q=${encodeURIComponent(q)}${by}`, 60)
  return (
    <Page title="Bills" back="/more">
      <Search label="Bill, order or customer" value={text} onValue={setText} />
      {!q && <Tabs label="Show" options={[{ value: 'due', label: 'To pay' }, { value: 'draft', label: 'Not issued' }, { value: 'paid', label: 'Paid' }]} value={show} onValue={setShow} />}
      {!data ? <Loading error={error} retry={reload} /> : data.rows.length ? <Rows>{data.rows.map((v) => <Row key={v.id} to={`/bills/${v.id}`} title={v.customerName} note={<span className="tnum">{[v.code, v.orders?.map((o) => o.code).join(', ')].filter(Boolean).join(' · ')}</span>} end={<span className="text-right"><span className="tnum block font-semibold">{inr(v.due || v.total)}</span><Badge tone={TONE[v.status]}>{TEXT[v.status]}</Badge></span>} />)}</Rows> : <Empty icon={ReceiptText} title="No bills here">{!q && show === 'due' ? 'Everything is paid. New bills start under “Not issued” when an order is ready.' : undefined}</Empty>}
    </Page>
  )
}
export function Bill() {
  const { id } = useParams(), { data: v, error, reload } = useApi<InvoiceFull>(`/invoices/${id}`), can = useCan(), { attempt, say, busy } = useFeedback(), [sheet, setSheet] = useState<'issue' | 'pay' | null>(null)
  if (!v) return <Page title="Bill" back="/bills"><Loading error={error} retry={reload} /></Page>
  const edit = can('Billing', 'edit')
  // The tab opens at once, because a browser blocks one that opens after a wait.
  const pdf = () => { const tab = window.open('', '_blank'); void attempt(async () => { try { const url = URL.createObjectURL(await callBlob(`/invoices/${v.id}/pdf`)); if (tab) tab.location.href = url; else location.href = url } catch (e) { tab?.close(); throw e } }) }
  return (
    <Page title={v.code ?? 'Bill, not issued'} back="/bills" action={<Badge tone={TONE[v.status]}>{TEXT[v.status]}</Badge>} foot={edit && (v.status === 'Draft' ? <Button onClick={() => setSheet('issue')}>Issue the bill</Button> : v.due > 0 && v.status !== 'Cancelled' && <Button onClick={() => setSheet('pay')}>Take payment</Button>)}>
      <Card title={v.customerName}>
        {v.lines.length > 0 && <Lines lines={v.lines} />}
        <dl className="mt-3 space-y-2 border-t pt-3">
          {v.tax && <><Fact label="Before tax">{inr(v.taxable)}</Fact><Fact label={`CGST ${v.tax.cgstRate}%`}>{inr(v.tax.cgst)}</Fact><Fact label={`SGST ${v.tax.sgstRate}%`}>{inr(v.tax.sgst)}</Fact></>}
          <Fact label="Total" strong>{inr(v.total)}</Fact>{v.paid > 0 && <Fact label="Received">{inr(v.paid)}</Fact>}{v.credited > 0 && <Fact label="Credited">{inr(v.credited)}</Fact>}{v.status !== 'Draft' && v.due > 0 && <Fact label="Still to pay" strong>{inr(v.due)}</Fact>}
        </dl>
      </Card>
      {v.status === 'Draft' && <Notice>Tax and the bill number are added when you issue it.</Notice>}
      {v.payments.length > 0 && <Card title="Payments"><ul className="space-y-3">{v.payments.map((p) => <li key={p.id} className="flex justify-between gap-3"><span>{p.splits.map((s) => s.method).join(' and ')}<span className="block text-sm text-ink-mute">{dayTime(p.receivedAt)}, {p.receivedBy}</span></span><span className="tnum font-semibold">{inr(p.amount)}</span></li>)}</ul></Card>}
      <Rows>
        {v.status !== 'Draft' && <Row icon={FileText} title="Open the PDF" onClick={pdf} />}
        {v.status !== 'Draft' && edit && <Row icon={Share2} title="Share with the customer" note="A link to see and pay the bill" onClick={() => void attempt(async () => { if (await share('invoices', v.id, `Bill ${v.code}`)) say('Link copied. Paste it in the chat with the customer.') })} />}
        {v.orders?.map((o) => <Row key={o.id} title={`Order ${o.code}`} to={`/orders/${o.id}`} />)}
      </Rows>
      {sheet === 'issue' && <Confirm title="Issue this bill?" yes="Issue" onClose={() => setSheet(null)} run={async () => { const ok = !busy && await attempt(() => save('POST', `/invoices/${v.id}/issue`), 'Bill issued.'); return ok }}>It gets its number and cannot be changed after that.</Confirm>}
      {sheet === 'pay' && <Pay v={v} onClose={() => setSheet(null)} />}
    </Page>
  )
}
/** One amount in most cases. A second row lets a customer pay part in cash and part by UPI. */
function Pay({ v, onClose }: { v: Invoice; onClose: () => void }) {
  const can = useCan(), { data: c } = useApi<Customer>(can('Customers') ? `/customers/${v.customerId}` : null), riders = useRiders(), { here, locations } = usePlaces(), [rows, setRows] = useState([{ method: 'Cash', value: String(v.due), ref: '' }]), [holder, setHolder] = useState('drawer'), [place, setPlace] = useState(''), [requestId] = useState(newId), { attempt, busy } = useFeedback()
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r))), sums = rows.map((r) => amount(r.value)), sum = total(sums.map((s) => s ?? 0)), needsRef = (m: string) => m !== 'Cash' && m !== 'Prepaid', cash = rows.some((r) => r.method === 'Cash'), prepaid = total(rows.map((r, i) => (r.method === 'Prepaid' ? sums[i] ?? 0 : 0)))
  const wrong = sums.some((s) => !s) ? 'Enter each amount.' : sum > v.due ? `Only ${inr(v.due)} is to pay.` : prepaid > (c?.prepaidBalance ?? 0) ? `The prepaid balance is ${inr(c?.prepaidBalance ?? 0)}.` : rows.some((r) => needsRef(r.method) && !r.ref.trim()) ? 'Enter the transaction reference.' : cash && holder === 'drawer' && !here && !place ? 'Choose the store that keeps the cash.' : ''
  const send = () => save('POST', `/invoices/${v.id}/payments`, { splits: rows.map((r, i) => ({ method: r.method, amount: sums[i], ref: r.ref.trim() })), locationId: here?.id ?? (place || null), riderId: cash && holder !== 'drawer' ? holder : null, requestId })
  return (
    <Sheet title="Take payment" onClose={onClose}><div className="space-y-5">
      <p className="tnum text-3xl font-bold">{inr(v.due)}</p>
      {rows.map((r, i) => (
        <div key={i} className="space-y-3 rounded-2xl bg-canvas p-3">
          <div className="flex items-end gap-2 *:flex-1"><Select label="Paid by" empty="Choose" value={r.method} onValue={(method) => set(i, { method: method || 'Cash', ref: '' })} options={METHODS.filter((m) => m !== 'Prepaid' || (v.kind === 'Retail' && !!c?.prepaidBalance)).map((m) => ({ value: m, label: m === 'Prepaid' ? `Prepaid (${inr(c!.prepaidBalance)})` : m }))} /><Input label="Amount" prefix="₹" inputMode="decimal" value={r.value} onValue={(value) => set(i, { value: value.replace(/[^\d.]/g, '') })} />{rows.length > 1 && <button type="button" aria-label="Remove this part" onClick={() => setRows(rows.filter((_, k) => k !== i))} className="grid size-12 max-w-12 place-items-center"><X className="size-5" aria-hidden /></button>}</div>
          {needsRef(r.method) && <Input label="Transaction reference" autoCapitalize="characters" value={r.ref} maxLength={100} onValue={(ref) => set(i, { ref })} help={r.method === 'UPI' ? 'The UTR number on the customer’s screen.' : undefined} />}
        </div>
      ))}
      {rows.length < 3 && <Button look="quiet" icon={Plus} className="-my-2 w-full" onClick={() => setRows([...rows, { method: 'UPI', value: v.due > sum ? String(total([v.due, -sum])) : '', ref: '' }])}>Part in another way</Button>}
      {cash && !here && <Select label="Store" value={place} onValue={setPlace} options={locations.map((l) => ({ value: l.id, label: l.name }))} />}
      {cash && riders.length > 0 && <Select label="Where is the cash?" empty="In our drawer" value={holder === 'drawer' ? '' : holder} onValue={(h) => setHolder(h || 'drawer')} options={riders.map((r) => ({ value: r.id, label: `${r.name} has it (rider)` }))} />}
      {wrong && <p className="text-sm font-medium text-ink-soft">{wrong}</p>}
      <Button className="w-full" busy={busy} disabled={!!wrong} onClick={async () => { if (await attempt(send, 'Payment saved.')) onClose() }}>I have received {inr(sum)}</Button>
    </div></Sheet>
  )
}
