import { Download, ReceiptIndianRupee, Shirt } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Badge, Button, Card, Empty, Fact, Hero, Loading, Notice, Page, Row, Rows, useFeedback } from '@/components/ui'
import { callBlob, refresh, useApi } from '@/lib/api'
import { date, inr } from '@/lib/format'
import { payInvoice, type Outcome } from '@/lib/pay'
import type { About, Invoice, List } from '@/lib/types'

const LIST = '/customer/invoices?limit=200'
const late = (v: Invoice) => v.due > 0 && !!v.dueAt && Date.parse(v.dueAt) < Date.now() - 86_400_000
const Status = ({ v }: { v: Invoice }) => <Badge tone={v.due <= 0 ? 'green' : late(v) ? 'red' : 'amber'}>{v.due <= 0 ? 'Paid' : late(v) ? 'Overdue' : v.status === 'Part paid' ? 'Part paid' : 'To pay'}</Badge>
export function Bills() {
  const { data, error, reload } = useApi<List<Invoice>>(LIST), rows = data?.rows ?? [], due = rows.filter((v) => v.due > 0), paid = rows.filter((v) => v.due <= 0)
  const list = (v: Invoice) => <Row key={v.id} icon={ReceiptIndianRupee} to={`/bills/${v.id}`} title={v.code} note={<>{v.orders.length === 1 ? v.orders[0]!.code : `${v.orders.length} orders`}<span className="block">{date(v.issuedAt)}</span></>} end={<span className="text-right"><span className="tnum block font-bold">{inr(v.due > 0 ? v.due : v.total)}</span><Status v={v} /></span>} />
  const hero = due.length > 0 ? <Hero label="To pay" value={inr(due.reduce((n, v) => n + v.due, 0))}><p className="mt-1 text-sm text-brand-200">{due.length === 1 ? 'One bill' : `${due.length} bills`}</p></Hero> : undefined
  return (
    <Page title="Bills" hero={hero}>
      {!data ? <Loading error={error} retry={reload} /> : !rows.length ? <Empty icon={ReceiptIndianRupee} title="No bills yet">Your bill comes when your clothes are ready.</Empty> : <>
        {due.length > 0 && <Rows>{due.map(list)}</Rows>}
        {paid.length > 0 && <section><h2 className="mb-3 text-lg font-bold">Paid</h2><Rows>{paid.map(list)}</Rows></section>}
      </>}
    </Page>
  )
}
export function Bill() {
  const { id } = useParams(), { data, error, reload } = useApi<List<Invoice>>(LIST), { data: about } = useApi<About>('/customer/about'), { attempt, busy } = useFeedback(), [state, setState] = useState<Outcome | 'Checking' | null>(null), v = data?.rows.find((x) => x.id === id)
  if (!v) return <Page title="Bill" back="/bills">{data ? <Empty icon={ReceiptIndianRupee} title="Bill not found" action={<Button look="plain" to="/bills">See all bills</Button>} /> : <Loading error={error} retry={reload} />}</Page>
  const pay = () => attempt(async () => { setState(null); setState(await payInvoice(v.id, () => setState('Checking'))); refresh() })
  const file = () => attempt(async () => { const url = URL.createObjectURL(await callBlob(`/customer/invoices/${v.id}/pdf`)), a = document.createElement('a'); a.href = url; a.download = `${v.code}.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000) })
  const canPay = v.due > 0 && about?.onlinePayments && !['Waiting', 'Paid', 'To check'].includes(state ?? '')
  return (
    <Page title={`Bill ${v.code}`} back="/bills" hero={<div className="flex items-end justify-between gap-3"><Hero label={v.due > 0 ? (v.dueAt ? `Due by ${date(v.dueAt)}` : 'To pay') : 'Paid in full'} value={inr(v.due > 0 ? v.due : v.total)} /><Status v={v} /></div>} foot={canPay ? <Button look="fresh" busy={busy} onClick={pay}>{state === 'Checking' ? 'Checking the payment…' : `Pay ${inr(v.due)}`}</Button> : undefined}>
      {state === 'Paid' && <Notice tone="green">Payment received. Thank you.</Notice>}
      {state === 'To check' && <Notice tone="amber">We received your payment, but this bill was already paid. Our team will contact you about it.</Notice>}
      {state === 'Waiting' && <Notice tone="amber">Your payment is being checked. This can take a few minutes. Please do not pay again.</Notice>}
      <Card title={`Issued ${date(v.issuedAt)}`}><dl className="space-y-2.5">
        {v.orders.map((o) => <Fact key={o.id} label={o.code}>{inr(o.amount)}</Fact>)}
        {(() => { const tax = Math.round((v.total - v.orders.reduce((n, o) => n + o.amount, 0)) * 100) / 100; return tax > 0 && <Fact label="Tax">{inr(tax)}</Fact> })()}
        <div className="border-t pt-2.5"><Fact label="Total" strong>{inr(v.total)}</Fact></div>
        {v.credited > 0 && <Fact label="Taken off">−{inr(v.credited)}</Fact>}<Fact label="Paid">{inr(Math.max(0, Math.round((v.total - v.credited - v.due) * 100) / 100))}</Fact>
        {v.due > 0 && <Fact label={v.dueAt ? `Due by ${date(v.dueAt)}` : 'Due'} strong>{inr(v.due)}</Fact>}
      </dl></Card>
      {v.due > 0 && about && !about.onlinePayments && <Notice>Pay by cash, UPI or card at the store, or to the rider when your order is delivered.</Notice>}
      <Rows>{v.orders.map((o) => <Row key={o.id} icon={Shirt} title={`Order ${o.code}`} to={`/orders/${o.id}`} />)}</Rows>
      <Button look="plain" icon={Download} className="w-full" onClick={file}>Download PDF</Button>
    </Page>
  )
}
