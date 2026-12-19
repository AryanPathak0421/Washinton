import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ChartCard } from '@/components/charts/charts'
import { DateRangePicker } from '@/components/data/DateRangePicker'
import { DataTable, type Column } from '@/components/data/DataTable'
import { EntityForm, FormDialog } from '@/components/data/EntityForm'
import { ExportButton } from '@/components/data/ExportButton'
import { Stats } from '@/components/data/Stats'
import { CustomerName, OrderLink, TwoLine } from '@/components/domain/domain'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { Button, Card, DescriptionList, EmptyState, IconButton, Input, Notice, Progress, Select } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, usePlaceName, useRecord, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { NotFound } from '@/pages/NotFound'
import { saveCompany } from '@/services/administration.service'
import { invoiceDue, invoiceTotal, issueInvoice, prepaidTxn, recordPayment, saveCreditTerms } from '@/services/operations.service'
import type { Customer, Invoice, PayMethod, Payment } from '@/types'
import { date, dateTime, inr, inrCompact, plural } from '@/utils/format'
import { groupBy, revenueOf, sum, trend } from '@/utils/metrics'
import { inRange, presetRange, rangeLabel } from '@/utils/range'

const live = (v: Invoice) => v.status !== 'Draft' && v.status !== 'Cancelled'
const daysLate = (v: Invoice) => Math.floor((Date.now() - new Date(v.dueAt).getTime()) / 86_400_000)

export function FinanceDashboard() {
  const orders = useScoped('orders'), payments = useScoped('payments'), invoices = useScoped('invoices'), expenses = useScoped('expenses').filter((e) => e.status === 'Approved'), refunds = useScoped('refunds'), customers = useCollection('customers'), suppliers = useCollection('suppliers'), [range, setRange] = useState(() => presetRange('30'))
  const pay = payments.filter((p) => inRange(p.receivedAt, range)), exp = expenses.filter((e) => inRange(e.raisedAt, range)), ord = orders.filter((o) => inRange(o.createdAt, range))
  const methods = [...groupBy(pay.flatMap((p) => p.splits), (s) => s.method)].map(([method, l]) => ({ method, amount: sum(l, (s) => s.amount) })).sort((a, b) => b.amount - a.amount)
  const cats = [...groupBy(exp, (e) => e.category)].map(([category, l]) => ({ category, amount: sum(l, (e) => e.amount) })).sort((a, b) => b.amount - a.amount)
  const income = trend(orders, (o) => o.createdAt, range, { revenue: revenueOf }), collected = trend(payments, (p) => p.receivedAt, range, { v: (g) => sum(g, (p) => p.amount) }), spent = trend(expenses, (e) => e.raisedAt, range, { v: (g) => sum(g, (e) => e.amount) })
  return (
    <Page actions={<><DateRangePicker value={range} onChange={setRange} allowAll={false} /><ExportButton name="Finance summary" module="Billing" rows={ord.length} filters={rangeLabel(range)} /></>}>
      <Stats items={[{ label: 'Order revenue', value: inr(revenueOf(ord)), hint: 'Approved orders' }, { label: 'Collections', value: inr(sum(pay, (p) => p.amount)), hint: 'Money received', to: '/finance/payments' }, { label: 'Expenses', value: inr(sum(exp, (e) => e.amount)), hint: 'Approved', to: '/finance/expenses' }, { label: 'Receivables', value: inr(sum(invoices.filter(live), invoiceDue)), hint: 'All open invoices', to: '/finance/receivables' }, { label: 'Prepaid liability', value: inr(sum(customers, (c) => c.prepaidBalance)), hint: 'Company-wide, unused balances', to: '/finance/prepaid' }, { label: 'Supplier payables', value: inr(sum(suppliers, (s) => s.payable)), hint: 'Company-wide', to: '/inventory/suppliers' }, { label: 'Refunds to decide', value: refunds.filter((r) => r.status === 'Awaiting Owner').length, hint: 'Owner approval', to: '/finance/refunds' }, { label: 'Draft invoices', value: invoices.filter((v) => v.status === 'Draft').length, hint: 'Not issued', to: '/finance/invoices' }]} />
      <ChartCard title="Revenue, collections and expenses" description={rangeLabel(range)} kind="area" data={income.map((d, i) => ({ ...d, collected: Number((collected[i] as Record<string, unknown>)?.v ?? 0), spent: Number((spent[i] as Record<string, unknown>)?.v ?? 0) }))} x="label" xLabel="Period" format={inr} tickFormat={inrCompact} series={[{ key: 'revenue', label: 'Order revenue', color: 'var(--chart-1)' }, { key: 'collected', label: 'Collections', color: 'var(--chart-3)' }, { key: 'spent', label: 'Expenses', color: 'var(--chart-2)' }]} height={280} />
      <div className="grid gap-5 lg:grid-cols-2"><ChartCard title="Collections by method" kind="rows" data={methods} x="method" xLabel="Method" format={inr} series={[{ key: 'amount', label: 'Collected', color: 'var(--chart-1)' }]} /><ChartCard title="Expenses by category" kind="rows" data={cats} x="category" xLabel="Category" format={inr} series={[{ key: 'amount', label: 'Spent', color: 'var(--chart-1)' }]} /></div>
    </Page>
  )
}

function useInvoiceColumns(): Column<Invoice>[] {
  const customer = useLookup('customers')
  return [{ key: 'c', header: 'Invoice', cell: (v) => <TagId muted>{v.code}</TagId>, sort: (v) => v.code, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (v) => <CustomerName id={v.customerId} link={false} />, sort: (v) => customer(v.customerId)?.name ?? '' }, { key: 'o', header: 'Order', cell: (v) => <OrderLink id={v.orderId} /> }, { key: 't', header: 'Total', align: 'right', cell: (v) => inr(invoiceTotal(v)), sort: invoiceTotal }, { key: 'd', header: 'Due', align: 'right', cell: (v) => (v.status === 'Draft' ? '—' : inr(invoiceDue(v))), sort: invoiceDue }, { key: 's', header: 'Status', cell: (v) => <StatusBadge status={v.status} />, mobile: 'status' }, { key: 'at', header: 'Date', cell: (v) => date(v.issuedAt), sort: (v) => v.issuedAt }]
}
export function Invoices() {
  const rows = useScoped('invoices'), columns = useInvoiceColumns(), customer = useLookup('customers'), navigate = useNavigate(), can = useCan(), { attempt } = useFeedback()
  return <Page><DataTable rows={rows} columns={columns} tabs={[{ value: 'open', label: 'Unpaid', match: (v) => ['Issued', 'Part paid'].includes(v.status) }, { value: 'draft', label: 'Draft', match: (v) => v.status === 'Draft' }, { value: 'paid', label: 'Paid', match: (v) => v.status === 'Paid' }, { value: 'all', label: 'All', match: () => true }]} searchText={(v) => `${v.code} ${customer(v.customerId)?.name}`} searchPlaceholder="Invoice or customer" dateOf={(v) => v.issuedAt} filters={[{ key: 't', label: 'Customer type', options: [{ value: 'Retail', label: 'Retail' }, { value: 'B2B', label: 'B2B' }], match: (v, x) => customer(v.customerId)?.type === x }]} exportAs={{ name: 'Invoices', module: 'Billing' }} onRowClick={(v) => navigate(`/finance/invoices/${v.id}`)} actions={can('Billing', 'edit') ? (v) => (v.status === 'Draft' ? [{ label: 'Issue', primary: true, onClick: () => attempt(() => issueInvoice(v), `${v.code} issued.`) }] : invoiceDue(v) > 0 ? [{ label: 'Take payment', onClick: () => navigate(`/finance/invoices/${v.id}`) }] : []) : undefined} /></Page>
}

const METHODS: PayMethod[] = ['Cash', 'UPI', 'Card', 'Online', 'Prepaid']
export function PaymentDialog({ v, onClose }: { v: Invoice; onClose: () => void }) {
  const customer = useLookup('customers')(v.customerId)!, due = invoiceDue(v), { attempt } = useFeedback(), [splits, setSplits] = useState<Payment['splits']>([{ method: 'Cash', amount: due, ref: '' }])
  const total = sum(splits, (s) => s.amount || 0), set = (i: number, p: Partial<Payment['splits'][0]>) => setSplits(splits.map((s, k) => (k === i ? { ...s, ...p } : s)))
  return (
    <Modal title="Take payment" subtitle={`${v.code}, ${inr(due)} due`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={total <= 0 || total > due} onClick={() => attempt(() => recordPayment(v, splits.filter((s) => s.amount > 0)), `${inr(total)} recorded.`) && onClose()}>Record {inr(total)}</Button></>}>
      <div className="space-y-3">{splits.map((s, i) => <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[9rem_8rem_1fr_auto]"><Select aria-label="Method" value={s.method} onChange={(e) => set(i, { method: e.target.value as PayMethod })} options={METHODS.filter((m) => m !== 'Prepaid' || customer.prepaidBalance > 0)} /><Input aria-label="Amount" type="number" min={0} value={s.amount || ''} onChange={(e) => set(i, { amount: Number(e.target.value) })} /><Input aria-label="Reference" placeholder={s.method === 'Cash' ? 'No reference needed' : s.method === 'Prepaid' ? `Balance ${inr(customer.prepaidBalance)}` : 'Transaction reference'} disabled={s.method === 'Cash' || s.method === 'Prepaid'} value={s.ref} onChange={(e) => set(i, { ref: e.target.value })} /><IconButton icon={Trash2} label="Remove" disabled={splits.length === 1} onClick={() => setSplits(splits.filter((_, k) => k !== i))} /></div>)}</div>
      <div className="mt-3 flex items-center justify-between"><Button size="sm" icon={Plus} onClick={() => setSplits([...splits, { method: 'UPI', amount: Math.max(0, due - total), ref: '' }])}>Split payment</Button><p className={`tnum ${total > due ? 'font-semibold text-red-700' : 'text-ink-soft'}`}>{total > due ? `${inr(total - due)} too much` : `${inr(due - total)} left after this`}</p></div>
      <Notice className="mt-4">{customer.type === 'Retail' ? 'Retail orders must be fully paid before garments are released.' : 'B2B follows agreed credit terms.'} Online payments are recorded by hand until the gateway is connected.</Notice>
    </Modal>
  )
}
export function InvoiceDetails() {
  const { id } = useParams(), v = useRecord('invoices', id), customer = useRecord('customers', v?.customerId), order = useRecord('orders', v?.orderId), company = useCollection('company')[0], payments = useCollection('payments').filter((p) => p.invoiceId === id), credits = useCollection('creditNotes').filter((c) => c.invoiceId === id), quote = useCollection('quotations').find((q) => q.orderId === v?.orderId && q.status === 'Approved'), place = usePlaceName(), can = useCan(), { attempt } = useFeedback(), [pay, setPay] = useState(false)
  if (!v || !customer) return <NotFound />
  const due = invoiceDue(v), row = (l: string, a: React.ReactNode, strong?: boolean) => <div className={`flex justify-between gap-6 ${strong ? 'border-t pt-2 text-base font-semibold' : ''}`}><dt className={strong ? '' : 'text-ink-mute'}>{l}</dt><dd className="tnum">{a}</dd></div>
  return (
    <Page title={`Invoice ${v.code}`} description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={v.status} />{order && <>For order <OrderLink id={order.id} /></>}</span>} actions={can('Billing', 'edit') && <>{v.status === 'Draft' && <Button variant="primary" onClick={() => attempt(() => issueInvoice(v), 'Invoice issued.')}>Issue invoice</Button>}{live(v) && due > 0 && <Button variant="primary" onClick={() => setPay(true)}>Take payment</Button>}<ExportButton name="Invoice" module="Billing" rows={1} filters={v.code} /></>}>
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="flex flex-wrap justify-between gap-6 border-b pb-5"><div><p className="text-lg font-bold text-brand-900">{company.brandName}</p><p className="max-w-64 text-[13px] text-ink-mute">{company.address}</p><p className="mt-1 text-[13px]">GSTIN: {company.gstin || <span className="text-amber-800">not entered in company settings</span>}</p></div><div className="sm:text-right"><p className="font-mono">{v.code}</p><p className="text-[13px] text-ink-mute">Issued {v.status === 'Draft' ? 'when confirmed' : date(v.issuedAt)}</p><p className="text-[13px] text-ink-mute">Due {v.status === 'Draft' ? '—' : date(v.dueAt)}</p></div></div>
          <div className="py-5"><DescriptionList columns={3} items={[['Billed to', <CustomerName key="c" id={customer.id} />], ['Mobile', customer.mobile], ['GSTIN', customer.b2b?.gstin ?? 'Unregistered'], ['Supply from', place(v.locationId)], ['Place of supply', company.registeredState], ['Terms', customer.b2b ? `${customer.b2b.paymentTermsDays} days` : 'Before release']]} /></div>
          <table className="w-full text-left"><thead><tr className="border-y bg-canvas/70 text-xs text-ink-mute"><th className="px-2 py-2 font-medium">Description</th><th className="px-2 py-2 text-right font-medium">Qty</th><th className="px-2 py-2 text-right font-medium">Taxable value</th></tr></thead><tbody>{(quote?.lines ?? [{ garment: order?.services.join(', ') ?? 'Laundry services', service: '', qty: order?.garmentCount ?? 1, amount: v.taxable }]).map((l, i) => <tr key={i} className="border-b"><td className="px-2 py-2">{l.garment}{l.service && <span className="text-ink-mute">, {l.service}</span>}</td><td className="tnum px-2 text-right">{l.qty}</td><td className="tnum px-2 text-right">{inr(l.amount)}</td></tr>)}</tbody></table>
          <dl className="mt-4 ml-auto max-w-xs space-y-2">{row('Taxable value', inr(v.taxable))}{row(v.tax ? `CGST ${v.tax.cgstRate}%` : 'CGST', v.tax ? inr(v.tax.cgst) : 'Rate not set')}{row(v.tax ? `SGST ${v.tax.sgstRate}%` : 'SGST', v.tax ? inr(v.tax.sgst) : 'Rate not set')}{row('Total', inr(invoiceTotal(v)), true)}{row('Paid', inr(v.paid))}{row('Balance due', v.status === 'Draft' ? '—' : inr(due))}</dl>
          {!v.tax && <Notice tone="warning" className="mt-5">{v.status === 'Draft' ? 'No GST rate is approved yet. Issue now without a tax split, or set the confirmed rates under GST billing first.' : 'Issued while no GST rate was configured. Issued invoices are not rewritten, so corrections need a credit note.'}</Notice>}
        </Card>
        <div className="space-y-5"><Card title="Payments">{payments.length ? <ul className="divide-y">{payments.map((p) => <li key={p.id} className="flex justify-between gap-3 py-2.5 first:pt-0"><TwoLine top={p.splits.map((s) => s.method).join(' + ')} bottom={`${p.code}, ${dateTime(p.receivedAt)}`} /><span className="tnum font-semibold">{inr(p.amount)}</span></li>)}</ul> : <EmptyState title="No payments yet" />}</Card><Card title="Credit notes">{credits.length ? <ul className="divide-y">{credits.map((c) => <li key={c.id} className="flex justify-between gap-3 py-2.5 first:pt-0"><TwoLine top={c.code} bottom={c.reason} /><span className="tnum">{inr(c.amount)}</span></li>)}</ul> : <p className="text-ink-mute">None issued.</p>}</Card></div>
      </div>
      {pay && <PaymentDialog v={v} onClose={() => setPay(false)} />}
    </Page>
  )
}
export function GstBilling() {
  const company = useCollection('company')[0], rows = useScoped('invoices').filter(live), columns = useInvoiceColumns(), can = useCan(), navigate = useNavigate(), { toast } = useFeedback(), set = company.cgstRate !== null && company.sgstRate !== null
  return (
    <Page>
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="GST rates" description="Applied to invoices issued from now on. Issued invoices keep their own snapshot.">
          {!set && <Notice tone="warning" className="mb-4">No rate is set. Tax classification and rates must be confirmed by the business and its tax adviser.</Notice>}
          <EntityForm key={`${company.cgstRate}`} defaults={{ cgstRate: company.cgstRate ?? '', sgstRate: company.sgstRate ?? '', confirmed: false }} fields={[{ name: 'cgstRate', label: 'CGST (%)', type: 'number', min: 0, max: 50, required: true, placeholder: 'Not set', disabled: !can('Company settings', 'edit') }, { name: 'sgstRate', label: 'SGST (%)', type: 'number', min: 0, max: 50, required: true, placeholder: 'Not set', disabled: !can('Company settings', 'edit') }, { name: 'confirmed', label: 'Our tax adviser confirmed these rates', type: 'checkbox', required: true, wide: true, disabled: !can('Company settings', 'edit') }]} onSubmit={(v) => { if (!v.confirmed) { toast('Confirm the rates with your tax adviser first.', 'error'); return } saveCompany({ cgstRate: v.cgstRate, sgstRate: v.sgstRate }, 'GST rates'); toast('GST rates saved for future invoices.') }}>{can('Company settings', 'edit') && <div className="flex justify-end"><Button type="submit" variant="primary">Save rates</Button></div>}</EntityForm>
        </Card>
        <Card title="Registration"><DescriptionList columns={1} items={[['Legal name', company.legalName], ['GSTIN', company.gstin || 'Not entered'], ['State', company.registeredState], ['Tax on supplies within the state', 'CGST + SGST'], ['IGST', 'For future registrations']]} /><Button className="mt-4" to="/company">Company settings</Button></Card>
      </div>
      <Stats items={[{ label: 'Issued invoices', value: rows.length }, { label: 'Taxable value', value: inr(sum(rows, (v) => v.taxable)) }, { label: 'CGST recorded', value: inr(sum(rows, (v) => v.tax?.cgst ?? 0)) }, { label: 'SGST recorded', value: inr(sum(rows, (v) => v.tax?.sgst ?? 0)) }]} />
      <DataTable rows={rows} onRowClick={(v) => navigate(`/finance/invoices/${v.id}`)} dateOf={(v) => v.issuedAt} exportAs={{ name: 'GST register', module: 'Billing' }} columns={[...columns.slice(0, 2), { key: 'tx', header: 'Taxable', align: 'right', cell: (v) => inr(v.taxable) }, { key: 'cg', header: 'CGST', align: 'right', cell: (v) => (v.tax ? inr(v.tax.cgst) : 'Rate not set') }, { key: 'sg', header: 'SGST', align: 'right', cell: (v) => (v.tax ? inr(v.tax.sgst) : 'Rate not set') }, { key: 'tt', header: 'Total', align: 'right', cell: (v) => inr(invoiceTotal(v)) }, columns[6]]} />
    </Page>
  )
}
export function Payments() {
  const rows = useScoped('payments'), customer = useLookup('customers'), invoice = useLookup('invoices'), place = usePlaceName(), navigate = useNavigate()
  return <Page><Stats items={(['Cash', 'UPI', 'Card', 'Online'] as PayMethod[]).map((m) => ({ label: m, value: inr(sum(rows.flatMap((p) => p.splits).filter((s) => s.method === m), (s) => s.amount)) }))} /><DataTable rows={rows} searchText={(p) => `${p.code} ${customer(p.customerId)?.name} ${invoice(p.invoiceId)?.code} ${p.splits.map((s) => s.ref).join(' ')}`} searchPlaceholder="Receipt, customer or reference" dateOf={(p) => p.receivedAt} filters={[{ key: 'm', label: 'Method', options: METHODS, match: (p, v) => p.splits.some((s) => s.method === v) }]} exportAs={{ name: 'Payments', module: 'Billing' }} onRowClick={(p) => navigate(`/finance/invoices/${p.invoiceId}`)} columns={[{ key: 'c', header: 'Receipt', cell: (p) => <TagId muted>{p.code}</TagId>, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (p) => <CustomerName id={p.customerId} link={false} /> }, { key: 'i', header: 'Invoice', cell: (p) => invoice(p.invoiceId)?.code }, { key: 'm', header: 'Method', cell: (p) => p.splits.map((s) => s.method).join(' + ') }, { key: 'r', header: 'Reference', cell: (p) => p.splits.map((s) => s.ref).filter(Boolean).join(', ') || '—' }, { key: 'l', header: 'Received at', cell: (p) => place(p.locationId) }, { key: 'a', header: 'Amount', align: 'right', cell: (p) => inr(p.amount), sort: (p) => p.amount, mobile: 'status' }, { key: 'at', header: 'When', cell: (p) => dateTime(p.receivedAt), sort: (p) => p.receivedAt }]} /></Page>
}
export function SplitPayments() {
  const invoices = useScoped('invoices').filter(live), payments = useCollection('payments'), can = useCan(), [pay, setPay] = useState<Invoice | null>(null), navigate = useNavigate()
  const of = (v: Invoice) => payments.filter((p) => p.invoiceId === v.id), methods = (v: Invoice) => [...new Set(of(v).flatMap((p) => p.splits.map((s) => s.method)))]
  const rows = invoices.filter((v) => v.status === 'Part paid' || methods(v).length > 1 || of(v).length > 1)
  return (
    <Page>
      <DataTable rows={rows} tabs={[{ value: 'part', label: 'Partly paid', match: (v) => v.status === 'Part paid' }, { value: 'split', label: 'Split across methods', match: (v) => methods(v).length > 1 }, { value: 'all', label: 'All', match: () => true }]} onRowClick={(v) => navigate(`/finance/invoices/${v.id}`)} exportAs={{ name: 'Partial and split payments', module: 'Billing' }} emptyTitle="None in this view" columns={[{ key: 'c', header: 'Invoice', cell: (v) => <TagId muted>{v.code}</TagId>, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (v) => <CustomerName id={v.customerId} link={false} /> }, { key: 'p', header: 'Paid so far', cell: (v) => <span className="block min-w-36"><span className="tnum mb-1 flex justify-between text-[13px]"><span>{inr(v.paid)}</span><span className="text-ink-mute">of {inr(invoiceTotal(v))}</span></span><Progress label="Paid" value={v.paid} max={invoiceTotal(v)} tone={invoiceDue(v) ? 'brand' : 'good'} /></span> }, { key: 'm', header: 'Methods', cell: (v) => of(v).flatMap((p) => p.splits).map((s) => `${s.method} ${inr(s.amount)}`).join(' + ') }, { key: 's', header: 'Status', cell: (v) => <StatusBadge status={v.status} />, mobile: 'status' }]} actions={can('Billing', 'edit') ? (v) => (invoiceDue(v) ? [{ label: 'Take balance', primary: true, onClick: () => setPay(v) }] : []) : undefined} />
      {pay && <PaymentDialog v={pay} onClose={() => setPay(null)} />}
    </Page>
  )
}
export function Receivables() {
  const invoices = useScoped('invoices').filter((v) => live(v) && invoiceDue(v) > 0), customer = useLookup('customers'), [pay, setPay] = useState<Invoice | null>(null), can = useCan(), navigate = useNavigate()
  const buckets = [['Not due', (d: number) => d <= 0], ['1–30 days', (d: number) => d > 0 && d <= 30], ['31–60 days', (d: number) => d > 30 && d <= 60], ['Over 60 days', (d: number) => d > 60]] as const
  return (
    <Page>
      <Stats items={[{ label: 'Total outstanding', value: inr(sum(invoices, invoiceDue)) }, { label: 'Overdue', value: inr(sum(invoices.filter((v) => daysLate(v) > 0), invoiceDue)), tone: 'red' }, { label: 'B2B', value: inr(sum(invoices.filter((v) => customer(v.customerId)?.type === 'B2B'), invoiceDue)) }, { label: 'Retail', value: inr(sum(invoices.filter((v) => customer(v.customerId)?.type === 'Retail'), invoiceDue)), hint: 'Collect before release' }]} />
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <ChartCard title="By age" description="Days past the due date" kind="rows" format={inr} data={buckets.map(([bucket, f]) => ({ bucket, amount: sum(invoices.filter((v) => f(daysLate(v))), invoiceDue) }))} x="bucket" xLabel="Age" series={[{ key: 'amount', label: 'Outstanding', color: 'var(--chart-1)' }]} />
        <div className="min-w-0 xl:col-span-2"><DataTable rows={[...invoices].sort((a, b) => a.dueAt.localeCompare(b.dueAt))} rowTone={(v) => (daysLate(v) > 0 ? 'red' : undefined)} searchText={(v) => `${v.code} ${customer(v.customerId)?.name}`} searchPlaceholder="Invoice or customer" filters={[{ key: 't', label: 'Type', options: ['Retail', 'B2B'], match: (v, x) => customer(v.customerId)?.type === x }]} exportAs={{ name: 'Receivables', module: 'Billing' }} onRowClick={(v) => navigate(`/finance/invoices/${v.id}`)} emptyTitle="Nothing outstanding" columns={[{ key: 'c', header: 'Invoice', cell: (v) => <TagId muted>{v.code}</TagId>, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (v) => <CustomerName id={v.customerId} link={false} /> }, { key: 'd', header: 'Due date', cell: (v) => date(v.dueAt), sort: (v) => v.dueAt }, { key: 'l', header: 'Late by', cell: (v) => (daysLate(v) > 0 ? plural(daysLate(v), 'day') : 'Not due') }, { key: 'a', header: 'Outstanding', align: 'right', cell: (v) => inr(invoiceDue(v)), sort: invoiceDue }]} actions={can('Billing', 'edit') ? (v) => [{ label: 'Take payment', onClick: () => setPay(v) }] : undefined} /></div>
      </div>
      {pay && <PaymentDialog v={pay} onClose={() => setPay(null)} />}
    </Page>
  )
}
export function PrepaidAccounts() {
  const customers = useCollection('customers').filter((c) => c.type === 'Retail'), txns = useCollection('prepaidTxns'), customer = useLookup('customers'), can = useCan(), [top, setTop] = useState<Customer | 'choose' | null>(null), holders = customers.filter((c) => c.prepaidBalance > 0 || txns.some((t) => t.customerId === c.id))
  return (
    <Page actions={can('Billing', 'create') && <Button variant="primary" icon={Plus} onClick={() => setTop('choose')}>Record top-up</Button>}>
      <Stats items={[{ label: 'Unused balances', value: inr(sum(customers, (c) => c.prepaidBalance)), hint: 'Liability, not revenue' }, { label: 'Accounts', value: holders.length }, { label: 'Topped up', value: inr(sum(txns.filter((t) => t.type === 'Top-up'), (t) => t.amount)) }, { label: 'Redeemed', value: inr(Math.abs(sum(txns.filter((t) => t.type === 'Redeemed'), (t) => t.amount))) }]} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className="min-w-0"><h2 className="mb-3 text-[15px] font-semibold">Balances</h2><DataTable rows={holders} searchText={(c) => `${c.name} ${c.mobile}`} searchPlaceholder="Customer" columns={[{ key: 'n', header: 'Customer', cell: (c) => <CustomerName id={c.id} />, mobile: 'title' }, { key: 'b', header: 'Balance', align: 'right', cell: (c) => inr(c.prepaidBalance), sort: (c) => c.prepaidBalance }]} actions={can('Billing', 'create') ? (c) => [{ label: 'Top up', onClick: () => setTop(c) }] : undefined} /></section>
        <section className="min-w-0"><h2 className="mb-3 text-[15px] font-semibold">Ledger</h2><DataTable rows={[...txns].sort((a, b) => b.at.localeCompare(a.at))} searchText={(t) => `${customer(t.customerId)?.name} ${t.ref}`} exportAs={{ name: 'Prepaid ledger', module: 'Billing' }} columns={[{ key: 'n', header: 'Customer', cell: (t) => <TwoLine top={customer(t.customerId)?.name} bottom={dateTime(t.at)} />, mobile: 'title' }, { key: 't', header: 'Type', cell: (t) => t.type }, { key: 'a', header: 'Amount', align: 'right', cell: (t) => `${t.amount > 0 ? '+' : '−'}${inr(Math.abs(t.amount))}` }, { key: 'b', header: 'Balance', align: 'right', cell: (t) => inr(t.balanceAfter) }]} /></section>
      </div>
      {top && <FormDialog as="modal" size="sm" columns={1} title="Record top-up" fields={[...(top === 'choose' ? [{ name: 'customerId', label: 'Customer', type: 'select' as const, required: true, options: customers.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` })) }] : []), { name: 'amount', label: 'Amount (₹)', type: 'number', min: 1, required: true }, { name: 'method', label: 'Paid by', type: 'select', options: ['Cash', 'UPI', 'Card', 'Online'], required: true }, { name: 'ref', label: 'Reference', required: true, show: (v) => !!v.method && v.method !== 'Cash' }]} submitLabel="Record top-up" success="Top-up recorded." onClose={() => setTop(null)} onSubmit={(v) => prepaidTxn(top === 'choose' ? v.customerId : top.id, 'Top-up', v.amount, v.method === 'Cash' ? 'Cash top-up' : v.ref)} />}
    </Page>
  )
}
export function B2BCredit() {
  const customers = useCollection('customers').filter((c) => c.type === 'B2B'), invoices = useCollection('invoices').filter((v) => live(v) && invoiceDue(v) > 0), can = useCan(), [edit, setEdit] = useState<Customer | null>(null), navigate = useNavigate()
  const open = (c: Customer) => invoices.filter((v) => v.customerId === c.id), used = (c: Customer) => sum(open(c), invoiceDue), late = (c: Customer) => sum(open(c).filter((v) => daysLate(v) > 0), invoiceDue)
  const state = (c: Customer) => (used(c) > c.b2b!.creditLimit ? 'Over limit' : late(c) ? 'Overdue' : 'On track')
  return (
    <Page>
      <Stats items={[{ label: 'Credit given', value: inr(sum(customers, (c) => c.b2b!.creditLimit)) }, { label: 'In use', value: inr(sum(customers, used)) }, { label: 'Over limit', value: customers.filter((c) => state(c) === 'Over limit').length, tone: 'amber' }, { label: 'With overdue invoices', value: customers.filter((c) => late(c) > 0).length, tone: 'red' }]} />
      <Notice>Overdue or over-limit accounts are shown to management. Orders are not blocked automatically.</Notice>
      <DataTable rows={customers} searchText={(c) => c.name} searchPlaceholder="Business name" exportAs={{ name: 'B2B credit', module: 'Billing' }} onRowClick={(c) => navigate(`/customers/${c.id}`)} columns={[{ key: 'n', header: 'Account', cell: (c) => <TwoLine top={c.name} bottom={c.b2b!.contactPerson} />, sort: (c) => c.name, mobile: 'title' }, { key: 'u', header: 'Credit in use', cell: (c) => <span className="block min-w-36"><span className="tnum mb-1 flex justify-between text-[13px]"><span>{inr(used(c))}</span><span className="text-ink-mute">of {inr(c.b2b!.creditLimit)}</span></span><Progress label="Credit" value={used(c)} max={c.b2b!.creditLimit} tone={state(c) === 'Over limit' ? 'bad' : 'brand'} /></span>, sort: used }, { key: 't', header: 'Terms', cell: (c) => `${c.b2b!.paymentTermsDays} days` }, { key: 'i', header: 'Invoicing', cell: (c) => c.b2b!.billingCycle }, { key: 'l', header: 'Overdue', align: 'right', cell: (c) => inr(late(c)), sort: late }, { key: 's', header: 'Status', cell: (c) => <StatusBadge status={state(c)} />, mobile: 'status' }]} actions={can('Billing', 'approve') ? (c) => [{ label: 'Change terms', onClick: () => setEdit(c) }] : undefined} />
      {edit && <FormDialog as="modal" size="sm" columns={1} title={`Credit terms for ${edit.name}`} fields={[{ name: 'creditLimit', label: 'Credit limit (₹)', type: 'number', min: 0, required: true }, { name: 'paymentTermsDays', label: 'Payment terms (days)', type: 'number', min: 0, required: true }, { name: 'billingCycle', label: 'Invoicing', type: 'select', options: ['Weekly', 'Fortnightly', 'Monthly'], required: true }]} defaults={edit.b2b} submitLabel="Save terms" success="Credit terms saved." onClose={() => setEdit(null)} onSubmit={(v) => saveCreditTerms(edit.id, { creditLimit: v.creditLimit, paymentTermsDays: v.paymentTermsDays, billingCycle: v.billingCycle })} />}
    </Page>
  )
}
