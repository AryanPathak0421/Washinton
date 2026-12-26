import { AddressMap } from '@shared/maps'
import { MapPin, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { ChartCard } from '@/components/charts/charts'
import { DataTable, type Column } from '@/components/data/DataTable'
import { EntityForm, FormDialog, rules, type FieldDef, type FormValues } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, OrderLink, TwoLine } from '@/components/domain/domain'
import { useFeedback } from '@/components/ui/overlay'
import { SearchSelect } from '@/components/ui/SearchSelect'
import { Button, Card, DescriptionList, EmptyState, Notice, Progress, Tabs } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, useRecord, useScope, useAddresses, useIsManager } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { NotFound } from '@/pages/NotFound'
import { checkCoverage, removeAddress, saveAddress, saveCreditTerms, saveCustomer, setCustomerStatus, type AddressInput } from '@/services/customers.service'
import { invoiceDue, invoiceTotal } from '@/services/operations.service'
import type { Address, Customer, CustomerStatus, CustomerType } from '@/types'
import { date, dateTime, inr, number } from '@/utils/format'
import { groupBy, revenueOf, sum, trend } from '@/utils/metrics'
import { presetRange } from '@/utils/range'

/** Customers are global. A city filter shows everyone with an address or order in that city. */
function useCustomers() {
  const customers = useCollection('customers'), addresses = useAddresses(), { cityId } = useScope()
  return cityId === 'all' ? customers : customers.filter((c) => addresses.some((a) => a.customerId === c.id && a.cityId === cityId))
}

export function CustomerDashboard() {
  const customers = useCustomers(), orders = useCollection('orders'), navigate = useNavigate()
  const byCustomer = groupBy(orders, (o) => o.customerId)
  const repeat = customers.filter((c) => (byCustomer.get(c.id)?.length ?? 0) > 1).length
  const attention = customers.filter((c) => c.status !== 'Active')
  const sources = ['Customer PWA', 'Store Panel', 'Customer Care'].map((s) => ({ source: s, customers: customers.filter((c) => c.source === s).length }))
  return (
    <Page actions={<Button variant="primary" icon={Plus} to="/customers/new">Add customer</Button>}>
      <Stats items={[{ label: 'Customers', value: number(customers.length), to: '/customers' }, { label: 'Repeat customers', value: `${Math.round((repeat / Math.max(1, customers.length)) * 100)}%`, hint: 'More than one order' }, { label: 'B2B accounts', value: customers.filter((c) => c.type === 'B2B').length, to: '/customers/b2b' }, { label: 'Need attention', value: attention.length, hint: 'Under review or blacklisted', tone: attention.length ? 'amber' : undefined }]} />
      <div className="grid gap-5 xl:grid-cols-3">
        <ChartCard className="xl:col-span-2" title="New customers" description="Profiles created in the last 90 days, by week" kind="bar" data={trend(customers, (c) => c.createdAt, presetRange('90'), { added: (g) => g.length })} x="label" xLabel="Week from" series={[{ key: 'added', label: 'New customers', color: 'var(--chart-1)' }]} />
        <ChartCard title="How they joined" kind="rows" data={sources} x="source" xLabel="Source" series={[{ key: 'customers', label: 'Customers', color: 'var(--chart-1)' }]} />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="min-w-0"><h2 className="mb-3 text-[15px] font-semibold">Highest order value</h2><DataTable pageSize={6} rows={[...customers].sort((a, b) => revenueOf(byCustomer.get(b.id) ?? []) - revenueOf(byCustomer.get(a.id) ?? [])).slice(0, 6)} onRowClick={(c) => navigate(`/customers/${c.id}`)} columns={[{ key: 'n', header: 'Customer', cell: (c) => <CustomerName id={c.id} link={false} />, mobile: 'title' }, { key: 'o', header: 'Orders', align: 'right', cell: (c) => byCustomer.get(c.id)?.length ?? 0 }, { key: 'v', header: 'Order value', align: 'right', cell: (c) => inr(revenueOf(byCustomer.get(c.id) ?? [])) }]} /></section>
        <Card title="Needs attention">{attention.length ? <ul className="divide-y">{attention.map((c) => <li key={c.id} className="flex items-start justify-between gap-3 py-3 first:pt-0"><TwoLine top={<CustomerName id={c.id} />} bottom={c.flagReason} /><StatusBadge status={c.status} /></li>)}</ul> : <EmptyState title="No flagged profiles" />}</Card>
      </div>
    </Page>
  )
}

function CustomerTable({ rows, type }: { rows: Customer[]; type?: CustomerType }) {
  const b2b = type === 'B2B'
  const orders = useCollection('orders'), invoices = useCollection('invoices'), addresses = useAddresses(), city = useLookup('cities')
  const navigate = useNavigate(), can = useCan()
  const ordersOf = (c: Customer) => orders.filter((o) => o.customerId === c.id).length
  const due = (c: Customer) => sum(invoices.filter((v) => v.customerId === c.id && v.status !== 'Draft'), invoiceDue)
  const citiesOf = (c: Customer) => [...new Set(addresses.filter((a) => a.customerId === c.id).map((a) => city(a.cityId)?.name))].join(', ')
  const columns: Column<Customer>[] = [
    { key: 'name', header: 'Customer', cell: (c) => <TwoLine top={c.name} bottom={b2b ? c.b2b?.contactPerson : c.email || c.mobile} />, sort: (c) => c.name, mobile: 'title' }, { key: 'code', header: 'ID', cell: (c) => <TagId muted>{c.code}</TagId>, sort: (c) => c.code }, { key: 'mobile', header: 'Mobile', cell: (c) => <span className="tnum whitespace-nowrap">{c.mobile}</span> },
    { key: 'cities', header: 'Cities', cell: citiesOf }, { key: 'orders', header: 'Orders', align: 'right', cell: ordersOf, sort: ordersOf },
    ...(b2b ? [can('Billing') ? { key: 'limit', header: 'Credit used', cell: (c: Customer) => <span className="block min-w-28"><span className="tnum mb-1 flex justify-between gap-3 text-[13px]"><span>{inr(due(c))}</span><span className="text-ink-mute">of {inr(c.b2b!.creditLimit)}</span></span><Progress label="Credit used" value={due(c)} max={c.b2b!.creditLimit} tone={due(c) > c.b2b!.creditLimit ? 'bad' : 'brand'} /></span>, sort: due } : { key: 'limit', header: 'Credit limit', align: 'right' as const, cell: (c: Customer) => inr(c.b2b!.creditLimit), sort: (c: Customer) => c.b2b!.creditLimit }, { key: 'terms', header: 'Terms', cell: (c: Customer) => `${c.b2b!.paymentTermsDays} days` }] : [...(can('Billing') ? [{ key: 'due', header: 'Outstanding', align: 'right' as const, cell: (c: Customer) => inr(due(c)), sort: due }] : []), { key: 'prepaid', header: 'Prepaid', align: 'right' as const, cell: (c: Customer) => (c.prepaidBalance ? inr(c.prepaidBalance) : '—'), sort: (c: Customer) => c.prepaidBalance }]),
    { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.status} />, mobile: 'status' },
  ]
  return <DataTable rows={rows} columns={columns} searchText={(c) => `${c.name} ${c.code} ${c.mobile} ${c.email} ${c.b2b?.contactPerson ?? ''}`} searchPlaceholder="Name, mobile, email or ID" exportAs={{ name: b2b ? 'B2B customers' : 'Customers', module: 'Customers' }} filters={[...(type ? [] : [{ key: 'type', label: 'Type', options: [{ value: 'Retail', label: 'Individual / retail' }, { value: 'B2B', label: 'B2B / corporate' }], match: (c: Customer, v: string) => c.type === v }]), { key: 'status', label: 'Status', options: ['Active', 'Under review', 'Blacklisted'], match: (c, v) => c.status === v }, { key: 'source', label: 'Source', options: ['Customer PWA', 'Store Panel', 'Customer Care'], match: (c, v) => c.source === v }]} onRowClick={(c) => navigate(`/customers/${c.id}`)} actions={can('Customers', 'edit') ? (c) => [{ label: 'Edit', onClick: () => navigate(`/customers/${c.id}/edit`) }] : undefined} emptyTitle="No customers yet" />
}
const addButton = (type?: CustomerType) => <Button variant="primary" icon={Plus} to={`/customers/new${type ? `?type=${type}` : ''}`}>Add customer</Button>
export const CustomerList = () => <Page actions={addButton()}><CustomerTable rows={useCustomers()} /></Page>
export const RetailCustomers = () => <Page actions={addButton('Retail')}><CustomerTable type="Retail" rows={useCustomers().filter((c) => c.type === 'Retail')} /></Page>
export const B2BCustomers = () => <Page actions={addButton('B2B')}><CustomerTable type="B2B" rows={useCustomers().filter((c) => c.type === 'B2B')} /></Page>

export function CustomerForm() {
  const { id } = useParams(), [params] = useSearchParams()
  const c = useRecord('customers', id), cities = useCollection('cities')
  const navigate = useNavigate(), { toast } = useFeedback(), manager = useIsManager()
  if (id && !c) return <NotFound />
  const b2b = (v: Record<string, unknown>) => v.type === 'B2B', terms = (v: Record<string, unknown>) => manager && b2b(v)
  const fields: FieldDef[] = [
    { name: 'type', label: 'Customer type', type: 'select', required: true, options: [{ value: 'Retail', label: 'Individual / retail' }, { value: 'B2B', label: 'B2B / corporate' }] }, { name: 'source', label: 'Registered through', type: 'select', required: true, options: ['Store Panel', 'Customer Care', 'Customer PWA'] },
    { name: 'name', label: 'Name', required: true, help: (v) => (b2b(v) ? 'Business name.' : undefined) }, { name: 'mobile', label: 'Mobile', type: 'tel', required: true }, { name: 'altMobile', label: 'Alternate mobile', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' },
    { name: 'contactPerson', label: 'Contact person', required: true, show: b2b }, { name: 'gstin', label: 'GSTIN', schema: rules.gstin, show: b2b }, { name: 'creditLimit', label: 'Credit limit (₹)', type: 'number', min: 0, required: true, show: terms }, { name: 'paymentTermsDays', label: 'Payment terms (days)', type: 'number', min: 0, max: 365, required: true, show: terms }, { name: 'billingCycle', label: 'Invoicing', type: 'select', options: ['Weekly', 'Fortnightly', 'Monthly'], required: true, show: terms },
    ...(c ? [] : addressFields(cities.filter((x) => x.status !== 'Closed').map((x) => ({ value: x.id, label: x.name })))),
    { name: 'whatsappConsent', label: 'Agrees to WhatsApp updates', type: 'checkbox', wide: true },
  ]
  return (
    <Page title={c ? `Edit ${c.name}` : 'Add customer'}>
      <Card className="max-w-3xl">
        <EntityForm fields={fields} top={c ? undefined : (v, set) => <AddressPlace v={v} set={set} />} defaults={c ? { ...c, ...c.b2b } : { type: params.get('type') ?? 'Retail', source: 'Store Panel', label: 'Home', creditLimit: 0, paymentTermsDays: 0, billingCycle: 'Monthly' }} onSubmit={async (v) => {
          const key = await saveCustomer({ name: v.name, type: v.type, mobile: v.mobile, altMobile: v.altMobile, email: v.email, source: v.source, whatsappConsent: !!v.whatsappConsent, b2b: b2b(v) ? { gstin: v.gstin, contactPerson: v.contactPerson } : undefined }, id)
          // The customer exists from here on, so a problem with the rest is shown on the profile, not here.
          try {
            if (!c) await saveAddress({ customerId: key, label: v.label, line: v.line, locality: v.locality, pin: v.pin, cityId: v.cityId, isDefault: true, ...v.point })
            if (terms(v)) await saveCreditTerms(key, { creditLimit: v.creditLimit, paymentTermsDays: v.paymentTermsDays, billingCycle: v.billingCycle })
            toast(c ? 'Customer updated.' : 'Customer added.')
          } catch (e) { toast(`The customer is saved, but the address or credit terms are not. ${(e as Error).message}`, 'error') }
          navigate(`/customers/${key}`)
        }}><div className="flex justify-end gap-2 border-t pt-4"><Button to={c ? `/customers/${c.id}` : '/customers'}>Cancel</Button><Button type="submit" variant="primary">{c ? 'Save customer' : 'Add customer'}</Button></div></EntityForm>
      </Card>
    </Page>
  )
}
const addressFields = (cities: { value: string; label: string }[]): FieldDef[] => [
  { name: 'label', label: 'Address label', type: 'select', options: ['Home', 'Office', 'Gym', 'Other'], required: true }, { name: 'cityId', label: 'City', type: 'select', options: cities, required: true, help: (v) => { if (!v.cityId || !/^\d{6}$/.test(v.pin ?? '')) return undefined; return checkCoverage({ cityId: v.cityId, pin: v.pin }).message } },
  { name: 'line', label: 'Address', required: true, wide: true }, { name: 'locality', label: 'Locality', required: true }, { name: 'pin', label: 'PIN code', required: true, schema: rules.pin as z.ZodType },
]
/** The exact place for the rider. A point is sent only when someone sets a new one. */
function AddressPlace({ v, set, old }: { v: FormValues; set: (patch: FormValues) => void; old?: Address }) {
  const { toast } = useFeedback()
  return <AddressMap v={{ line: v.line ?? '', locality: v.locality ?? '', pin: v.pin ?? '' }} old={old} point={v.point ?? null} onPoint={(point) => set({ point })} onWritten={set} say={(t) => toast(t, 'error')} input="mt-1 h-9 w-full rounded-lg border border-line-strong bg-white px-3 font-normal focus:border-brand-500 focus:outline-2 focus:outline-brand-200" button="min-h-9 rounded-lg border border-line-strong bg-white px-3 text-[13px] font-medium hover:bg-brand-50 disabled:opacity-50" />
}
export function AddressDialog({ customerId, address, onClose }: { customerId?: string; address?: Address; onClose: () => void }) {
  const cities = useCollection('cities'), customers = useCollection('customers')
  return <FormDialog title={address ? 'Edit address' : 'Add address'} fields={[...(customerId ? [] : [{ name: 'customerId', label: 'Customer', type: 'select' as const, required: true, wide: true, options: customers.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` })) }]), ...addressFields(cities.map((x) => ({ value: x.id, label: x.name }))), { name: 'isDefault', label: 'Use as default address', type: 'checkbox', wide: true }]} defaults={address ?? { label: 'Home' }} top={(v, set) => <AddressPlace v={v} set={set} old={address} />} submitLabel="Save address" success="Address saved." onClose={onClose} onSubmit={(v) => saveAddress({ customerId: customerId ?? v.customerId, label: v.label, line: v.line, locality: v.locality, pin: v.pin, cityId: v.cityId, isDefault: !!v.isDefault, ...v.point } as AddressInput, address?.id)} />
}

export function CustomerAddresses() {
  const { cityId } = useScope(), addresses = useAddresses().filter((a) => cityId === 'all' || a.cityId === cityId), customer = useLookup('customers'), city = useLookup('cities'), cities = useCollection('cities')
  const can = useCan(), { attempt } = useFeedback()
  const [dialog, setDialog] = useState<Address | 'new' | null>(null)
  return (
    <Page actions={can('Customers', 'create') && <Button variant="primary" icon={Plus} onClick={() => setDialog('new')}>Add address</Button>}>
      <DataTable rows={addresses} searchText={(a) => `${customer(a.customerId)?.name} ${a.locality} ${a.pin} ${a.line}`} searchPlaceholder="Customer, locality or PIN" exportAs={{ name: 'Customer addresses', module: 'Customers' }} filters={[{ key: 'city', label: 'City', options: cities.map((c) => ({ value: c.id, label: c.name })), match: (a, v) => a.cityId === v }, { key: 'cov', label: 'Coverage', options: ['Covered', 'Not covered'], match: (a, v) => checkCoverage(a).ok === (v === 'Covered') }]}
        columns={[{ key: 'c', header: 'Customer', cell: (a) => <CustomerName id={a.customerId} />, sort: (a) => customer(a.customerId)?.name ?? '', mobile: 'title' }, { key: 'label', header: 'Label', cell: (a) => <>{a.label}{a.isDefault && <span className="ml-1.5 text-xs text-ink-mute">Default</span>}</> }, { key: 'addr', header: 'Address', cell: (a) => `${a.line}, ${a.locality}` }, { key: 'pin', header: 'PIN', cell: (a) => a.pin, sort: (a) => a.pin }, { key: 'city', header: 'City', cell: (a) => city(a.cityId)?.name, sort: (a) => city(a.cityId)?.name ?? '' }, { key: 'cov', header: 'Coverage', cell: (a) => { const c = checkCoverage(a); return <span title={c.message}><StatusBadge status={c.ok ? 'Covered' : 'Not covered'} tone={c.ok ? 'green' : 'amber'} /></span> }, mobile: 'status' }]}
        actions={can('Customers', 'edit') ? (a) => [{ label: 'Edit', onClick: () => setDialog(a) }, ...(!a.isDefault ? [{ label: 'Make default', onClick: () => { attempt(() => saveAddress({ ...a, isDefault: true }, a.id), 'Default address changed.') } }] : [])] : undefined} />
      {dialog && <AddressDialog customerId={dialog === 'new' ? undefined : dialog.customerId} address={dialog === 'new' ? undefined : dialog} onClose={() => setDialog(null)} />}
    </Page>
  )
}

function HistoryTables({ id }: { id: string }) {
  const orders = useCollection('orders').filter((o) => o.customerId === id), invoices = useCollection('invoices').filter((v) => v.customerId === id), payments = useCollection('payments').filter((p) => p.customerId === id), pickups = useCollection('pickups').filter((p) => p.customerId === id), prepaid = useCollection('prepaidTxns').filter((t) => t.customerId === id)
  const city = useLookup('cities'), navigate = useNavigate(), can = useCan()
  // Without the permission there are no rows, and a 0 would be wrong.
  const tabs = ([['orders', 'Orders', orders.length, 'Orders'], ['pickups', 'Pickup requests', pickups.length, 'Pickups'], ['invoices', 'Invoices', invoices.length, 'Billing'], ['payments', 'Payments', payments.length, 'Billing'], ['prepaid', 'Prepaid', prepaid.length, 'Billing']] as const).filter((x) => can(x[3])).map(([value, label, count]) => ({ value: value as string, label, count }))
  const [tab, setTab] = useState(tabs[0]?.value ?? '')
  return (
    <div className="space-y-4">
      <Tabs value={tab} onChange={setTab} items={tabs} />
      {tab === 'orders' && <DataTable rows={orders} dateOf={(o) => o.createdAt} onRowClick={(o) => navigate(`/orders/${o.id}`)} emptyTitle="No orders yet" columns={[{ key: 'code', header: 'Order ID', cell: (o) => <TagId>{o.code}</TagId>, mobile: 'title' }, { key: 'city', header: 'City', cell: (o) => city(o.cityId)?.name }, { key: 'intake', header: 'Intake', cell: (o) => o.intake }, { key: 'g', header: 'Garments', align: 'right', cell: (o) => o.garmentCount }, { key: 'a', header: 'Amount', align: 'right', cell: (o) => inr(o.amount), sort: (o) => o.amount }, { key: 's', header: 'Status', cell: (o) => <StatusBadge status={o.stage} />, mobile: 'status' }, { key: 'at', header: 'Received', cell: (o) => date(o.createdAt), sort: (o) => o.createdAt }]} />}
      {tab === 'pickups' && <DataTable rows={pickups} onRowClick={(p) => navigate(`/pickups/${p.id}`)} emptyTitle="No pickup requests" columns={[{ key: 'code', header: 'Pickup ID', cell: (p) => <TagId muted>{p.code}</TagId>, mobile: 'title' }, { key: 'o', header: 'Order', cell: (p) => <OrderLink id={p.orderId} /> }, { key: 's', header: 'Status', cell: (p) => <StatusBadge status={p.status} />, mobile: 'status' }, { key: 'at', header: 'Scheduled', cell: (p) => dateTime(p.scheduledAt), sort: (p) => p.scheduledAt }]} />}
      {tab === 'invoices' && <DataTable rows={invoices} onRowClick={(v) => navigate(`/finance/invoices/${v.id}`)} emptyTitle="No invoices" columns={[{ key: 'code', header: 'Invoice', cell: (v) => <TagId muted>{v.code}</TagId>, mobile: 'title' }, { key: 't', header: 'Total', align: 'right', cell: (v) => inr(invoiceTotal(v)) }, { key: 'd', header: 'Due', align: 'right', cell: (v) => inr(invoiceDue(v)) }, { key: 's', header: 'Status', cell: (v) => <StatusBadge status={v.status} />, mobile: 'status' }, { key: 'at', header: 'Date', cell: (v) => date(v.issuedAt), sort: (v) => v.issuedAt ?? '' }]} />}
      {tab === 'payments' && <DataTable rows={payments} emptyTitle="No payments" columns={[{ key: 'code', header: 'Receipt', cell: (p) => <TagId muted>{p.code}</TagId>, mobile: 'title' }, { key: 'a', header: 'Amount', align: 'right', cell: (p) => inr(p.amount) }, { key: 'm', header: 'Method', cell: (p) => p.splits.map((s) => s.method).join(' + ') }, { key: 'at', header: 'Received', cell: (p) => dateTime(p.receivedAt), sort: (p) => p.receivedAt }]} />}
      {tab === 'prepaid' && <DataTable rows={prepaid} emptyTitle="No prepaid activity" columns={[{ key: 't', header: 'Type', cell: (t) => t.type, mobile: 'title' }, { key: 'a', header: 'Amount', align: 'right', cell: (t) => inr(t.amount) }, { key: 'b', header: 'Balance after', align: 'right', cell: (t) => inr(t.balanceAfter) }, { key: 'at', header: 'When', cell: (t) => dateTime(t.at) }]} />}
    </div>
  )
}
export function CustomerHistory() {
  const customers = useCustomers(), [params, setParams] = useSearchParams()
  const c = customers.find((x) => x.id === params.get('customer')) ?? customers[0]
  return (
    <Page actions={<SearchSelect label="Customer" placeholder="Name, mobile or ID" className="sm:!w-72" value={c?.id} onChange={(id) => setParams({ customer: id })} options={customers.map((x) => ({ value: x.id, label: `${x.name} (${x.code})`, search: `${x.mobile} ${x.altMobile} ${x.email} ${x.b2b?.contactPerson ?? ''}` }))} />}>
      {c ? <><CustomerSummary c={c} /><HistoryTables key={c.id} id={c.id} /></> : <EmptyState title="No customers in this view" />}
    </Page>
  )
}
function CustomerSummary({ c }: { c: Customer }) {
  const orders = useCollection('orders').filter((o) => o.customerId === c.id), invoices = useCollection('invoices').filter((v) => v.customerId === c.id && v.status !== 'Draft')
  const can = useCan()
  return <Stats items={[...(can('Orders') ? [{ label: 'Orders', value: orders.length }, { label: 'Order value', value: inr(revenueOf(orders)) }] : []), ...(can('Billing') ? [{ label: 'Outstanding', value: inr(sum(invoices, invoiceDue)) }] : []), c.type === 'B2B' ? { label: 'Credit limit', value: inr(c.b2b!.creditLimit), hint: `${c.b2b!.paymentTermsDays}-day terms` } : { label: 'Prepaid balance', value: inr(c.prepaidBalance), hint: `${c.loyaltyPoints} loyalty points` }]} />
}

export function CustomerProfile() {
  const { id } = useParams()
  const c = useRecord('customers', id), addresses = useAddresses().filter((a) => a.customerId === id), city = useLookup('cities')
  const can = useCan(), { confirm, attempt } = useFeedback()
  const [dialog, setDialog] = useState<Address | 'new' | null>(null)
  if (!c) return <NotFound />
  const change = async (status: CustomerStatus) => {
    const text = { Active: ['Reinstate', 'New pickup requests will be accepted again.'], 'Under review': ['Flag', 'The profile is marked for authorised review. Service continues.'], Blacklisted: ['Blacklist', 'This applies in every city and blocks new pickup requests until the Owner reinstates them. Do not use it for enquiries or genuine cancellations.'] }[status]
    const { ok, reason } = await confirm({ title: `${text[0]} ${c.name}?`, body: text[1], confirmLabel: text[0], danger: status === 'Blacklisted', reason: 'required' })
    if (ok) attempt(() => setCustomerStatus(c, status, reason), `${c.name} is now ${status.toLowerCase()}.`)
  }
  return (
    <Page title={c.name} description={<span className="flex flex-wrap items-center gap-2"><TagId muted>{c.code}</TagId><StatusBadge status={c.type === 'B2B' ? 'B2B' : 'Retail'} /><StatusBadge status={c.status} />One profile across all cities</span>}
      actions={can('Customers', 'edit') && <>{c.status === 'Active' && <Button onClick={() => change('Under review')}>Flag for review</Button>}{c.status !== 'Blacklisted' && <Button variant="danger" onClick={() => change('Blacklisted')}>Blacklist</Button>}{c.status !== 'Active' && <Button onClick={() => change('Active')}>Reinstate</Button>}<Button variant="primary" icon={Pencil} to={`/customers/${c.id}/edit`}>Edit</Button></>}>
      {c.flagReason && <Notice tone={c.status === 'Blacklisted' ? 'danger' : 'warning'}>{c.flagReason}</Notice>}
      <CustomerSummary c={c} />
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card title="Contact"><DescriptionList items={[['Mobile', c.mobile], ['Alternate', c.altMobile], ['Email', c.email], ['Joined through', c.source], ['Customer since', date(c.createdAt)], ['WhatsApp updates', c.whatsappConsent ? 'Agreed' : 'Not agreed'], ...(c.b2b ? [['Contact person', c.b2b.contactPerson], ['GSTIN', c.b2b.gstin], ['Payment terms', `${c.b2b.paymentTermsDays} days`], ['Invoicing', c.b2b.billingCycle]] as [string, string][] : [])]} /></Card>
        <Card className="xl:col-span-2" title="Addresses" description="The operating city comes from the address, not from where the customer registered" actions={can('Customers', 'edit') && <Button size="sm" icon={Plus} onClick={() => setDialog('new')}>Add address</Button>}>
          <ul className="grid gap-3 sm:grid-cols-2">{addresses.map((a) => { const cov = checkCoverage(a); return (
            <li key={a.id} className="rounded-lg border p-3.5"><div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 font-medium"><MapPin className="size-4 text-brand-600" aria-hidden />{a.label}{a.isDefault && <span className="text-xs font-normal text-ink-mute">Default</span>}</span><StatusBadge status={cov.ok ? 'Covered' : 'Not covered'} tone={cov.ok ? 'green' : 'amber'} /></div><p className="mt-1.5 text-ink-soft">{a.line}, {a.locality}, {city(a.cityId)?.name} {a.pin}</p>{!cov.ok && <p className="mt-1 text-xs text-amber-800">{cov.message}</p>}
              {can('Customers', 'edit') && <div className="mt-2 flex gap-3 text-[13px] font-medium text-brand-700"><button type="button" className="min-h-8 hover:underline" onClick={() => setDialog(a)}>Edit</button>{!a.isDefault && <><button type="button" className="min-h-8 hover:underline" onClick={() => attempt(() => saveAddress({ ...a, isDefault: true }, a.id), 'Default address changed.')}>Make default</button><button type="button" className="min-h-8 text-red-700 hover:underline" onClick={async () => { const { ok } = await confirm({ title: 'Remove this address?', confirmLabel: 'Remove', danger: true }); if (ok) attempt(() => removeAddress(a), 'Address removed.') }}>Remove</button></>}</div>}</li>) })}</ul>
        </Card>
      </div>
      <section><h2 className="mb-2 text-[15px] font-semibold">History</h2><HistoryTables id={c.id} /></section>
      {dialog && <AddressDialog customerId={c.id} address={dialog === 'new' ? undefined : dialog} onClose={() => setDialog(null)} />}
    </Page>
  )
}
