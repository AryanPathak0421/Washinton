import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { DataTable } from '@/components/data/DataTable'
import { EntityForm, FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, customerStatus, OrderLink, Stepper, Timeline } from '@/components/domain/domain'
import { useFeedback } from '@/components/ui/overlay'
import { Button, Card, Checkbox, DescriptionList, EmptyState, Notice, Select } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, usePlaceName, useRecord, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { NotFound } from '@/pages/NotFound'
import { changeFulfilment, checkCoverage, registerWalkIn, requestCancellation } from '@/services/customers.service'
import { invoiceDue, releaseCheck } from '@/services/operations.service'
import { ORDER_STAGES, type Fulfilment, type Order } from '@/types'
import { date, dateTime, fromLocalInput, inr, kg } from '@/utils/format'
import { isOpen } from '@/utils/metrics'
import { SERVICE_OPTIONS } from '@/utils/catalogue'

const beforeQuote = (o: Order) => ['Received at Spoke', 'In Transit to Hub', 'Inspection'].includes(o.stage)

export function Orders() {
  const rows = useScoped('orders'), customer = useLookup('customers'), place = usePlaceName(), navigate = useNavigate(), can = useCan()
  return (
    <Page actions={can('Orders', 'create') && <Button variant="primary" icon={Plus} to="/orders/walk-in">Register walk-in</Button>}>
      <Stats items={[{ label: 'Open orders', value: rows.filter(isOpen).length }, { label: 'Awaiting approval', value: rows.filter((o) => o.stage === 'Awaiting Approval').length, to: '/quotations/approval' }, { label: 'Ready', value: rows.filter((o) => o.stage === 'Ready').length, to: '/production/ready' }, { label: 'Delivered', value: rows.filter((o) => o.stage === 'Delivered').length }]} />
      <DataTable rows={rows} tabs={[{ value: 'open', label: 'Open', match: isOpen }, { value: 'intake', label: 'Intake and approval', match: (o) => beforeQuote(o) || o.stage === 'Awaiting Approval' }, { value: 'floor', label: 'Processing', match: (o) => ['In Production', 'Quality Control', 'Packing'].includes(o.stage) }, { value: 'ready', label: 'Ready and out', match: (o) => ['Ready', 'Out for Delivery'].includes(o.stage) }, { value: 'closed', label: 'Closed', match: (o) => !isOpen(o) }, { value: 'all', label: 'All', match: () => true }]}
        searchText={(o) => `${o.code} ${customer(o.customerId)?.name} ${customer(o.customerId)?.mobile} ${o.locality}`} searchPlaceholder="Order ID, customer or mobile" dateOf={(o) => o.createdAt} filters={[{ key: 'stage', label: 'Status', options: [...ORDER_STAGES], match: (o, v) => o.stage === v }, { key: 'intake', label: 'Intake route', options: ['Home Pickup', 'Hub Walk-in', 'Spoke Walk-in'], match: (o, v) => o.intake === v }, { key: 'svc', label: 'Service', options: SERVICE_OPTIONS, match: (o, v) => o.services.includes(v) }]} exportAs={{ name: 'Orders', module: 'Orders' }} onRowClick={(o) => navigate(`/orders/${o.id}`)}
        columns={[{ key: 'code', header: 'Order ID', cell: (o) => <TagId>{o.code}</TagId>, sort: (o) => Number(o.id.slice(1)), mobile: 'title' }, { key: 'c', header: 'Customer', cell: (o) => <CustomerName id={o.customerId} link={can('Customers')} />, sort: (o) => customer(o.customerId)?.name ?? '' }, { key: 'r', header: 'Received at', cell: (o) => <><span className="block">{place(o.receivingLocationId)}</span><span className="text-xs text-ink-mute">{o.intake}</span></> }, { key: 'f', header: 'Return by', cell: (o) => o.fulfilment, mobile: 'hide' }, { key: 'g', header: 'Garments', align: 'right', cell: (o) => o.garmentCount, sort: (o) => o.garmentCount }, { key: 'a', header: 'Amount', align: 'right', cell: (o) => (beforeQuote(o) ? <span className="text-ink-mute">Not quoted</span> : inr(o.amount)), sort: (o) => o.amount }, { key: 's', header: 'Status', cell: (o) => <StatusBadge status={o.stage} />, sort: (o) => ORDER_STAGES.indexOf(o.stage), mobile: 'status' }, { key: 'at', header: 'Received', cell: (o) => <span className="whitespace-nowrap">{dateTime(o.createdAt)}</span>, sort: (o) => o.createdAt }]} />
    </Page>
  )
}

export function WalkIn() {
  const locations = useScoped('locations').filter((l) => l.status === 'Active'), customers = useCollection('customers'), addresses = useCollection('addresses'), city = useLookup('cities')
  const navigate = useNavigate(), { toast } = useFeedback()
  const at = (id: string) => locations.find((l) => l.id === id)
  return (
    <Page>
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Garments received at the counter">
          <EntityForm defaults={{ bagCount: 1, locationId: locations.length === 1 ? locations[0].id : '' }} fields={[
            { name: 'locationId', label: 'Receiving location', type: 'select', required: true, options: locations.map((l) => ({ value: l.id, label: `${l.name} (${l.type})` })), help: (v) => (at(v.locationId)?.type === 'Hub' ? 'Accepted from any area. Coverage is not checked for Hub walk-ins.' : at(v.locationId) ? 'Garments go to the Hub by an assigned rider. No processing here.' : undefined) },
            { name: 'customerId', label: 'Customer', type: 'select', required: true, options: customers.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` })), help: 'New customer? Add the profile first.' },
            { name: 'services', label: 'Services requested', type: 'multi', required: true, options: SERVICE_OPTIONS }, { name: 'garmentCount', label: 'Garments', type: 'number', min: 1, max: 200, step: 1, required: true }, { name: 'bagCount', label: 'Bags', type: 'number', min: 1, step: 1, required: true, help: 'One Bag ID covers them all.' }, { name: 'weightKg', label: 'Weight (kg)', type: 'number', min: 0.1, required: true }, { name: 'dueAt', label: 'Promised date', type: 'datetime-local', help: 'Leave empty if no date was promised.' },
            { name: 'homeDelivery', label: 'Deliver to the customer’s address', type: 'checkbox', wide: true, help: 'Otherwise the customer collects from this location.' },
            { name: 'addressId', label: 'Delivery address', type: 'select', required: true, wide: true, show: (v) => !!v.homeDelivery && !!v.customerId, options: (v) => addresses.filter((a) => a.customerId === v.customerId).map((a) => ({ value: a.id, label: `${a.label}: ${a.locality}, ${city(a.cityId)?.name} ${a.pin}` })), help: (v) => { const a = addresses.find((x) => x.id === v.addressId); return a && checkCoverage(a).message } },
          ]} onSubmit={(v) => { const id = registerWalkIn({ locationId: v.locationId, customerId: v.customerId, services: v.services, garmentCount: v.garmentCount, bagCount: v.bagCount, weightKg: v.weightKg, homeDelivery: !!v.homeDelivery, addressId: v.homeDelivery ? v.addressId : '', dueAt: v.dueAt ? fromLocalInput(v.dueAt) : null }); toast('Walk-in registered.'); navigate(`/orders/${id}`) }}>
            <div className="flex justify-between gap-2 border-t pt-4"><Button to="/customers/new">Add new customer</Button><Button type="submit" variant="primary">Register order</Button></div>
          </EntityForm>
        </Card>
        <Card title="What happens next"><ol className="list-decimal space-y-2.5 pl-5 text-ink-soft"><li>A Spoke order is transferred to the Hub with a recorded handover. A Hub order goes straight to inspection.</li><li>The Hub inspects every garment and prepares the final quotation.</li><li>The customer approves the quotation.</li><li>QR labels are issued and processing starts.</li></ol><Notice className="mt-4">No price is confirmed at the counter. Say clearly that any figure you give is an estimate.</Notice></Card>
      </div>
    </Page>
  )
}

const FLOW = ['Received', 'Inspection', 'Approval', 'Production', 'QC', 'Packing', 'Ready', 'Handed over']
const FLOW_AT: Record<string, string> = { 'Received at Spoke': 'Received', 'In Transit to Hub': 'Received', Inspection: 'Inspection', 'Awaiting Approval': 'Approval', 'In Production': 'Production', 'Quality Control': 'QC', Packing: 'Packing', Ready: 'Ready', 'Out for Delivery': 'Handed over' }
export const OrderProgress = ({ o }: { o: Order }) => (['Cancelled', 'Returned Unprocessed'].includes(o.stage) ? <Notice tone="danger">{o.stage === 'Cancelled' ? `Cancelled. ${o.cancelRequest}` : 'The customer rejected the quotation. Garments were returned unprocessed and Washinton bears the return cost.'}</Notice> : <Card><Stepper steps={FLOW} current={FLOW_AT[o.stage] ?? ''} done={o.stage === 'Delivered'} /></Card>)

export function OrderTimeline() {
  const orders = useScoped('orders'), customer = useLookup('customers'), [params, setParams] = useSearchParams()
  const o = orders.find((x) => x.id === params.get('order')) ?? orders.find((x) => x.stage === 'Ready') ?? orders[0]
  const [internal, setInternal] = useState(true)
  return (
    <Page actions={<Select aria-label="Order" className="sm:!w-80" value={o?.id} onChange={(e) => setParams({ order: e.target.value })} options={orders.map((x) => ({ value: x.id, label: `${x.code}, ${customer(x.customerId)?.name}` }))} />}>
      {o ? <><OrderProgress o={o} /><div className="grid items-start gap-5 xl:grid-cols-3"><Card className="xl:col-span-2" title="Events" actions={<Checkbox label="Show internal events" checked={internal} onChange={(e) => setInternal(e.target.checked)} />}><Timeline events={o.timeline.filter((e) => internal || !e.internal)} /></Card><Card title="What the customer sees" description="A short status, without internal detail"><p className="text-lg font-semibold">{customerStatus(o)}</p><div className="mt-4"><DescriptionList columns={1} items={[['Order', <OrderLink key="o" id={o.id} />], ['Customer', <CustomerName key="c" id={o.customerId} />], ['Return by', o.fulfilment], ['Promised', dateTime(o.dueAt)]]} /></div></Card></div></> : <EmptyState title="No orders in this view" />}
    </Page>
  )
}

export function OrderDetails() {
  const { id } = useParams(), o = useRecord('orders', id), pickup = useRecord('pickups', o?.pickupId), customer = useRecord('customers', o?.customerId), invoice = useCollection('invoices').find((v) => v.orderId === id)
  const garments = useCollection('garments').filter((g) => g.orderId === id), quotes = useCollection('quotations').filter((q) => q.orderId === id).sort((a, b) => b.version - a.version), addresses = useCollection('addresses').filter((a) => a.customerId === o?.customerId), spokes = useCollection('locations').filter((l) => l.cityId === o?.cityId && l.type === 'Spoke' && l.status === 'Active')
  const place = usePlaceName(), can = useCan(), navigate = useNavigate(), { confirm, attempt, toast } = useFeedback(), [change, setChange] = useState(false)
  if (!o || !customer) return <NotFound />
  const quote = quotes[0], release = releaseCheck(o), held = garments.filter((g) => g.stage === 'Held').length, edit = can('Orders', 'edit')
  const cancel = async () => {
    const { ok, reason } = await confirm({ title: 'Record a cancellation request?', body: 'If any garment is already in production, the order cannot be cancelled. The request and reply are still recorded.', confirmLabel: 'Record request', danger: true, reason: 'required' })
    if (ok) { let done = false; if (attempt(() => { done = requestCancellation(o, reason) })) toast(done ? 'Order cancelled.' : 'Request declined and recorded. Garments are already in production.', done ? 'success' : 'error') }
  }
  const next: Partial<Record<Order['stage'], [string, string]>> = { 'Received at Spoke': ['Create transfer', '/production/transfers'], 'In Transit to Hub': ['Complete handover', '/production/handover'], Inspection: ['Inspect garments', `/production/inspection?order=${o.id}`], 'Awaiting Approval': ['Record approval', '/quotations/approval'], 'In Production': ['Open stage board', '/production/stages'], 'Quality Control': ['Open QC', '/production/qc'], Packing: ['Scan and pack', `/production/packing?order=${o.id}`], Ready: ['Dispatch or hand over', o.fulfilment === 'Home Delivery' ? '/delivery/schedule' : '/delivery/collection'], 'Out for Delivery': ['Confirm delivery', '/delivery/confirm'] }
  const step = quote?.status === 'Approved' && o.stage === 'Awaiting Approval' ? (['Issue QR labels', '/production/qr'] as const) : next[o.stage]
  return (
    <Page title={o.code} description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={o.stage} />Received {dateTime(o.createdAt)}</span>} actions={<>{edit && isOpen(o) && <><Button onClick={cancel} variant="danger">Cancellation request</Button><Button onClick={() => setChange(true)}>Change fulfilment</Button></>}{step && <Button variant="primary" to={step[1]}>{step[0]}</Button>}</>}>
      <OrderProgress o={o} />
      {o.cancelRequest && o.stage !== 'Cancelled' && <Notice tone="warning">{o.cancelRequest}</Notice>}{held > 0 && <Notice tone="warning">{held} garment{held > 1 ? 's are' : ' is'} held for clarification. The approved garments continue.</Notice>}{o.linkedOrderId && <Notice>Supplementary order linked to <OrderLink id={o.linkedOrderId} />.</Notice>}
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          <Card title="Order"><DescriptionList columns={3} items={[['Customer', <CustomerName key="c" id={customer.id} link={can('Customers')} />], ['Intake', o.intake], ['Pickup request', pickup ? <button key="p" type="button" onClick={() => navigate(`/pickups/${pickup.id}`)}><TagId muted>{pickup.code}</TagId></button> : 'Not required for walk-ins'], ['Received at', place(o.receivingLocationId)], ['Processing Hub', place(o.hubId)], ['Return by', `${o.fulfilment}: ${place(o.destinationId)}`], ['Services', o.services.join(', ')], ['Garments and bags', `${o.garmentCount} garments, ${o.bagCount} bag${o.bagCount > 1 ? 's' : ''}`], ['Weight', kg(o.weightKg)], ['Promised', dateTime(o.dueAt)], ['Closed', date(o.closedAt)], ['Customer sees', customerStatus(o)]]} /></Card>
          <section><h2 className="mb-3 text-[15px] font-semibold">Garments</h2><DataTable rows={garments} pageSize={8} onRowClick={can('Garments') ? (g) => navigate(`/production/garments/${g.id}`) : undefined} emptyTitle="Garment records are not loaded" emptyText="The demo keeps garment-level records for open and recently closed orders." columns={[{ key: 'id', header: 'Garment ID', cell: (g) => (g.code ? <TagId>{g.code}</TagId> : <span className="text-ink-mute">No QR yet</span>), mobile: 'title' }, { key: 't', header: 'Garment', cell: (g) => `${g.type}${g.colour ? `, ${g.colour.toLowerCase()}` : ''}` }, { key: 's', header: 'Service', cell: (g) => g.service }, { key: 'c', header: 'Condition', cell: (g) => g.condition || 'Not inspected', mobile: 'hide' }, { key: 'st', header: 'Stage', cell: (g) => <StatusBadge status={g.qcStatus === 'Failed' ? 'Failed' : g.stage} label={g.qcStatus === 'Failed' ? 'QC failed' : undefined} />, mobile: 'status' }]} /></section>
        </div>
        <div className="min-w-0 space-y-5">
          <Card title="Quotation and payment">{quote ? <><div className="mb-3 flex items-center justify-between"><TagId muted>{quote.code}</TagId><StatusBadge status={quote.status} /></div><ul className="space-y-1.5 border-b pb-3">{quote.lines.map((l, i) => <li key={i} className="flex justify-between gap-3"><span>{l.qty} × {l.garment}<span className="block text-xs text-ink-mute">{l.service}</span></span><span className="tnum">{inr(l.amount)}</span></li>)}</ul><dl className="tnum mt-3 space-y-1.5"><div className="flex justify-between font-semibold"><dt>Total</dt><dd>{inr(quote.total)}</dd></div><div className="flex justify-between"><dt className="text-ink-mute">Paid</dt><dd>{inr(o.paid)}</dd></div><div className="flex justify-between"><dt className="text-ink-mute">Due</dt><dd className={release.due ? 'font-semibold' : ''}>{inr(release.due)}</dd></div></dl>{['Ready', 'Out for Delivery'].includes(o.stage) && <Notice className="mt-3" tone={release.ok ? 'success' : 'warning'}>{release.message}</Notice>}{invoice && can('Billing') && <Button className="mt-3 w-full" to={`/finance/invoices/${invoice.id}`}>{invoice.status === 'Draft' ? 'Review and issue invoice' : invoiceDue(invoice) ? 'Take payment' : 'View invoice'}</Button>}</> : o.amount ? <DescriptionList columns={1} items={[['Order value', inr(o.amount)], ['Paid', inr(o.paid)]]} /> : <EmptyState title="Not quoted yet">The Hub prepares the quotation after inspection.</EmptyState>}</Card>
          <Card title="Timeline"><Timeline events={o.timeline} /></Card>
        </div>
      </div>
      {change && <FormDialog title="Change fulfilment" subtitle="Tell the customer about any extra charge and get their confirmation" columns={1} defaults={{ fulfilment: o.fulfilment, addressId: addresses.find((a) => a.isDefault)?.id ?? '', spokeId: spokes[0]?.id ?? '' }} fields={[{ name: 'fulfilment', label: 'Return by', type: 'select', required: true, options: ['Home Delivery', 'Hub Collection', ...(spokes.length ? ['Spoke Collection'] : [])] }, { name: 'addressId', label: 'Delivery address', type: 'select', required: true, show: (v) => v.fulfilment === 'Home Delivery', options: addresses.map((a) => ({ value: a.id, label: `${a.label}: ${a.locality} ${a.pin}` })) }, { name: 'spokeId', label: 'Spoke', type: 'select', required: true, show: (v) => v.fulfilment === 'Spoke Collection', options: spokes.map((s) => ({ value: s.id, label: s.name })) }, { name: 'confirmed', label: 'The customer confirmed this change and any charge', type: 'checkbox' }]} submitLabel="Change fulfilment" success="Fulfilment changed." onClose={() => setChange(false)} onSubmit={(v) => changeFulfilment(o, v.fulfilment as Fulfilment, v.fulfilment === 'Home Delivery' ? v.addressId : v.spokeId, !!v.confirmed)} />}
    </Page>
  )
}
