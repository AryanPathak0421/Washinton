import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChartCard } from '@/components/charts/charts'
import { DataTable, type Column } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, OrderLink, Stepper, TwoLine, UpdatedAt } from '@/components/domain/domain'
import { LiveMap } from '@/components/domain/LiveMap'
import { Directions, RiderPosition } from '@/components/domain/maps'
import { OtpInput } from '@/components/ui/OtpInput'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { Avatar, Button, Card, Checkbox, DescriptionList, EmptyState, Field, Input, Notice } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { isRiderOnly, useCan, useCollection, useCurrentEmployee, useHolidayCovers, useLookup, useNow, usePlaceName, useScheduleWarning, useScope, useScoped, useWorkingHours, weekdayOf, useCashPlaces } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { confirmCollection, confirmDelivery, failDelivery, issueOtp, receiveRiderCash, releaseCheck, scheduleDelivery, setDuty, startDelivery } from '@/services/operations.service'
import type { Delivery, Employee, Order } from '@/types'
import { date, dateTime, fromLocalInput, inr, isoDay, maskMobile, plural, shortDate, time, toLocalInput } from '@/utils/format'
import { DELIVERY_FAIL_REASONS } from '@/utils/catalogue'
import { trend } from '@/utils/metrics'
import { presetRange } from '@/utils/range'

/** Riders see only the deliveries assigned to them. */
function useDeliveries() {
  const rows = useScoped('deliveries'), me = useCurrentEmployee()
  return isRiderOnly(me) ? rows.filter((d) => d.riderId === me.id) : rows
}
function useColumns(): Column<Delivery>[] {
  const order = useLookup('orders'), employee = useLookup('employees'), address = useLookup('addresses')
  return [
    { key: 'c', header: 'Delivery', cell: (d) => <TagId muted>{d.code}</TagId>, sort: (d) => d.code, mobile: 'title' }, { key: 'o', header: 'Order', cell: (d) => <OrderLink id={d.orderId} /> }, { key: 'u', header: 'Customer', cell: (d) => <TwoLine top={<CustomerName id={d.customerId} link={false} />} bottom={address(order(d.orderId)?.destinationId)?.locality ?? ''} /> },
    { key: 'r', header: 'Rider', cell: (d) => employee(d.riderId)?.name ?? '—', sort: (d) => employee(d.riderId)?.name ?? '' }, { key: 'at', header: 'Scheduled', cell: (d) => (d.status === 'To schedule' ? '—' : dateTime(d.scheduledAt)), sort: (d) => d.scheduledAt }, { key: 's', header: 'Status', cell: (d) => <StatusBadge status={d.status} />, mobile: 'status' },
  ]
}
function ScheduleDialog({ d, onClose }: { d: Delivery; onClose: () => void }) {
  const riders = useCollection('employees').filter((e) => e.rider && e.status === 'Active' && e.cityId === d.cityId), warning = useScheduleWarning()
  return <FormDialog as="modal" size="sm" columns={1} title={d.status === 'Failed attempt' ? 'Reschedule delivery' : d.riderId ? 'Change delivery' : 'Schedule delivery'} subtitle={d.code} fields={[{ name: 'riderId', label: 'Rider', type: 'select', required: true, options: riders.map((r) => ({ value: r.id, label: `${r.name} (${r.rider!.onDuty ? 'on duty' : 'off duty'})` })) }, { name: 'at', label: 'Delivery time', type: 'datetime-local', required: true, help: (v) => warning(d.hubId, v.at) ?? 'Agree the time with the customer by phone.' }]} defaults={{ riderId: d.riderId ?? '', at: toLocalInput(new Date(Math.max(Date.now() + 3_600_000, new Date(d.scheduledAt).getTime())).toISOString()) }} submitLabel="Schedule" success="Delivery scheduled." onClose={onClose} onSubmit={(v) => scheduleDelivery(d, v.riderId, fromLocalInput(v.at))} />
}

export function DeliveryDashboard() {
  const rows = useDeliveries(), orders = useLookup('orders'), { now, refresh } = useNow(), riders = useScoped('employees').filter((e) => e.rider && e.status === 'Active'), columns = useColumns(), navigate = useNavigate()
  const n = (s: Delivery['status']) => rows.filter((d) => d.status === s).length, done = rows.filter((d) => d.status === 'Delivered'), today = isoDay(new Date())
  const todays = rows.filter((d) => d.status !== 'To schedule' && isoDay(d.scheduledAt) === today)
  return (
    <Page actions={<UpdatedAt now={now} refresh={refresh} />}>
      <Stats items={[{ label: 'To schedule', value: n('To schedule'), to: '/delivery/schedule' }, { label: 'Scheduled', value: n('Scheduled'), to: '/delivery/assignments' }, { label: 'Out for delivery', value: n('Out for delivery'), to: '/delivery/tracking' }, { label: 'Failed attempts', value: n('Failed attempt'), to: '/delivery/failed', tone: n('Failed attempt') ? 'red' : undefined }]} />
      <div className="grid gap-5 xl:grid-cols-3">
        <ChartCard className="xl:col-span-2" title="Completed deliveries" description="Last 30 days" kind="bar" data={trend(done, (d) => d.deliveredAt!, presetRange('30'), { delivered: (g) => g.length })} x="label" xLabel="Day" series={[{ key: 'delivered', label: 'Delivered', color: 'var(--chart-1)' }]} />
        <Card title="Rider load" actions={<Button size="sm" to="/delivery/riders">All riders</Button>}>{riders.length ? <ul className="divide-y">{riders.map((r) => { const open = rows.filter((d) => d.riderId === r.id && d.status !== 'Delivered').length; return <li key={r.id} className="flex items-center gap-3 py-2.5 first:pt-0"><Avatar name={r.name} /><TwoLine top={r.name} bottom={plural(open, 'open delivery', 'open deliveries')} /><span className="ml-auto"><StatusBadge status={r.rider!.onDuty ? 'On duty' : 'Off duty'} /></span></li> })}</ul> : <EmptyState title="No riders here" />}</Card>
      </div>
      <section><h2 className="mb-3 text-[15px] font-semibold">Today</h2><DataTable rows={todays} columns={columns} onRowClick={(d) => navigate(`/orders/${orders(d.orderId)?.id}`)} emptyTitle="No deliveries planned for today" /></section>
    </Page>
  )
}
export function DeliveryAssignments() {
  const rows = useDeliveries(), columns = useColumns(), can = useCan(), { attempt } = useFeedback(), [edit, setEdit] = useState<Delivery | null>(null), order = useLookup('orders'), customer = useLookup('customers'), riders = useScoped('employees').filter((e) => e.rider)
  return (
    <Page>
      <DataTable rows={rows} columns={columns} tabs={[{ value: 'open', label: 'Open', match: (d) => d.status !== 'Delivered' }, { value: 'none', label: 'No rider', match: (d) => !d.riderId }, { value: 'done', label: 'Delivered', match: (d) => d.status === 'Delivered' }]} searchText={(d) => `${d.code} ${order(d.orderId)?.code} ${customer(d.customerId)?.name}`} searchPlaceholder="Delivery, order or customer" dateOf={(d) => d.scheduledAt} filters={[{ key: 'r', label: 'Rider', options: riders.map((r) => ({ value: r.id, label: r.name })), match: (d, v) => d.riderId === v }]} exportAs={{ name: 'Deliveries', module: 'Delivery' }} actions={can('Delivery', 'edit') ? (d) => (['To schedule', 'Scheduled', 'Failed attempt'].includes(d.status) ? [{ label: d.riderId ? 'Reassign' : 'Assign', onClick: () => setEdit(d) }, ...(d.status === 'Scheduled' ? [{ label: 'Start trip', primary: true, onClick: () => { attempt(() => startDelivery(d), `${d.code} is out for delivery.`) } }] : [])] : []) : undefined} />
      {edit && <ScheduleDialog d={edit} onClose={() => setEdit(null)} />}
    </Page>
  )
}
export function DeliverySchedule() {
  const rows = useDeliveries(), employee = useLookup('employees'), order = useLookup('orders'), address = useLookup('addresses'), holidays = useCollection('holidays'), covers = useHolidayCovers(), hoursOf = useWorkingHours(), { cityId } = useScope(), hubs = useCollection('locations').filter((l) => l.type === 'Hub' && (cityId === 'all' ? l.status === 'Active' : l.cityId === cityId)), columns = useColumns(), can = useCan(), [edit, setEdit] = useState<Delivery | null>(null)
  const days = Array.from({ length: 7 }, (_, i) => isoDay(new Date(Date.now() + i * 86_400_000)))
  return (
    <Page>
      <section><h2 className="mb-3 text-[15px] font-semibold">Waiting for a time</h2><DataTable rows={rows.filter((d) => ['To schedule', 'Failed attempt'].includes(d.status))} columns={columns} pageSize={5} emptyTitle="Every delivery has a time" actions={can('Delivery', 'edit') ? (d) => [{ label: d.status === 'Failed attempt' ? 'Reschedule' : 'Schedule', primary: true, onClick: () => setEdit(d) }] : undefined} /></section>
      <section><h2 className="mb-3 text-[15px] font-semibold">Next 7 days</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">{days.map((day) => {
          const list = rows.filter((d) => d.status === 'Scheduled' && isoDay(d.scheduledAt) === day).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)), name = weekdayOf(day), at = hubs.map((l) => { const h = holidays.find((x) => x.date === day && covers(x, l.id)), w = hoursOf(l.id).find((x) => x.day === name)!; return { hub: l.name, off: h?.name, shut: !!h || w.closed, text: h?.name ?? (w.closed ? 'Closed' : `${w.open} to ${w.close}`) } })
          const same = new Set(at.map((x) => x.text)).size === 1, shut = same && at[0].shut, some = at.filter((x) => x.off).map((x) => `${x.hub}: ${x.off}`).join(', ')
          return <div key={day} className={`min-h-36 rounded-xl border p-3 ${shut ? 'bg-canvas' : 'bg-white shadow-card'}`}><p className="font-semibold">{name.slice(0, 3)} {shortDate(`${day}T12:00:00Z`)}</p><p className="mb-2 text-xs text-ink-mute">{same ? at[0].text : some || 'Hours differ by Hub'}</p><ul className="space-y-1.5">{list.map((d) => <li key={d.id}><button type="button" disabled={!can('Delivery', 'edit')} onClick={() => setEdit(d)} className="w-full rounded-lg border-l-3 border-brand-500 bg-brand-50 px-2 py-1.5 text-left text-[13px] hover:bg-brand-100"><span className="tnum font-semibold">{time(d.scheduledAt)}</span> {address(order(d.orderId)?.destinationId)?.locality}<span className="block text-xs text-ink-mute">{employee(d.riderId)?.name}</span></button></li>)}{!list.length && !shut && <li className="text-[13px] text-ink-mute">Free</li>}</ul></div>
        })}</div>
      </section>
      <Notice>Customer Care agrees delivery times with customers. Automated self-scheduling is not part of this release.</Notice>
      {edit && <ScheduleDialog d={edit} onClose={() => setEdit(null)} />}
    </Page>
  )
}
const STEPS = ['To schedule', 'Scheduled', 'Out for delivery', 'Delivered']
export function DeliveryTracking() {
  const rows = useDeliveries().filter((d) => ['Scheduled', 'Out for delivery'].includes(d.status)).sort((a, b) => b.status.localeCompare(a.status) || a.scheduledAt.localeCompare(b.scheduledAt)), employee = useLookup('employees'), order = useLookup('orders'), address = useLookup('addresses'), customer = useLookup('customers'), can = useCan(), { attempt } = useFeedback(), navigate = useNavigate()
  return (
    <Page>
      {!rows.length && <Card><EmptyState title="Nothing on the road">Scheduled deliveries appear here.</EmptyState></Card>}
      <LiveMap trips={rows.map((d) => ({ id: d.id, title: `${customer(d.customerId)?.name ?? 'Customer'}, ${order(d.orderId)?.code ?? ''}`, to: address(order(d.orderId)?.destinationId), rider: employee(d.riderId), onOpen: () => navigate(`/orders/${d.orderId}`) }))} />
      <div className="grid gap-4 lg:grid-cols-2">{rows.map((d) => <Card key={d.id}><div className="flex flex-wrap items-start justify-between gap-2"><TwoLine top={<CustomerName id={d.customerId} link={false} />} bottom={`${address(order(d.orderId)?.destinationId)?.locality}, ${employee(d.riderId)?.name}, ${dateTime(d.scheduledAt)}`} /><OrderLink id={d.orderId} /></div><div className="mt-4"><Stepper steps={STEPS} current={d.status} /></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><RiderPosition rider={employee(d.riderId)} /><Directions to={address(order(d.orderId)?.destinationId)} /></div>{can('Delivery', 'edit') && <div className="mt-4 flex justify-end">{d.status === 'Scheduled' ? <Button size="sm" onClick={() => attempt(() => startDelivery(d), 'Rider is out for delivery.')}>Start trip</Button> : <Button size="sm" variant="primary" onClick={() => navigate('/delivery/confirm')}>Confirm delivery</Button>}</div>}</Card>)}</div>
    </Page>
  )
}

function OtpDialog({ d, onClose }: { d: Delivery; onClose: () => void }) {
  const [otp, setOtp] = useState(''), [name, setName] = useState(''), { attempt } = useFeedback(), customer = useLookup('customers')(d.customerId), order = useLookup('orders')(d.orderId)!, invoice = useCollection('invoices').find((v) => v.orders.some((x) => x.id === d.orderId)), release = releaseCheck(order), navigate = useNavigate(), me = useCurrentEmployee(), [spoken, setSpoken] = useState('')
  // The office reads the OTP to the customer on the phone. The rider must hear it from the customer.
  const send = (readOut: boolean) => attempt(async () => { const r = await issueOtp(d, readOut); setSpoken(r.otp ?? '') }, readOut ? 'New OTP ready to read out.' : 'OTP sent to the customer.')
  return (
    <Modal size="sm" title="Confirm delivery" subtitle={order.code} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!release.ok || otp.length < 6 || !name.trim()} onClick={async () => { if (await attempt(() => confirmDelivery(d, otp, name), 'Delivered.')) onClose() }}>Confirm delivery</Button></>}>
      <div className="space-y-4">
        <Notice tone={release.ok ? 'success' : 'danger'} action={!release.ok && invoice && <Button size="sm" onClick={() => navigate(`/finance/invoices/${invoice.id}`)}>Take payment</Button>}>{release.ok ? release.message : `${inr(release.due)} due. ${release.message}`}</Notice>
        <div><p className="mb-1.5 text-[13px] font-medium text-ink-soft">{d.otpSent ? 'OTP given to' : 'OTP for'} {maskMobile(customer?.mobile ?? '')}</p><OtpInput label="Delivery OTP" value={otp} onChange={setOtp} />{spoken && <Notice className="mt-2">Call {customer?.mobile} and read out <span className="font-mono font-semibold">{spoken}</span>. The rider hears it from the customer and confirms from their own account.</Notice>}
          <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" onClick={() => send(false)}>{d.otpSent ? 'Send again' : 'Send OTP'}</Button>{!isRiderOnly(me) && d.riderId !== me.id && <Button size="sm" onClick={() => send(true)}>Read out by phone</Button>}</div></div>
        <Field label="Received by" required htmlFor="recv" help="The customer or an alternate receiver."><Input id="recv" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
export function DeliveryConfirmation() {
  const rows = useDeliveries(), columns = useColumns(), order = useLookup('orders'), can = useCan(), [otp, setOtp] = useState<Delivery | null>(null), [fail, setFail] = useState<Delivery | null>(null)
  return (
    <Page>
      <DataTable rows={rows} tabs={[{ value: 'out', label: 'To confirm', match: (d) => d.status === 'Out for delivery' }, { value: 'done', label: 'Delivered', match: (d) => d.status === 'Delivered' }]} searchText={(d) => `${d.code} ${order(d.orderId)?.code}`} searchPlaceholder="Delivery or order" emptyTitle="Nothing out for delivery" columns={[...columns, { key: 'p', header: 'Due', align: 'right', cell: (d) => { const r = releaseCheck(order(d.orderId)!); return r.due ? inr(r.due) : 'Paid' } }, { key: 'otp', header: 'OTP', cell: (d) => (d.otpVerified ? <StatusBadge status="Verified" /> : '—'), mobile: 'hide' }]} actions={can('Delivery', 'edit') ? (d) => (d.status === 'Out for delivery' ? [{ label: 'Attempt failed', danger: true, onClick: () => setFail(d) }, { label: 'Enter OTP', primary: true, onClick: () => setOtp(d) }] : []) : undefined} />
      {otp && <OtpDialog d={otp} onClose={() => setOtp(null)} />}
      {fail && <FormDialog as="modal" size="sm" columns={1} title="Record failed attempt" subtitle="The order stays undelivered until it is rescheduled" fields={[{ name: 'reason', label: 'Reason', type: 'select', options: DELIVERY_FAIL_REASONS, required: true }]} submitLabel="Save attempt" success="Attempt recorded. Customer Care will reschedule." onClose={() => setFail(null)} onSubmit={(v) => failDelivery(fail, v.reason)} />}
    </Page>
  )
}
export function FailedDeliveries() {
  const rows = useDeliveries().filter((d) => d.attempts.length), columns = useColumns(), can = useCan(), [edit, setEdit] = useState<Delivery | null>(null)
  const last = (d: Delivery) => d.attempts[d.attempts.length - 1]
  return (
    <Page>
      <DataTable rows={rows} tabs={[{ value: 'open', label: 'To reschedule', match: (d) => d.status === 'Failed attempt' }, { value: 'all', label: 'All with failed attempts', match: () => true }]} filters={[{ key: 'r', label: 'Reason', options: DELIVERY_FAIL_REASONS, match: (d, v) => d.attempts.some((a) => a.reason === v) }]} exportAs={{ name: 'Failed deliveries', module: 'Delivery' }} emptyTitle="No failed attempts" columns={[...columns.filter((c) => c.key !== 'at'), { key: 'reason', header: 'Last reason', cell: (d) => last(d).reason }, { key: 'n', header: 'Attempts', align: 'right', cell: (d) => d.attempts.length }, { key: 'l', header: 'Last attempt', cell: (d) => dateTime(last(d).at) }]} actions={can('Delivery', 'edit') ? (d) => (d.status === 'Failed attempt' ? [{ label: 'Reschedule', primary: true, onClick: () => setEdit(d) }] : []) : undefined} />
      {edit && <ScheduleDialog d={edit} onClose={() => setEdit(null)} />}
    </Page>
  )
}

export function Collection() {
  const orders = useScoped('orders').filter((o) => o.fulfilment !== 'Home Delivery' && ['Ready', 'Delivered'].includes(o.stage)), place = usePlaceName(), customer = useLookup('customers'), can = useCan(), [open, setOpen] = useState<Order | null>(null)
  const here = (o: Order) => o.locationId === o.destinationId
  return (
    <Page>
      <DataTable rows={orders} tabs={[{ value: 'wait', label: 'Waiting for customer', match: (o) => o.stage === 'Ready' && here(o) }, { value: 'transit', label: 'Not at Spoke yet', match: (o) => o.stage === 'Ready' && !here(o) }, { value: 'done', label: 'Collected', match: (o) => o.stage === 'Delivered' }]} searchText={(o) => `${o.code} ${customer(o.customerId)?.name} ${customer(o.customerId)?.mobile}`} searchPlaceholder="Order, customer or mobile" filters={[{ key: 'f', label: 'Type', options: ['Hub Collection', 'Spoke Collection'], match: (o, v) => o.fulfilment === v }]} exportAs={{ name: 'Collections', module: 'Delivery' }} emptyTitle="No orders waiting" columns={[{ key: 'c', header: 'Order', cell: (o) => <OrderLink id={o.id} />, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (o) => <TwoLine top={<CustomerName id={o.customerId} link={false} />} bottom={customer(o.customerId)?.mobile} /> }, { key: 'l', header: 'Collect from', cell: (o) => place(o.destinationId) }, { key: 'g', header: 'Garments', align: 'right', cell: (o) => o.garmentCount }, { key: 'd', header: 'Due', align: 'right', cell: (o) => { const r = releaseCheck(o); return r.due ? inr(r.due) : 'Paid' } }, { key: 's', header: 'Status', cell: (o) => <StatusBadge status={o.stage === 'Delivered' ? 'Completed' : here(o) ? 'Ready' : 'Pending'} label={o.stage === 'Delivered' ? `Collected ${date(o.closedAt)}` : here(o) ? 'Ready to hand over' : 'Awaiting transfer'} />, mobile: 'status' }]} actions={can('Delivery', 'edit') ? (o) => (o.stage === 'Ready' && here(o) ? [{ label: 'Hand over', primary: true, onClick: () => setOpen(o) }] : []) : undefined} />
      {open && <CollectDialog o={open} onClose={() => setOpen(null)} />}
    </Page>
  )
}
function CollectDialog({ o, onClose }: { o: Order; onClose: () => void }) {
  const customer = useLookup('customers')(o.customerId), release = releaseCheck(o), invoice = useCollection('invoices').find((v) => v.orders.some((x) => x.id === o.id)), navigate = useNavigate(), { attempt } = useFeedback(), [ok, setOk] = useState(false), [name, setName] = useState(''), [count, setCount] = useState('')
  return (
    <Modal size="sm" title="Hand over order" subtitle={o.code} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!release.ok || !ok || !name.trim() || !count} onClick={async () => { if (await attempt(() => confirmCollection(o, { mobileVerified: ok, collector: name, count: Number(count) }), 'Order handed over.')) onClose() }}>Complete handover</Button></>}>
      <div className="space-y-4">
        <Notice tone={release.ok ? 'success' : 'danger'} action={!release.ok && invoice && <Button size="sm" onClick={() => navigate(`/finance/invoices/${invoice.id}`)}>Take payment</Button>}>{release.ok ? release.message : `${inr(release.due)} due. ${release.message}`}</Notice>
        <DescriptionList items={[['Customer', customer?.name], ['Registered mobile', customer?.mobile]]} /><Checkbox label="I checked the registered mobile and order details" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        <Field label="Collector’s name" required htmlFor="coll"><Input id="coll" value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Garments counted" required htmlFor="cnt"><Input id="cnt" type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} /></Field>
        <p className="text-[13px] text-ink-mute">An OTP is not required for collection at a Hub or Spoke.</p>
      </div>
    </Modal>
  )
}

export function Riders() {
  const me = useCurrentEmployee(), rows = useScoped('employees').filter((e) => e.rider && (!isRiderOnly(me) || e.id === me.id)), city = useLookup('cities'), deliveries = useCollection('deliveries'), pickups = useCollection('pickups'), can = useCan(), { attempt } = useFeedback(), [cash, setCash] = useState<Employee | null>(null), places = useCashPlaces()
  return (
    <Page>
      <Stats items={[{ label: 'Riders', value: rows.length }, { label: 'On duty', value: rows.filter((r) => r.rider!.onDuty).length }, { label: 'Cash with riders', value: inr(rows.reduce((s, r) => s + r.rider!.cashInHand, 0)), hint: 'Hand over daily at the Hub' }, { label: 'Open tasks', value: deliveries.filter((d) => d.riderId && rows.some((r) => r.id === d.riderId) && d.status !== 'Delivered').length + pickups.filter((p) => rows.some((r) => r.id === p.riderId) && ['Assigned', 'On the way'].includes(p.status)).length }]} />
      <DataTable rows={rows} searchText={(r) => `${r.name} ${r.mobile}`} searchPlaceholder="Rider name or mobile" exportAs={{ name: 'Riders', module: 'Delivery' }} columns={[{ key: 'n', header: 'Rider', cell: (r) => <span className="flex items-center gap-2.5"><Avatar name={r.name} /><TwoLine top={r.name} bottom={r.mobile} /></span>, sort: (r) => r.name, mobile: 'title' }, { key: 'c', header: 'City', cell: (r) => city(r.cityId)?.name }, { key: 'v', header: 'Vehicle', cell: (r) => r.rider!.vehicle }, { key: 'p', header: 'Pickups', align: 'right', cell: (r) => pickups.filter((p) => p.riderId === r.id && ['Assigned', 'On the way'].includes(p.status)).length }, { key: 'd', header: 'Deliveries', align: 'right', cell: (r) => deliveries.filter((d) => d.riderId === r.id && d.status !== 'Delivered').length }, { key: 'm', header: 'Cash in hand', align: 'right', cell: (r) => inr(r.rider!.cashInHand), sort: (r) => r.rider!.cashInHand }, { key: 's', header: 'Duty', cell: (r) => <StatusBadge status={r.status !== 'Active' ? r.status : r.rider!.onDuty ? 'On duty' : 'Off duty'} label={r.rider!.onDuty ? `On duty since ${time(r.rider!.workStartedAt)}` : undefined} />, mobile: 'status' }]} actions={can('Delivery', 'edit') ? (r) => (r.status !== 'Active' ? [] : [{ label: r.rider!.onDuty ? 'End work' : 'Start work', onClick: () => attempt(() => setDuty(r.id, !r.rider!.onDuty), r.rider!.onDuty ? `${r.name} ended work.` : `${r.name} started work.`) }, ...(r.rider!.cashInHand > 0 && r.id !== me.id && can('Billing', 'edit') ? [{ label: 'Receive cash', onClick: () => setCash(r) }] : [])]) : undefined} emptyTitle="No riders here" />
      <Notice>UPI payments go to a Washinton business account, never to a rider’s personal account.</Notice>
      {cash && <FormDialog as="modal" size="sm" columns={1} title={`Receive cash from ${cash.name}`} subtitle={`Expected ${inr(cash.rider!.cashInHand)}`} fields={[{ name: 'amount', label: 'Cash counted (₹)', type: 'number', min: 1, required: true }, ...(places.length ? [{ name: 'locationId', label: 'Put into the drawer of', type: 'select' as const, options: places, required: true }] : [])]} submitLabel="Record handover" success="Cash handover recorded in today’s closing." onClose={() => setCash(null)} onSubmit={(v) => receiveRiderCash(cash.id, v.amount, v.locationId || null)} />}
    </Page>
  )
}
