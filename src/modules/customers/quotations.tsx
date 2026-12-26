import { useSession } from '@/services/session'
import { Link2, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { DataTable } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, OrderLink } from '@/components/domain/domain'
import { Drawer, Modal, useFeedback } from '@/components/ui/overlay'
import { Button, Card, DescriptionList, EmptyState, Field, IconButton, Input, Notice, Select } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { copyCustomerLink } from '@/services/api'
import { decideQuotation, saveQuotation, sendQuotation } from '@/services/customers.service'
import type { ApprovalChannel, Order, Quotation, QuotationLine } from '@/types'
import { ago, dateTime, inr } from '@/utils/format'
import { GARMENT_OPTIONS, SERVICE_OPTIONS } from '@/utils/catalogue'
import { groupBy, sum } from '@/utils/metrics'

/** Staff enter amounts. Nothing is priced automatically because the approved price list is not supplied yet. */
export function QuotationEditor({ order, onClose }: { order?: Order; onClose: () => void }) {
  const orders = useScoped('orders'), garments = useCollection('garments'), quotes = useCollection('quotations'), customer = useLookup('customers'), { attempt } = useFeedback()
  const eligible = orders.filter((o) => ['Inspection', 'Awaiting Approval'].includes(o.stage) && garments.some((g) => g.orderId === o.id) && garments.filter((g) => g.orderId === o.id).every((g) => g.inspected) && !quotes.some((q) => q.orderId === o.id && q.status === 'Approved'))
  const [orderId, setOrderId] = useState(order?.id ?? eligible[0]?.id ?? '')
  const linesFor = (id: string): QuotationLine[] => {
    const prior = quotes.filter((q) => q.orderId === id).sort((a, b) => b.version - a.version)[0]
    if (prior) return prior.lines.map((l) => ({ ...l }))
    return [...groupBy(garments.filter((g) => g.orderId === id && g.stage !== 'Held'), (g) => `${g.type}|${g.service}`)].map(([k, list]) => ({ garment: k.split('|')[0], service: k.split('|')[1], qty: list.length, amount: 0 }))
  }
  const [lines, setLines] = useState<QuotationLine[]>(() => linesFor(orderId)), [reason, setReason] = useState('')
  const set = (i: number, patch: Partial<QuotationLine>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)))
  const revision = quotes.some((q) => q.orderId === orderId), valid = orderId && lines.length > 0 && lines.every((l) => l.garment && l.service && l.qty > 0 && l.amount > 0) && (!revision || reason.trim())
  const count = garments.filter((g) => g.orderId === orderId && g.stage !== 'Held').length
  return (
    <Modal size="lg" title={revision ? 'Revise quotation' : 'Prepare quotation'} subtitle="Saved as a new version. Earlier versions are kept." onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!valid} onClick={async () => { if (await attempt(() => saveQuotation(orders.find((o) => o.id === orderId)!, lines, reason), 'Draft quotation saved.')) onClose() }}>Save draft</Button></>}>
      {eligible.length || order ? (
        <div className="space-y-4">
          <Field label="Order" htmlFor="q-order"><Select id="q-order" value={orderId} disabled={!!order} onChange={(e) => { setOrderId(e.target.value); setLines(linesFor(e.target.value)) }} options={(order ? [order] : eligible).map((o) => ({ value: o.id, label: `${o.code}, ${customer(o.customerId)?.name}` }))} /></Field>
          <Notice>Enter amounts from the approved price list for this city. The total must match the {count} inspected garments.</Notice>
          <div className="space-y-2">{lines.map((l, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border p-2.5 sm:grid-cols-[1fr_1fr_5rem_8rem_auto] sm:border-0 sm:p-0">
              <Select aria-label="Garment" value={l.garment} onChange={(e) => set(i, { garment: e.target.value })} options={[...new Set([l.garment, ...GARMENT_OPTIONS])].filter(Boolean)} /><Select aria-label="Service" value={l.service} onChange={(e) => set(i, { service: e.target.value })} options={SERVICE_OPTIONS} />
              <Input aria-label="Quantity" type="number" min={1} value={l.qty || ''} onChange={(e) => set(i, { qty: Number(e.target.value) })} /><Input aria-label="Amount in rupees" type="number" min={0} placeholder="Amount ₹" value={l.amount || ''} onChange={(e) => set(i, { amount: Number(e.target.value) })} /><IconButton icon={Trash2} label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))} />
            </div>
          ))}</div>
          <div className="flex items-center justify-between"><Button size="sm" icon={Plus} onClick={() => setLines([...lines, { garment: GARMENT_OPTIONS[0], service: SERVICE_OPTIONS[0], qty: 1, amount: 0 }])}>Add line</Button><p className="tnum text-base font-semibold">Total {inr(sum(lines, (l) => l.amount))}</p></div>
          {sum(lines, (l) => l.qty) !== count && <p className="text-[13px] text-amber-800">Lines cover {sum(lines, (l) => l.qty)} of {count} garments.</p>}
          {revision && <Field label="Reason for the change" required htmlFor="q-reason" help="The customer must approve changed pricing or added services."><Input id="q-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        </div>
      ) : <EmptyState title="No order is ready to quote">Finish inspecting every garment in an order first.</EmptyState>}
    </Modal>
  )
}

const Lines = ({ q, customerView }: { q: Quotation; customerView?: boolean }) => <div><ul className="divide-y">{q.lines.map((l, i) => <li key={i} className="flex justify-between gap-4 py-2 first:pt-0"><span>{l.qty} × {l.garment}<span className="block text-xs text-ink-mute">{l.service}</span></span>{!customerView && <span className="tnum">{inr(l.amount)}</span>}</li>)}</ul><p className="tnum flex justify-between border-t pt-2.5 text-base font-semibold"><span>Total</span><span>{inr(q.total)}</span></p></div>

export function DecisionDialog({ q, approve, onClose }: { q: Quotation; approve: boolean; onClose: () => void }) {
  return <FormDialog as="modal" size="sm" columns={1} title={approve ? 'Record approval' : 'Record rejection'} subtitle={`${q.code}, ${inr(q.total)}`} fields={[{ name: 'channel', label: 'How the customer replied', type: 'select', required: true, options: ['Customer PWA', 'Secure WhatsApp link', 'Customer Care (verbal)'], help: (v) => (v.channel === 'Customer Care (verbal)' ? 'Your name is recorded with this approval.' : undefined) }, ...(approve ? [] : [{ name: 'note', label: 'Reason', type: 'textarea' as const, required: true, help: 'All garments return unprocessed. Washinton bears the return cost, so record it as an expense.' }])]} submitLabel={approve ? 'Approve this version' : 'Reject quotation'} success={approve ? 'Approval recorded. QR labels can now be issued.' : 'Rejection recorded. Arrange the return.'} onClose={onClose} onSubmit={(v) => decideQuotation(q, approve, v.channel as ApprovalChannel, v.note)} />
}
function QuotationDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useCollection('quotations').find((x) => x.id === id)!, order = useLookup('orders')(q.orderId), can = useCan(), { attempt } = useFeedback(), { whatsappConnected: whatsapp } = useSession()
  const [edit, setEdit] = useState(false), [decide, setDecide] = useState<boolean | null>(null)
  const open = order && ['Inspection', 'Awaiting Approval'].includes(order.stage) && ['Draft', 'Sent'].includes(q.status)
  return (
    <Drawer title="Quotation" subtitle={<span className="flex items-center gap-2"><TagId muted>{q.code}</TagId><StatusBadge status={q.status} /></span>} onClose={onClose} footer={open && can('Quotations', 'edit') && <>{q.status === 'Sent' && <Button icon={Link2} onClick={() => attempt(() => copyCustomerLink('quotations', q.id), 'Link copied. The customer can approve or reject on it.')}>Copy link</Button>}<Button onClick={() => setEdit(true)}>Revise</Button>{q.status === 'Draft' ? <Button variant="primary" onClick={() => attempt(() => sendQuotation(q.id), whatsapp ? 'Quotation sent.' : 'Marked as sent. WhatsApp is not connected, so copy the link and send it yourself, or call the customer.')}>Send to customer</Button> : <><Button variant="danger" onClick={() => setDecide(false)}>Reject</Button><Button variant="primary" onClick={() => setDecide(true)}>Record approval</Button></>}</>}>
      <DescriptionList items={[['Order', <OrderLink key="o" id={q.orderId} />], ['Customer', <CustomerName key="c" id={q.customerId} />], ['Version', String(q.version)], ['Created', dateTime(q.createdAt)], ['Rider estimate', q.riderEstimate ? `${inr(q.riderEstimate)} (provisional)` : 'None'], ['Decision', q.decidedAt ? `${dateTime(q.decidedAt)}, ${q.channel}` : 'Waiting'], ...(q.recordedBy ? [['Recorded by', q.recordedBy] as [string, string]] : [])]} />
      {q.changeReason && <Notice tone="warning">{q.changeReason}</Notice>}<Lines q={q} />
      {edit && order && <QuotationEditor order={order} onClose={() => { setEdit(false); onClose() }} />}{decide !== null && <DecisionDialog q={q} approve={decide} onClose={() => setDecide(null)} />}
    </Drawer>
  )
}

export function Quotations() {
  const rows = useScoped('quotations'), order = useLookup('orders'), customer = useLookup('customers'), can = useCan(), [open, setOpen] = useState<string | null>(null), [add, setAdd] = useState(false)
  return (
    <Page actions={can('Quotations', 'create') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Prepare quotation</Button>}>
      <Stats items={[{ label: 'Drafts', value: rows.filter((q) => q.status === 'Draft').length }, { label: 'Waiting for customer', value: rows.filter((q) => q.status === 'Sent').length, to: '/quotations/approval' }, { label: 'Approved', value: rows.filter((q) => q.status === 'Approved').length }, { label: 'Rejected', value: rows.filter((q) => q.status === 'Rejected').length }]} />
      <DataTable rows={rows} searchText={(q) => `${q.code} ${order(q.orderId)?.code} ${customer(q.customerId)?.name}`} searchPlaceholder="Quotation, order or customer" dateOf={(q) => q.createdAt} filters={[{ key: 's', label: 'Status', options: ['Draft', 'Sent', 'Approved', 'Rejected', 'Superseded'], match: (q, v) => q.status === v }]} exportAs={{ name: 'Quotations', module: 'Quotations' }} onRowClick={(q) => setOpen(q.id)} columns={[{ key: 'code', header: 'Quotation', cell: (q) => <TagId muted>{q.code}</TagId>, sort: (q) => q.code, mobile: 'title' }, { key: 'o', header: 'Order', cell: (q) => <OrderLink id={q.orderId} /> }, { key: 'c', header: 'Customer', cell: (q) => <CustomerName id={q.customerId} /> }, { key: 'v', header: 'Version', align: 'right', cell: (q) => q.version }, { key: 't', header: 'Total', align: 'right', cell: (q) => inr(q.total), sort: (q) => q.total }, { key: 'ch', header: 'Approved through', cell: (q) => q.channel ?? '—' }, { key: 's', header: 'Status', cell: (q) => <StatusBadge status={q.status} />, mobile: 'status' }, { key: 'at', header: 'Created', cell: (q) => dateTime(q.createdAt), sort: (q) => q.createdAt }]} />
      {open && <QuotationDrawer id={open} onClose={() => setOpen(null)} />}{add && <QuotationEditor onClose={() => setAdd(false)} />}
    </Page>
  )
}

export function QuotationApproval() {
  const rows = useScoped('quotations').filter((q) => q.status === 'Sent'), can = useCan(), customer = useLookup('customers'), [selected, setSelected] = useState(rows[0]?.id), [decide, setDecide] = useState<{ q: Quotation; approve: boolean } | null>(null)
  const q = rows.find((x) => x.id === selected) ?? rows[0]
  return (
    <Page>
      {!q ? <Card><EmptyState title="No quotation is waiting">Sent quotations appear here until the customer replies.</EmptyState></Card> : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
          <Card title="Waiting for a reply" flush><ul className="border-t">{rows.map((x) => <li key={x.id} className="border-b last:border-0"><button type="button" aria-current={x.id === q.id} onClick={() => setSelected(x.id)} className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left ${x.id === q.id ? 'bg-brand-50' : 'hover:bg-canvas'}`}><span><span className="block font-medium">{customer(x.customerId)?.name}</span><span className="text-[13px] text-ink-mute">{x.code}, sent {ago(x.createdAt).toLowerCase()}</span></span><span className="tnum font-semibold">{inr(x.total)}</span></button></li>)}</ul></Card>
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Card title="Staff view" description={`Version ${q.version}`} actions={<OrderLink id={q.orderId} />}><Lines q={q} />{q.riderEstimate !== null && <p className="tnum mt-3 flex justify-between text-[13px] text-ink-mute"><span>Rider’s provisional estimate</span><span>{inr(q.riderEstimate)} ({q.total >= q.riderEstimate ? '+' : '−'}{inr(Math.abs(q.total - q.riderEstimate))})</span></p>}{q.changeReason && <Notice tone="warning" className="mt-3">{q.changeReason}</Notice>}{can('Quotations', 'edit') && <div className="mt-5 flex flex-wrap gap-2"><Button variant="primary" onClick={() => setDecide({ q, approve: true })}>Record approval</Button><Button variant="danger" onClick={() => setDecide({ q, approve: false })}>Record rejection</Button></div>}</Card>
            <Card title="Customer view" description="No rates, surcharges or price list are shown"><div className="rounded-xl border-2 border-brand-100 bg-brand-50/40 p-4"><p className="text-xs text-ink-mute">Washinton</p><p className="mb-3 text-base font-semibold">Your quotation is ready</p><Lines q={q} customerView /><div className="mt-4 grid grid-cols-2 gap-2" aria-hidden><span className="rounded-lg border bg-white py-2 text-center font-medium">Reject</span><span className="rounded-lg bg-brand-700 py-2 text-center font-medium text-white">Approve</span></div><p className="mt-3 text-xs text-ink-mute">Processing starts only after you approve.</p></div></Card>
          </div>
        </div>
      )}
      {decide && <DecisionDialog {...decide} onClose={() => setDecide(null)} />}
    </Page>
  )
}
