/** The two pages a customer opens from a message, without signing in. */
import { CheckCircle2, Download } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import logo from '@/assets/logo-mark.svg'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { Button, Card, EmptyState, Field, Input, Notice, Spinner } from '@/components/ui/primitives'
import { StatusBadge } from '@/components/ui/status'
import { RuleError, callOpen, downloadOpen } from '@/services/api'
import { date, inr } from '@/utils/format'

interface Support { brand: string; phone: string }
interface Quote { code: string; orderCode: string; status: string; total: number; changeReason: string; customerName: string; lines: { garment: string; service: string; qty: number; amount: number | null }[]; support: Support }
interface Bill { code: string; status: string; issuedAt: string; dueAt: string | null; taxable: number; tax: { cgstRate: number; sgstRate: number; cgst: number; sgst: number } | null; total: number; paid: number; credited: number; due: number; buyer: string; orders: { code: string; amount: number }[]; canPay: boolean; support: Support }
interface Checkout { keyId: string; orderId: string; amount: number; currency: string; description: string; prefill: { name: string; contact: string; email: string } }
interface Paid { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
declare global { interface Window { Razorpay?: new (o: object) => { open: () => void } } }

function useOpen<T>(path: string) {
  const [data, set] = useState<T | null>(null), [error, setError] = useState('')
  const load = useCallback(() => callOpen<T>('GET', path).then((v) => { set(v); setError('') }, (e: Error) => setError(e.message)), [path])
  useEffect(() => { void load() }, [load])
  return { data, set, error, load }
}
function Frame({ title, support, children }: { title: string; support?: Support; children: ReactNode }) {
  useEffect(() => { document.title = title ? `${title} · Washinton` : 'Washinton' }, [title])
  return (
    <main className="mx-auto min-h-dvh max-w-lg px-4 py-6">
      <header className="mb-5 flex items-center gap-3"><img src={logo} alt="" className="size-10 rounded-xl" /><span className="text-lg font-bold tracking-tight">{support?.brand ?? 'Washinton'}</span></header>
      {title && <h1 className="mb-4 text-2xl font-semibold tracking-tight">{title}</h1>}
      <div className="space-y-4">{children}</div>
      {support?.phone && <p className="mt-6 text-[13px] text-ink-mute">Questions? Call <a className="font-medium text-brand-700" href={`tel:${support.phone.replace(/[^\d+]/g, '')}`}>{support.phone}</a>.</p>}
    </main>
  )
}
const Waiting = ({ error, retry }: { error: string; retry: () => void }) => <Frame title="">{error ? <Card><EmptyState title="This page could not open" action={<Button onClick={retry}>Try again</Button>}>{error}</EmptyState></Card> : <div className="grid place-items-center py-20"><Spinner /></div>}</Frame>
const Row = ({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) => <div className={`flex justify-between gap-4 ${strong ? 'border-t pt-2 text-base font-semibold' : ''}`}><dt className={strong ? '' : 'text-ink-mute'}>{label}</dt><dd className="tnum">{children}</dd></div>

export function CustomerQuotation() {
  const { token = '' } = useParams(), path = `/public/quotations/${encodeURIComponent(token)}`, { data: q, set, error, load } = useOpen<Quote>(path), { attempt } = useFeedback(), [reject, setReject] = useState(false), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  if (!q) return <Waiting error={error} retry={load} />
  const decide = async (approved: boolean) => {
    setBusy(true)
    const ok = await attempt(async () => set(await callOpen<Quote>('POST', path, { approved, note })))
    setBusy(false); setReject(false)
    // It may have been decided or replaced meanwhile.
    if (!ok) void load()
  }
  return (
    <Frame title="Your quotation" support={q.support}>
      <Card title={`Order ${q.orderCode}`} description={`For ${q.customerName}`}>
        {q.changeReason && <Notice tone="warning" className="mb-4">What changed: {q.changeReason}</Notice>}
        <ul className="divide-y">{q.lines.map((l, i) => <li key={i} className="flex justify-between gap-4 py-2"><span>{l.garment}<span className="text-ink-mute">, {l.service}</span></span><span className="tnum text-right">{l.amount === null ? l.qty : <>{inr(l.amount)}<span className="block text-xs text-ink-mute">× {l.qty}</span></>}</span></li>)}</ul>
        <dl className="mt-2"><Row label="Total before tax" strong>{inr(q.total)}</Row></dl>
      </Card>
      {q.status === 'Sent' && <><p className="text-ink-soft">We start only after you approve.</p><div className="grid grid-cols-2 gap-3"><Button disabled={busy} onClick={() => setReject(true)}>Reject</Button><Button variant="primary" disabled={busy} onClick={() => decide(true)}>Approve {inr(q.total)}</Button></div></>}
      {q.status === 'Approved' && <Notice tone="success">This quotation is approved. We are working on your order.</Notice>}
      {q.status === 'Rejected' && <Notice>This quotation was rejected. Your garments will be returned without being processed.</Notice>}
      {!['Sent', 'Approved', 'Rejected'].includes(q.status) && <Notice tone="warning">This quotation was replaced. Please open the link in our newest message.</Notice>}
      {reject && <Modal size="sm" title="Reject this quotation?" onClose={() => setReject(false)} footer={<><Button onClick={() => setReject(false)}>Go back</Button><Button variant="danger" disabled={busy} onClick={() => decide(false)}>Reject and return</Button></>}><p className="mb-4 text-ink-soft">Your garments will be returned without being processed.</p><Field label="Reason (optional)" htmlFor="why"><Input id="why" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field></Modal>}
    </Frame>
  )
}

/** Razorpay's own checkout. Card details are typed there and never reach Washinton. */
const checkout = () => new Promise<void>((done, fail) => {
  if (window.Razorpay) return done()
  const s = document.createElement('script')
  s.src = 'https://checkout.razorpay.com/v1/checkout.js'
  s.onload = () => done(); s.onerror = () => { s.remove(); fail(new RuleError('The payment page could not open. Check the connection and try again.')) }
  document.head.append(s)
})
export function CustomerInvoice() {
  const { token = '' } = useParams(), path = `/public/invoices/${encodeURIComponent(token)}`, { data: v, error, load } = useOpen<Bill>(path), { attempt } = useFeedback(), [state, setState] = useState<'' | 'Opening' | 'Checking' | 'Paid' | 'To check' | 'Waiting'>('')
  if (!v) return <Waiting error={error} retry={load} />
  const pay = async () => {
    setState('Opening')
    const ok = await attempt(async () => {
      const [c] = await Promise.all([callOpen<Checkout>('POST', `${path}/pay`), checkout()])
      new window.Razorpay!({
        key: c.keyId, order_id: c.orderId, amount: c.amount, currency: c.currency, name: v.support.brand, description: c.description, prefill: c.prefill, theme: { color: '#1f5fae' },
        modal: { ondismiss: () => setState('') },
        handler: async (r: Paid) => {
          setState('Checking')
          const status = await callOpen<{ status: 'Paid' | 'To check' | 'Waiting' }>('POST', '/payments/online/confirm', { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }).then((x) => x.status, () => 'Waiting' as const)
          await load(); setState(status)
        },
      }).open()
    })
    if (!ok) setState('')
  }
  return (
    <Frame title={`Invoice ${v.code}`} support={v.support}>
      {state === 'Paid' && <Notice tone="success">Payment received. Thank you.</Notice>}
      {state === 'To check' && <Notice tone="warning">We received your payment, but this invoice was already paid. Our team will contact you about it.</Notice>}
      {state === 'Waiting' && <Notice tone="warning">Your payment is being checked. This can take a few minutes. Please do not pay again.</Notice>}
      <Card title={v.buyer} description={`Issued ${date(v.issuedAt)}`} actions={<StatusBadge status={v.status} />}>
        <dl className="space-y-2">{v.orders.map((o) => <Row key={o.code} label={`Order ${o.code}`}>{inr(o.amount)}</Row>)}{v.tax && <><Row label={`CGST ${v.tax.cgstRate}%`}>{inr(v.tax.cgst)}</Row><Row label={`SGST ${v.tax.sgstRate}%`}>{inr(v.tax.sgst)}</Row></>}<Row label="Total" strong>{inr(v.total)}</Row>{v.credited > 0 && <Row label="Credit notes">{inr(-v.credited)}</Row>}<Row label="Paid">{inr(v.paid)}</Row><Row label="Balance due" strong>{inr(v.due)}</Row></dl>
      </Card>
      <div className="flex flex-wrap gap-3">
        {v.canPay && !['Waiting', 'Paid', 'To check'].includes(state) && <Button variant="primary" className="flex-1" disabled={state !== ''} onClick={pay}>{state === 'Opening' ? 'Opening…' : state === 'Checking' ? 'Checking…' : `Pay ${inr(v.due)}`}</Button>}
        <Button icon={Download} className="flex-1" onClick={() => attempt(() => downloadOpen(`${path}/pdf`, `${v.code}.pdf`))}>Download PDF</Button>
      </div>
      {v.due <= 0 ? <p className="flex items-center gap-1.5 text-emerald-700"><CheckCircle2 className="size-4" aria-hidden />Nothing is due.</p> : !v.canPay && <p className="text-[13px] text-ink-mute">Pay by cash, UPI or card at the store, or when your order is delivered.</p>}
    </Frame>
  )
}
