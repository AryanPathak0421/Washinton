import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DataTable } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, OrderLink, Stepper, Timeline, TwoLine } from '@/components/domain/domain'
import { LiveMap } from '@/components/domain/LiveMap'
import { Directions, RiderPosition } from '@/components/domain/maps'
import { useFeedback } from '@/components/ui/overlay'
import { Avatar, Button, Card, DescriptionList, EmptyState, Notice } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { isRiderOnly, useCan, useCollection, useCurrentEmployee, useLookup, useRecord, useScheduleWarning, useScoped, useAddresses } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { NotFound } from '@/pages/NotFound'
import { assignPickup, cancelPickup, checkCoverage, collectPickup, createPickup, failPickup, startPickup, suggestSpoke, type PickupInput } from '@/services/customers.service'
import type { PickupRequest } from '@/types'
import { dateTime, fromLocalInput, inr, kg, toLocalInput } from '@/utils/format'
import { PICKUP_FAIL_REASONS, SERVICE_OPTIONS } from '@/utils/catalogue'

const isOpen = (p: PickupRequest) => ['Requested', 'Assigned', 'On the way', 'Picked up', 'Failed attempt'].includes(p.status)
/** Riders see only what is assigned to them. */
function usePickups() {
  const rows = useScoped('pickups'), me = useCurrentEmployee()
  return isRiderOnly(me) ? rows.filter((p) => p.riderId === me.id) : rows
}
export function RiderPicker(cityId: string) {
  return { name: 'riderId', label: 'Rider', type: 'select' as const, required: true, options: useCollection('employees').filter((e) => e.rider && e.status === 'Active' && e.cityId === cityId).map((e) => ({ value: e.id, label: `${e.name} (${e.rider!.vehicle}${e.rider!.onDuty ? ', on duty' : ', off duty'})` })) }
}
function AssignDialog({ p, onClose }: { p: PickupRequest; onClose: () => void }) {
  const rider = RiderPicker(p.cityId), warning = useScheduleWarning()
  return <FormDialog as="modal" size="sm" columns={1} title={p.riderId ? 'Reassign pickup' : 'Assign pickup'} subtitle={p.code} fields={[rider, { name: 'at', label: 'Pickup time', type: 'datetime-local', required: true, help: (v) => warning(p.hubId, v.at) ?? 'Keep within working hours and outside holidays.' }]} defaults={{ riderId: p.riderId ?? '', at: toLocalInput(p.scheduledAt) }} submitLabel="Assign rider" success="Rider assigned." onClose={onClose} onSubmit={(v) => assignPickup(p, v.riderId, fromLocalInput(v.at))} />
}
function NewPickup({ onClose }: { onClose: () => void }) {
  const customers = useCollection('customers'), addresses = useAddresses(), city = useLookup('cities'), hubs = useCollection('locations').filter((l) => l.type === 'Hub'), warning = useScheduleWarning(), navigate = useNavigate()
  return <FormDialog title="New pickup request" subtitle="Creates a request with its own Pickup ID, not an order" fields={[
    { name: 'customerId', label: 'Customer', type: 'select', required: true, wide: true, options: customers.map((c) => ({ value: c.id, label: `${c.name} (${c.code})${c.status === 'Blacklisted' ? ', blacklisted' : ''}`, disabled: c.status === 'Blacklisted' })) },
    { name: 'addressId', label: 'Pickup address', type: 'select', required: true, wide: true, show: (v) => !!v.customerId, options: (v) => addresses.filter((a) => a.customerId === v.customerId).map((a) => ({ value: a.id, label: `${a.label}: ${a.locality}, ${city(a.cityId)?.name} ${a.pin}` })), help: (v) => { const a = addresses.find((x) => x.id === v.addressId); if (!a) return 'The address decides the operating city and Hub.'; const c = checkCoverage(a); return c.ok ? `${c.message} Suggested Spoke: ${suggestSpoke(a.cityId, a.pin)?.name ?? 'none eligible, goes to the Hub'}.` : c.message } },
    { name: 'services', label: 'Services', type: 'multi', options: SERVICE_OPTIONS, required: true }, { name: 'at', label: 'Preferred time', type: 'datetime-local', required: true, help: (v) => { const a = addresses.find((x) => x.id === v.addressId); return warning(hubs.find((h) => h.cityId === a?.cityId)?.id, v.at) } }, { name: 'source', label: 'Requested through', type: 'select', options: ['Customer Care', 'Store Panel'], required: true },
  ]} defaults={{ source: 'Customer Care', at: toLocalInput(new Date(Date.now() + 3_600_000 * 4).toISOString()) }} submitLabel="Create request" success="Pickup request created." onClose={onClose} onSubmit={async (v) => { const id = await createPickup({ customerId: v.customerId, addressId: v.addressId, services: v.services, scheduledAt: fromLocalInput(v.at), source: v.source } as PickupInput); navigate(`/pickups/${id}`) }} />
}

export function PickupRequests() {
  const rows = usePickups(), address = useLookup('addresses'), employee = useLookup('employees'), customer = useLookup('customers'), navigate = useNavigate(), can = useCan()
  const [add, setAdd] = useState(false), [assign, setAssign] = useState<PickupRequest | null>(null)
  return (
    <Page actions={can('Pickups', 'create') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>New pickup request</Button>}>
      <Stats items={[{ label: 'Not assigned', value: rows.filter((p) => p.status === 'Requested').length, to: '/pickups/assignment' }, { label: 'With riders', value: rows.filter((p) => ['Assigned', 'On the way', 'Picked up'].includes(p.status)).length, to: '/pickups/tracking' }, { label: 'Failed attempts', value: rows.filter((p) => p.status === 'Failed attempt').length, tone: 'red' }, { label: 'Became orders', value: rows.filter((p) => p.orderId).length }]} />
      <DataTable rows={rows} tabs={[{ value: 'open', label: 'Open', match: isOpen }, { value: 'done', label: 'Handed over', match: (p) => p.status === 'Handed over at Hub' }, { value: 'cancelled', label: 'Cancelled', match: (p) => p.status === 'Cancelled' }, { value: 'all', label: 'All', match: () => true }]} searchText={(p) => `${p.code} ${customer(p.customerId)?.name} ${customer(p.customerId)?.mobile} ${address(p.addressId)?.locality}`} searchPlaceholder="Pickup ID, customer or locality" dateOf={(p) => p.scheduledAt} filters={[{ key: 'status', label: 'Status', options: ['Requested', 'Assigned', 'On the way', 'Picked up', 'Failed attempt'], match: (p, v) => p.status === v }, { key: 'src', label: 'Source', options: ['Customer PWA', 'Customer Care', 'Store Panel'], match: (p, v) => p.source === v }]} exportAs={{ name: 'Pickup requests', module: 'Pickups' }} onRowClick={(p) => navigate(`/pickups/${p.id}`)}
        columns={[{ key: 'code', header: 'Pickup ID', cell: (p) => <TagId muted>{p.code}</TagId>, sort: (p) => p.code, mobile: 'title' }, { key: 'c', header: 'Customer', cell: (p) => <CustomerName id={p.customerId} link={can('Customers')} /> }, { key: 'a', header: 'Locality', cell: (p) => address(p.addressId)?.locality }, { key: 'at', header: 'Scheduled', cell: (p) => dateTime(p.scheduledAt), sort: (p) => p.scheduledAt }, { key: 'r', header: 'Rider', cell: (p) => employee(p.riderId)?.name ?? '—' }, { key: 'o', header: 'Order ID', cell: (p) => <OrderLink id={p.orderId} /> }, { key: 's', header: 'Status', cell: (p) => <StatusBadge status={p.status} />, mobile: 'status' }]}
        actions={can('Pickups', 'create') ? (p) => (['Requested', 'Failed attempt'].includes(p.status) ? [{ label: p.status === 'Requested' ? 'Assign' : 'Reschedule', onClick: () => setAssign(p) }] : []) : undefined} />
      {add && <NewPickup onClose={() => setAdd(false)} />}{assign && <AssignDialog p={assign} onClose={() => setAssign(null)} />}
    </Page>
  )
}

export function PickupAssignment() {
  const rows = usePickups(), riders = useScoped('employees').filter((e) => e.rider && e.status === 'Active'), address = useLookup('addresses'), customer = useLookup('customers'), can = useCan()
  const [assign, setAssign] = useState<PickupRequest | null>(null)
  const waiting = rows.filter((p) => ['Requested', 'Failed attempt'].includes(p.status))
  const load = (id: string) => rows.filter((p) => p.riderId === id && ['Assigned', 'On the way'].includes(p.status))
  return (
    <Page>
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <section className="min-w-0 xl:col-span-2"><h2 className="mb-3 text-[15px] font-semibold">Waiting for a rider</h2>
          <DataTable rows={waiting} searchText={(p) => `${p.code} ${customer(p.customerId)?.name} ${address(p.addressId)?.locality}`} emptyTitle="Every pickup has a rider" columns={[{ key: 'code', header: 'Pickup ID', cell: (p) => <TagId muted>{p.code}</TagId>, mobile: 'title' }, { key: 'c', header: 'Customer', cell: (p) => <TwoLine top={customer(p.customerId)?.name} bottom={address(p.addressId)?.locality} /> }, { key: 'at', header: 'Wanted by', cell: (p) => dateTime(p.scheduledAt), sort: (p) => p.scheduledAt }, { key: 's', header: 'Status', cell: (p) => <StatusBadge status={p.status} />, mobile: 'status' }]} actions={can('Pickups', 'edit') ? (p) => [{ label: 'Assign', primary: true, onClick: () => setAssign(p) }] : undefined} />
        </section>
        <Card title="Rider load" description="Open pickups per rider">{riders.length ? <ul className="divide-y">{riders.map((r) => <li key={r.id} className="py-3 first:pt-0"><div className="flex items-center gap-2.5"><Avatar name={r.name} /><TwoLine top={r.name} bottom={r.rider!.vehicle} /><span className="ml-auto"><StatusBadge status={r.rider!.onDuty ? 'On duty' : 'Off duty'} /></span></div><ul className="mt-2 space-y-1 pl-10.5">{load(r.id).map((p) => <li key={p.id}><button type="button" className="flex min-h-8 w-full items-center justify-between gap-2 text-left text-[13px] hover:text-brand-700" onClick={() => setAssign(p)}><span>{address(p.addressId)?.locality}</span><span className="tnum text-ink-mute">{dateTime(p.scheduledAt)}</span></button></li>)}{!load(r.id).length && <li className="text-[13px] text-ink-mute">No open pickups</li>}</ul></li>)}</ul> : <EmptyState title="No riders in this view" />}</Card>
      </div>
      {assign && <AssignDialog p={assign} onClose={() => setAssign(null)} />}
    </Page>
  )
}

const STEPS = ['Requested', 'Assigned', 'On the way', 'Picked up', 'Handed over at Hub']
export function PickupTracking() {
  const rows = usePickups().filter((p) => ['Assigned', 'On the way', 'Picked up'].includes(p.status)), address = useLookup('addresses'), customer = useLookup('customers'), employee = useLookup('employees'), hubs = useCollection('locations').filter((l) => rows.some((p) => p.hubId === l.id)), navigate = useNavigate()
  return (
    <Page>
      {!rows.length && <Card><EmptyState title="No pickups under way">Assigned pickups appear here until they reach the Hub.</EmptyState></Card>}
      <LiveMap places={hubs} trips={rows.map((p) => ({ id: p.id, title: `${customer(p.customerId)?.name ?? 'Customer'}, ${p.code}`, to: address(p.addressId), rider: employee(p.riderId), onOpen: () => navigate(`/pickups/${p.id}`) }))} />
      <div className="grid gap-4 lg:grid-cols-2">{rows.map((p) => (
        <Card key={p.id}><button type="button" onClick={() => navigate(`/pickups/${p.id}`)} className="flex w-full flex-wrap items-start justify-between gap-2 text-left"><span><span className="block font-semibold">{customer(p.customerId)?.name}</span><span className="text-[13px] text-ink-mute">{address(p.addressId)?.locality} · {employee(p.riderId)?.name} · {dateTime(p.scheduledAt)}</span></span><TagId muted>{p.code}</TagId></button><div className="mt-4"><Stepper steps={STEPS} current={p.status} /></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><RiderPosition rider={employee(p.riderId)} /><Directions to={address(p.addressId)} /></div></Card>
      ))}</div>
    </Page>
  )
}

export function PickupDetails() {
  const { id } = useParams(), p = useRecord('pickups', id), address = useRecord('addresses', p?.addressId), customer = useRecord('customers', p?.customerId), rider = useRecord('employees', p?.riderId), city = useLookup('cities'), spoke = useRecord('locations', p?.spokeId), hub = useRecord('locations', p?.hubId)
  const can = useCan(), me = useCurrentEmployee(), { attempt } = useFeedback(), [dialog, setDialog] = useState<'assign' | 'collect' | 'fail' | 'cancel' | null>(null)
  if (!p || !address || !customer) return <NotFound />
  const edit = can('Pickups', 'edit'), riderOnly = isRiderOnly(me)
  return (
    <Page title={`Pickup ${p.code}`} description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={p.status} />{p.orderId ? <>Became order <OrderLink id={p.orderId} /></> : 'No order yet'}</span>}
      actions={edit && <>{['Requested', 'Assigned', 'Failed attempt'].includes(p.status) && !riderOnly && <Button onClick={() => setDialog('assign')}>{p.riderId ? 'Reassign' : 'Assign rider'}</Button>}{['Requested', 'Assigned'].includes(p.status) && !riderOnly && <Button variant="danger" onClick={() => setDialog('cancel')}>Cancel pickup</Button>}{p.status === 'Assigned' && <Button variant="primary" onClick={() => attempt(() => startPickup(p), 'Rider is on the way.')}>Start trip</Button>}{p.status === 'On the way' && <><Button variant="danger" onClick={() => setDialog('fail')}>Attempt failed</Button><Button variant="primary" onClick={() => setDialog('collect')}>Record collection</Button></>}{p.status === 'Picked up' && <Button variant="primary" to="/production/handover">Go to Hub handover</Button>}</>}>
      {!['Cancelled', 'Failed attempt'].includes(p.status) ? <Card><Stepper steps={STEPS} current={p.status} done={p.status === 'Handed over at Hub'} /></Card> : <Notice tone="danger">{p.failReason}</Notice>}
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card title="Request"><DescriptionList columns={3} items={[['Customer', <CustomerName key="c" id={customer.id} link={can('Customers')} />], ['Mobile', customer.mobile], ['Source', p.source], ['Address', <span key="a">{address.line}, {address.locality} {address.pin} <Directions to={address} /></span>], ['City', city(p.cityId)?.name], ['Scheduled', dateTime(p.scheduledAt)], ['Services', p.services.join(', ')], ['Processing Hub', hub?.name], ['Suggested Spoke', spoke?.name ?? 'None eligible']]} />{isOpen(p) && <LiveMap bare trips={[{ id: p.id, title: customer.name, to: address, rider: p.status === 'On the way' ? rider : undefined }]} />}</Card>
          <Card title="Collection" description="Weight and price are provisional until Hub inspection"><DescriptionList columns={3} items={[['Rider', rider?.name ?? 'Not assigned'], ['Bag ID', <TagId key="b" muted>{p.bagId}</TagId>], ['Weight', p.estWeightKg ? kg(p.estWeightKg) : '—'], ...(riderOnly ? [] : [['Rider estimate', p.estAmount ? inr(p.estAmount) : '—'] as [string, string]])]} /></Card>
        </div>
        <Card title="Timeline"><Timeline events={p.timeline} /></Card>
      </div>
      {dialog === 'assign' && <AssignDialog p={p} onClose={() => setDialog(null)} />}
      {dialog === 'collect' && <FormDialog as="modal" size="sm" columns={1} title="Record collection" subtitle="One Bag ID is generated for this collection" fields={[{ name: 'weight', label: 'Weight (kg)', type: 'number', min: 0.1, required: true }, { name: 'bags', label: 'Number of bags', type: 'number', min: 1, step: 1, required: true }, { name: 'estimate', label: 'Provisional estimate (₹)', type: 'number', min: 0, help: 'Not final. The Hub sends the quotation.' }]} defaults={{ bags: 1 }} submitLabel="Save collection" success="Collected. Hand over at the Hub next." onClose={() => setDialog(null)} onSubmit={(v) => collectPickup(p, { weightKg: v.weight, bags: v.bags, estimate: Number.isFinite(v.estimate) ? v.estimate : null })} />}
      {(dialog === 'fail' || dialog === 'cancel') && <FormDialog as="modal" size="sm" columns={1} title={dialog === 'fail' ? 'Record failed attempt' : 'Cancel pickup'} fields={[{ name: 'reason', label: 'Reason', type: 'select', required: true, options: dialog === 'fail' ? PICKUP_FAIL_REASONS : ['Cancelled by customer', 'Duplicate request', 'Outside coverage'] }]} submitLabel={dialog === 'fail' ? 'Save attempt' : 'Cancel pickup'} success={dialog === 'fail' ? 'Attempt recorded. Reschedule when the customer is ready.' : 'Pickup cancelled.'} onClose={() => setDialog(null)} onSubmit={(v) => (dialog === 'fail' ? failPickup : cancelPickup)(p, v.reason)} />}
    </Page>
  )
}
