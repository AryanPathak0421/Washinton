import { Download } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChartCard, type Series } from '@/components/charts/charts'
import { DataTable, type Column } from '@/components/data/DataTable'
import { DateRangePicker } from '@/components/data/DateRangePicker'
import { Stats, type Stat } from '@/components/data/Stats'
import { CustomerName, OrderLink, TwoLine } from '@/components/domain/domain'
import { useFeedback } from '@/components/ui/overlay'
import { Button, Card, EmptyState, Notice, Progress, Select } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, usePlaceName, useScope, useScoped, useStages } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { invoiceDue } from '@/services/operations.service'
import { callBlob, download } from '@/services/api'
import type { Order, PermissionModule } from '@/types'
import { date, dateTime, inr, inrCompact, number } from '@/utils/format'
import { SERVICE_OPTIONS } from '@/utils/catalogue'
import { groupBy, isOpen, revenueOf, sum, trend } from '@/utils/metrics'
import { inRange, presetRange, rangeLabel, type DateRange } from '@/utils/range'

const one = (key: string, label: string): Series[] => [{ key, label, color: 'var(--chart-1)' }]
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')
const count = <T,>(list: T[], key: (x: T) => string, name: string) => [...groupBy(list, key)].map(([k, l]) => ({ [name]: k, total: l.length }) as Record<string, string | number>).sort((a, b) => Number(b.total) - Number(a.total))

/** Shared report state: date range and service filter. City and location come from the top bar. */
function useReport(preset = '90') {
  const [range, setRange] = useState<DateRange>(() => presetRange(preset)), [service, setService] = useState('')
  const orders = useScoped('orders').filter((o) => !service || o.services.includes(service))
  return { range, setRange, service, setService, orders, inPeriod: orders.filter((o) => inRange(o.createdAt, range)) }
}
function Report({ r, services = true, stats, children }: { r: ReturnType<typeof useReport>; name: string; services?: boolean; stats?: Stat[]; children: ReactNode }) {
  const { label } = useScope()
  return (
    <Page actions={<><DateRangePicker value={r.range} onChange={r.setRange} allowAll={false} />{services && <Select aria-label="Service" className="sm:!w-40" placeholder="All services" value={r.service} onChange={(e) => r.setService(e.target.value)} options={SERVICE_OPTIONS} />}</>}>
      <p className="text-[13px] text-ink-mute">Showing {label}, {rangeLabel(r.range).toLowerCase()}{r.service && `, ${r.service}`}. Generated {dateTime(new Date().toISOString())}.</p>
      {stats && <Stats items={stats} />}{children}
    </Page>
  )
}
const OrderRows = ({ rows }: { rows: Order[] }) => {
  const navigate = useNavigate(), city = useLookup('cities')
  return <section><h2 className="mb-3 text-[15px] font-semibold">Detail</h2><DataTable exportAs={{ name: 'Report orders', module: 'Reports' }} rows={rows} onRowClick={(o) => navigate(`/orders/${o.id}`)} searchText={(o) => o.code} searchPlaceholder="Order ID" columns={[{ key: 'c', header: 'Order', cell: (o) => <TagId>{o.code}</TagId>, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (o) => <CustomerName id={o.customerId} link={false} /> }, { key: 'ci', header: 'City', cell: (o) => city(o.cityId)?.name, sort: (o) => o.cityId }, { key: 'i', header: 'Intake', cell: (o) => o.intake, sort: (o) => o.intake }, { key: 'g', header: 'Garments', align: 'right', cell: (o) => o.garmentCount, sort: (o) => o.garmentCount }, { key: 'a', header: 'Amount', align: 'right', cell: (o) => inr(revenueOf([o])), sort: (o) => revenueOf([o]) }, { key: 's', header: 'Status', cell: (o) => <StatusBadge status={o.stage} />, mobile: 'status' }, { key: 'at', header: 'Received', cell: (o) => dateTime(o.createdAt), sort: (o) => o.createdAt }]} /></section>
}

export function CompanyReport() {
  const r = useReport(), o = r.inPeriod, payments = useScoped('payments').filter((p) => inRange(p.receivedAt, r.range)), expenses = useScoped('expenses').filter((e) => e.status === 'Approved' && inRange(e.raisedAt, r.range)), invoices = useScoped('invoices').filter((v) => v.status !== 'Draft'), cities = useCollection('cities')
  const revenue = revenueOf(o), byCity = cities.filter((c) => o.some((x) => x.cityId === c.id)).map((c) => ({ city: c.name, revenue: revenueOf(o.filter((x) => x.cityId === c.id)) })).sort((a, b) => b.revenue - a.revenue)
  return (
    <Report r={r} name="Company report" stats={[{ label: 'Order revenue', value: inr(revenue) }, { label: 'Orders', value: number(o.length) }, { label: 'Average order', value: inr(revenue / Math.max(1, o.filter((x) => revenueOf([x])).length)) }, { label: 'Customers', value: new Set(o.map((x) => x.customerId)).size }, { label: 'Collections', value: inr(sum(payments, (p) => p.amount)) }, { label: 'Expenses', value: inr(sum(expenses, (e) => e.amount)) }, { label: 'Outstanding', value: inr(sum(invoices, invoiceDue)) }, { label: 'Open orders', value: r.orders.filter(isOpen).length }]}>
      <ChartCard title="Revenue" kind="area" data={trend(r.orders, (x) => x.createdAt, r.range, { revenue: revenueOf })} x="label" xLabel="Period" format={inr} tickFormat={inrCompact} series={one('revenue', 'Revenue')} height={270} />
      <div className="grid gap-5 lg:grid-cols-3"><ChartCard title="Revenue by city" kind="rows" format={inr} data={byCity} x="city" xLabel="City" series={one('revenue', 'Revenue')} /><ChartCard title="Orders by intake" kind="rows" data={count(o, (x) => x.intake, 'intake')} x="intake" xLabel="Intake" series={one('total', 'Orders')} /><ChartCard title="Orders by service" description="An order can use several" kind="rows" data={count(o.flatMap((x) => x.services), (x) => x, 'service')} x="service" xLabel="Service" series={one('total', 'Orders')} /></div>
    </Report>
  )
}

interface PlaceRow { id: string; name: string; sub: string; orders: Order[]; late?: number }
function PlaceTable({ rows, extra, name }: { rows: PlaceRow[]; extra?: Column<PlaceRow>[]; name: string }) {
  const max = Math.max(1, ...rows.map((p) => revenueOf(p.orders)))
  return <DataTable exportAs={{ name: `${name} report`, module: 'Reports' }} rows={rows} searchText={(p) => p.name} searchPlaceholder={`Search ${name}`} columns={[{ key: 'n', header: 'Name', cell: (p) => <TwoLine top={p.name} bottom={p.sub} />, sort: (p) => p.name, mobile: 'title' }, { key: 'r', header: 'Revenue', cell: (p) => <span className="block min-w-32"><span className="tnum mb-1 block">{inr(revenueOf(p.orders))}</span><Progress label="Revenue" value={revenueOf(p.orders)} max={max} /></span>, sort: (p) => revenueOf(p.orders) }, { key: 'o', header: 'Orders', align: 'right', cell: (p) => p.orders.length, sort: (p) => p.orders.length }, { key: 'a', header: 'Average order', align: 'right', cell: (p) => inr(revenueOf(p.orders) / Math.max(1, p.orders.filter((o) => revenueOf([o])).length)) }, { key: 'c', header: 'Customers', align: 'right', cell: (p) => new Set(p.orders.map((o) => o.customerId)).size }, { key: 'op', header: 'Open now', align: 'right', cell: (p) => p.orders.filter(isOpen).length }, ...(extra ?? [])]} />
}
export function CityReport() {
  const r = useReport(), cities = useCollection('cities').filter((c) => r.orders.some((o) => o.cityId === c.id)), expenses = useCollection('expenses').filter((e) => e.status === 'Approved' && inRange(e.raisedAt, r.range)), payments = useCollection('payments').filter((p) => inRange(p.receivedAt, r.range))
  const rows = cities.map((c): PlaceRow => ({ id: c.id, name: c.name, sub: c.status, orders: r.inPeriod.filter((o) => o.cityId === c.id) })), spent = (id: string) => sum(expenses.filter((e) => e.cityId === id), (e) => e.amount)
  const colors = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'], all = useCollection('cities')
  return (
    <Report r={r} name="City report">
      <ChartCard title="Orders by city" kind="area" data={trend(r.orders, (o) => o.createdAt, r.range, Object.fromEntries(cities.map((c) => [c.id, (g: Order[]) => g.filter((o) => o.cityId === c.id).length])))} x="label" xLabel="Period" series={cities.map((c) => ({ key: c.id, label: c.name, color: colors[all.findIndex((x) => x.id === c.id) % 5] }))} height={270} />
      <PlaceTable name="cities" rows={rows} extra={[{ key: 'col', header: 'Collections', align: 'right', cell: (p) => inr(sum(payments.filter((x) => x.cityId === p.id), (x) => x.amount)) }, { key: 'ex', header: 'Expenses', align: 'right', cell: (p) => inr(spent(p.id)), sort: (p) => spent(p.id) }, { key: 'net', header: 'Revenue less expenses', align: 'right', cell: (p) => inr(revenueOf(p.orders) - spent(p.id)) }]} />
      <Notice>Revenue less expenses covers recorded local expenses only. Central purchases and stock transfers between locations are left out so nothing is counted twice.</Notice>
    </Report>
  )
}
export function HubReport() {
  const r = useReport(), hubs = useScoped('locations').filter((l) => l.type === 'Hub' && l.status === 'Active'), garments = useCollection('garments'), machines = useCollection('machines'), batches = useCollection('batches')
  const checked = (id: string) => garments.filter((g) => g.hubId === id && g.qcAttempts > 0)
  return (
    <Report r={r} name="Hub report">
      <div className="grid gap-5 lg:grid-cols-2"><ChartCard title="Garments processed" description="Garments in orders received in this period" kind="rows" data={hubs.map((h) => ({ hub: h.name, total: sum(r.inPeriod.filter((o) => o.hubId === h.id), (o) => o.garmentCount) }))} x="hub" xLabel="Hub" series={one('total', 'Garments')} /><ChartCard title="Weight processed (kg)" kind="rows" data={hubs.map((h) => ({ hub: h.name, total: Math.round(sum(r.inPeriod.filter((o) => o.hubId === h.id), (o) => o.weightKg)) }))} x="hub" xLabel="Hub" series={one('total', 'Kilograms')} /></div>
      <PlaceTable name="Hubs" rows={hubs.map((h) => ({ id: h.id, name: h.name, sub: h.locality, orders: r.inPeriod.filter((o) => o.hubId === h.id) }))} extra={[{ key: 'm', header: 'Washer capacity', align: 'right', cell: (p) => `${sum(machines.filter((m) => m.hubId === p.id && m.type === 'Washer'), (m) => m.capacityKg)} kg` }, { key: 'b', header: 'Batches', align: 'right', cell: (p) => batches.filter((b) => b.hubId === p.id).length }, { key: 'q', header: 'Passed QC first time', align: 'right', cell: (p) => pct(checked(p.id).filter((g) => g.qcStatus === 'Passed' && g.qcAttempts === 1).length, checked(p.id).length) }]} />
    </Report>
  )
}
export function SpokeReport() {
  const r = useReport(), city = useLookup('cities'), spokes = useScoped('locations').filter((l) => l.type === 'Spoke'), transfers = useCollection('transfers')
  if (!spokes.length) return <Page><Card><EmptyState title="No Spokes in this view">This city runs from its Hub only.</EmptyState></Card></Page>
  const of = (id: string) => r.inPeriod.filter((o) => o.receivingLocationId === id), late = (id: string, s: string) => transfers.filter((t) => (t.fromId === id || t.toId === id) && t.status === s).length
  return (
    <Report r={r} name="Spoke report">
      <ChartCard title="Orders received at each Spoke" kind="rows" data={spokes.map((s) => ({ spoke: s.name, total: of(s.id).length }))} x="spoke" xLabel="Spoke" series={one('total', 'Orders')} />
      <PlaceTable name="Spokes" rows={spokes.map((s) => ({ id: s.id, name: s.name, sub: `${city(s.cityId)?.name}, ${s.status.toLowerCase()}`, orders: of(s.id) }))} extra={[{ key: 't', header: 'Transfers done', align: 'right', cell: (p) => late(p.id, 'Completed') }, { key: 'm', header: 'Count mismatches', align: 'right', cell: (p) => late(p.id, 'Count mismatch') }]} />
    </Report>
  )
}
export function RevenueReport() {
  const r = useReport(), o = r.inPeriod, customer = useLookup('customers'), city = useLookup('cities'), type = (t: string) => (g: Order[]) => revenueOf(g.filter((x) => customer(x.customerId)?.type === t))
  const by = (key: (x: Order) => string, name: string) => [...groupBy(o, key)].map(([k, l]) => ({ [name]: k, revenue: revenueOf(l) }) as Record<string, string | number>).filter((x) => x.revenue).sort((a, b) => Number(b.revenue) - Number(a.revenue))
  return (
    <Report r={r} name="Revenue report" stats={[{ label: 'Order revenue', value: inr(revenueOf(o)) }, { label: 'Retail', value: inr(type('Retail')(o)) }, { label: 'B2B', value: inr(type('B2B')(o)) }, { label: 'Average order', value: inr(revenueOf(o) / Math.max(1, o.filter((x) => revenueOf([x])).length)) }]}>
      <ChartCard title="Retail and B2B revenue" kind="stacked" data={trend(r.orders, (x) => x.createdAt, r.range, { retail: type('Retail'), b2b: type('B2B') })} x="label" xLabel="Period" format={inr} tickFormat={inrCompact} series={[{ key: 'retail', label: 'Retail', color: 'var(--chart-1)' }, { key: 'b2b', label: 'B2B', color: 'var(--chart-2)' }]} height={270} />
      <div className="grid gap-5 lg:grid-cols-3"><ChartCard title="By city" kind="rows" format={inr} data={by((x) => city(x.cityId)?.name ?? '', 'k')} x="k" xLabel="City" series={one('revenue', 'Revenue')} /><ChartCard title="By main service" kind="rows" format={inr} data={by((x) => x.services[0], 'k')} x="k" xLabel="Service" series={one('revenue', 'Revenue')} /><ChartCard title="By intake" kind="rows" format={inr} data={by((x) => x.intake, 'k')} x="k" xLabel="Intake" series={one('revenue', 'Revenue')} /></div>
      <OrderRows rows={o.filter((x) => revenueOf([x]))} />
    </Report>
  )
}
export function OrderReport() {
  const r = useReport(), o = r.inPeriod, done = o.filter((x) => x.stage === 'Delivered'), hours = sum(done, (x) => (new Date(x.closedAt!).getTime() - new Date(x.createdAt).getTime()) / 3_600_000) / Math.max(1, done.length)
  const series = [['Home Pickup', '--chart-1'], ['Hub Walk-in', '--chart-2'], ['Spoke Walk-in', '--chart-3']].map(([k, c]) => ({ key: k, label: k, color: `var(${c})` }))
  return (
    <Report r={r} name="Order report" stats={[{ label: 'Orders', value: o.length }, { label: 'Delivered', value: done.length }, { label: 'Average time to close', value: done.length ? `${Math.round(hours)} h` : '—', hint: 'Received to handed over' }, { label: 'Returned or cancelled', value: o.filter((x) => ['Returned Unprocessed', 'Cancelled'].includes(x.stage)).length }]}>
      <ChartCard title="Orders by intake route" kind="stacked" data={trend(r.orders, (x) => x.createdAt, r.range, Object.fromEntries(series.map((s) => [s.key, (g: Order[]) => g.filter((x) => x.intake === s.key).length])))} x="label" xLabel="Period" series={series} height={270} />
      <div className="grid gap-5 lg:grid-cols-2"><ChartCard title="Returned to customer by" kind="rows" data={count(o, (x) => x.fulfilment, 'k')} x="k" xLabel="Method" series={one('total', 'Orders')} /><ChartCard title="Current status" kind="rows" data={count(o, (x) => x.stage, 'k')} x="k" xLabel="Status" series={one('total', 'Orders')} /></div><OrderRows rows={o} />
    </Report>
  )
}
export function CustomerReport() {
  const r = useReport(), by = groupBy(r.inPeriod, (o) => o.customerId), customer = useLookup('customers'), all = groupBy(r.orders, (o) => o.customerId), navigate = useNavigate(), rows = [...by].map(([id, l]) => ({ id, orders: l })), first = (id: string) => all.get(id)!.map((o) => o.createdAt).sort()[0]
  const repeat = rows.filter((c) => c.orders.length > 1)
  return (
    <Report r={r} name="Customer report" stats={[{ label: 'Customers who ordered', value: rows.length }, { label: 'Ordered more than once', value: pct(repeat.length, rows.length) }, { label: 'Orders per customer', value: number(r.inPeriod.length / Math.max(1, rows.length)) }, { label: 'First order in this period', value: rows.filter((c) => inRange(first(c.id), r.range)).length }]}>
      <div className="grid gap-5 lg:grid-cols-2"><ChartCard title="How often customers order" kind="bar" data={[['1', 1, 1], ['2–3', 2, 3], ['4–6', 4, 6], ['7+', 7, 999]].map(([k, a, b]) => ({ k: String(k), total: rows.filter((c) => c.orders.length >= Number(a) && c.orders.length <= Number(b)).length }))} x="k" xLabel="Orders in period" series={one('total', 'Customers')} /><ChartCard title="Revenue by customer type" kind="rows" format={inr} data={['Retail', 'B2B'].map((t) => ({ k: t, revenue: revenueOf(r.inPeriod.filter((o) => customer(o.customerId)?.type === t)) }))} x="k" xLabel="Type" series={one('revenue', 'Revenue')} /></div>
      <DataTable exportAs={{ name: 'Customer report', module: 'Reports' }} rows={rows.sort((a, b) => revenueOf(b.orders) - revenueOf(a.orders))} onRowClick={(c) => navigate(`/customers/${c.id}`)} searchText={(c) => customer(c.id)?.name ?? ''} searchPlaceholder="Customer" columns={[{ key: 'n', header: 'Customer', cell: (c) => <CustomerName id={c.id} link={false} />, mobile: 'title' }, { key: 'o', header: 'Orders', align: 'right', cell: (c) => c.orders.length, sort: (c) => c.orders.length }, { key: 'g', header: 'Garments', align: 'right', cell: (c) => sum(c.orders, (o) => o.garmentCount) }, { key: 'v', header: 'Order value', align: 'right', cell: (c) => inr(revenueOf(c.orders)), sort: (c) => revenueOf(c.orders) }, { key: 'l', header: 'Last order', cell: (c) => date(c.orders.map((o) => o.createdAt).sort().at(-1)) }]} />
    </Report>
  )
}
export function PickupReport() {
  const r = useReport(), rows = useScoped('pickups').filter((p) => (!r.service || p.services.includes(r.service)) && inRange(p.createdAt, r.range)), employee = useLookup('employees'), n = (...s: string[]) => rows.filter((p) => s.includes(p.status)).length, done = (p: { status: string }) => p.status === 'Handed over at Hub' || p.status === 'Picked up'
  return (
    <Report r={r} name="Pickup report" stats={[{ label: 'Requests', value: rows.length }, { label: 'Completed', value: pct(rows.filter(done).length, rows.length) }, { label: 'Failed attempts', value: n('Failed attempt') }, { label: 'Cancelled', value: n('Cancelled') }]}>
      <ChartCard title="Pickup requests" kind="bar" data={trend(rows, (p) => p.createdAt, r.range, { total: (g) => g.length })} x="label" xLabel="Period" series={one('total', 'Requests')} />
      <div className="grid gap-5 lg:grid-cols-3"><ChartCard title="Requested through" kind="rows" data={count(rows, (p) => p.source, 'k')} x="k" xLabel="Channel" series={one('total', 'Requests')} /><ChartCard title="Completed by rider" kind="rows" data={count(rows.filter((p) => p.riderId && done(p)), (p) => employee(p.riderId)?.name ?? '', 'k')} x="k" xLabel="Rider" series={one('total', 'Pickups')} /><ChartCard title="Why pickups fail" kind="rows" data={count(rows.filter((p) => p.failReason), (p) => p.failReason, 'k')} x="k" xLabel="Reason" series={one('total', 'Pickups')} /></div>
      <DataTable exportAs={{ name: 'Pickup report', module: 'Reports' }} rows={rows} searchText={(p) => p.code} searchPlaceholder="Pickup ID" columns={[{ key: 'c', header: 'Pickup ID', cell: (p) => <TagId muted>{p.code}</TagId>, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (p) => <CustomerName id={p.customerId} /> }, { key: 'o', header: 'Order', cell: (p) => <OrderLink id={p.orderId} /> }, { key: 'r', header: 'Rider', cell: (p) => employee(p.riderId)?.name ?? '—' }, { key: 'at', header: 'Scheduled', cell: (p) => dateTime(p.scheduledAt), sort: (p) => p.scheduledAt }, { key: 's', header: 'Status', cell: (p) => <StatusBadge status={p.status} />, mobile: 'status' }]} />
    </Report>
  )
}
export function DeliveryReport() {
  const r = useReport(), rows = useScoped('deliveries').filter((d) => inRange(d.scheduledAt, r.range)), employee = useLookup('employees'), done = rows.filter((d) => d.status === 'Delivered')
  return (
    <Report r={r} services={false} name="Delivery report" stats={[{ label: 'Deliveries', value: rows.length }, { label: 'Delivered', value: done.length }, { label: 'First attempt success', value: pct(done.filter((d) => !d.attempts.length).length, done.length) }, { label: 'Failed attempts', value: sum(rows, (d) => d.attempts.length) }]}>
      <div className="grid gap-5 lg:grid-cols-2"><ChartCard title="Delivered by rider" kind="rows" data={count(done, (d) => employee(d.riderId)?.name ?? '', 'k')} x="k" xLabel="Rider" series={one('total', 'Deliveries')} /><ChartCard title="Why attempts fail" kind="rows" data={count(rows.flatMap((d) => d.attempts), (a) => a.reason, 'k')} x="k" xLabel="Reason" series={one('total', 'Attempts')} /></div>
      <DataTable exportAs={{ name: 'Delivery report', module: 'Reports' }} rows={rows} searchText={(d) => d.code} searchPlaceholder="Delivery ID" columns={[{ key: 'c', header: 'Delivery', cell: (d) => <TagId muted>{d.code}</TagId>, mobile: 'title' }, { key: 'o', header: 'Order', cell: (d) => <OrderLink id={d.orderId} /> }, { key: 'r', header: 'Rider', cell: (d) => employee(d.riderId)?.name ?? '—' }, { key: 'a', header: 'Failed attempts', align: 'right', cell: (d) => d.attempts.length }, { key: 'x', header: 'OTP verified', cell: (d) => (d.otpVerified ? 'Yes' : 'No') }, { key: 'at', header: 'Delivered', cell: (d) => dateTime(d.deliveredAt), sort: (d) => d.deliveredAt ?? '' }, { key: 's', header: 'Status', cell: (d) => <StatusBadge status={d.status} />, mobile: 'status' }]} />
    </Report>
  )
}
export function ProductionReport() {
  const r = useReport('30'), stages = useStages(), ids = new Set(r.inPeriod.map((o) => o.id)), garments = useScoped('garments').filter((g) => ids.has(g.orderId) && (!r.service || g.service === r.service)), batches = useScoped('batches'), machine = useLookup('machines'), checked = garments.filter((g) => g.qcAttempts > 0)
  return (
    <Report r={r} name="Production report" stats={[{ label: 'Garments', value: garments.length, hint: 'With garment-level records' }, { label: 'Ready or delivered', value: garments.filter((g) => g.stage === 'Ready').length }, { label: 'Passed QC first time', value: pct(checked.filter((g) => g.qcStatus === 'Passed' && g.qcAttempts === 1).length, checked.length) }, { label: 'Held', value: garments.filter((g) => g.stage === 'Held').length }]}>
      <div className="grid gap-5 lg:grid-cols-2"><ChartCard title="Garments by stage" kind="bar" data={stages.map(({ name: s }) => ({ stage: s, total: garments.filter((g) => g.stage === s).length }))} x="stage" xLabel="Stage" series={one('total', 'Garments')} /><ChartCard title="Garments by service" kind="rows" data={count(garments, (g) => g.service, 'k')} x="k" xLabel="Service" series={one('total', 'Garments')} /></div>
      <section><h2 className="mb-3 text-[15px] font-semibold">Batches</h2><DataTable exportAs={{ name: 'Production report', module: 'Reports' }} rows={batches} emptyTitle="No batches" columns={[{ key: 'c', header: 'Batch', cell: (b) => <TagId muted>{b.code}</TagId>, mobile: 'title' }, { key: 'm', header: 'Machine', cell: (b) => machine(b.machineId)?.name ?? '—' }, { key: 'g', header: 'Garments', align: 'right', cell: (b) => b.garmentIds.length }, { key: 'st', header: 'Started', cell: (b) => dateTime(b.startedAt) }, { key: 'e', header: 'Finished', cell: (b) => dateTime(b.completedAt) }, { key: 's', header: 'Status', cell: (b) => <StatusBadge status={b.status} />, mobile: 'status' }]} /></section>
    </Report>
  )
}
export function InventoryReport() {
  const r = useReport('30'), stock = useScoped('stock'), moves = useScoped('stockMovements').filter((m) => inRange(m.at, r.range)), item = useLookup('items'), all = useCollection('stock'), place = usePlaceName(), cost = (id: string) => all.find((s) => s.itemId === id)?.unitCost ?? 0, val = (t: string[]) => sum(moves.filter((m) => t.includes(m.type)), (m) => Math.abs(m.qty) * cost(m.itemId))
  const used = [...groupBy(moves.filter((m) => m.type === 'Consumption'), (m) => m.itemId)].map(([id, l]) => ({ k: item(id)?.name ?? '', value: sum(l, (m) => Math.abs(m.qty) * cost(id)) })).sort((a, b) => b.value - a.value).slice(0, 8)
  return (
    <Report r={r} services={false} name="Inventory report" stats={[{ label: 'Stock value', value: inr(sum(stock, (s) => s.qty * s.unitCost)) }, { label: 'Consumed', value: inr(val(['Consumption'])) }, { label: 'Damaged, expired or missing', value: inr(val(['Damaged', 'Expired', 'Missing'])) }, { label: 'Low or out of stock', value: stock.filter((s) => s.qty <= s.minQty).length }]}>
      <div className="grid gap-5 lg:grid-cols-2"><ChartCard title="Value by category" kind="rows" format={inr} data={[...groupBy(stock, (s) => item(s.itemId)?.category ?? '')].map(([k, l]) => ({ k, value: sum(l, (s) => s.qty * s.unitCost) })).sort((a, b) => b.value - a.value)} x="k" xLabel="Category" series={one('value', 'Value')} /><ChartCard title="Most consumed items" kind="rows" format={inr} data={used} x="k" xLabel="Item" series={one('value', 'Consumed')} /></div>
      <DataTable exportAs={{ name: 'Inventory report', module: 'Reports' }} rows={stock} searchText={(s) => `${item(s.itemId)?.name} ${place(s.locationId)}`} searchPlaceholder="Item or location" columns={[{ key: 'i', header: 'Item', cell: (s) => item(s.itemId)?.name, sort: (s) => item(s.itemId)?.name ?? '', mobile: 'title' }, { key: 'l', header: 'Location', cell: (s) => place(s.locationId), sort: (s) => place(s.locationId) }, { key: 'q', header: 'In stock', align: 'right', cell: (s) => `${number(s.qty)} ${item(s.itemId)?.unit}`, sort: (s) => s.qty }, { key: 'm', header: 'Minimum', align: 'right', cell: (s) => number(s.minQty) }, { key: 'v', header: 'Value', align: 'right', cell: (s) => inr(s.qty * s.unitCost), sort: (s) => s.qty * s.unitCost }]} />
    </Report>
  )
}
export function FinanceReport() {
  const r = useReport(), { cityId } = useScope(), cities = useCollection('cities').filter((c) => c.status === 'Active' && (cityId === 'all' || c.id === cityId)), payments = useScoped('payments').filter((p) => inRange(p.receivedAt, r.range)), expenses = useScoped('expenses').filter((e) => e.status === 'Approved' && inRange(e.raisedAt, r.range)), invoices = useScoped('invoices').filter((v) => v.status !== 'Draft'), refunds = useScoped('refunds').filter((x) => x.status === 'Approved' && inRange(x.raisedAt, r.range)), customers = useCollection('customers'), suppliers = useCollection('suppliers')
  const line = (id: string) => ({ revenue: revenueOf(r.inPeriod.filter((o) => o.cityId === id)), collected: sum(payments.filter((p) => p.cityId === id), (p) => p.amount), spent: sum(expenses.filter((e) => e.cityId === id), (e) => e.amount), due: sum(invoices.filter((v) => v.cityId === id), invoiceDue), refunded: sum(refunds.filter((x) => x.cityId === id), (x) => x.amount) })
  return (
    <Report r={r} services={false} name="Finance report" stats={[{ label: 'Order revenue', value: inr(revenueOf(r.inPeriod)) }, { label: 'Collections', value: inr(sum(payments, (p) => p.amount)) }, { label: 'Expenses', value: inr(sum(expenses, (e) => e.amount)) }, { label: 'Receivables', value: inr(sum(invoices, invoiceDue)) }]}>
      <ChartCard title="Revenue, collections and expenses by city" kind="bar" format={inr} tickFormat={inrCompact} data={cities.map((c) => ({ city: c.name, ...line(c.id) }))} x="city" xLabel="City" series={[{ key: 'revenue', label: 'Order revenue', color: 'var(--chart-1)' }, { key: 'collected', label: 'Collections', color: 'var(--chart-3)' }, { key: 'spent', label: 'Expenses', color: 'var(--chart-2)' }]} />
      <DataTable exportAs={{ name: 'Finance report', module: 'Reports' }} rows={cities.map((c) => ({ id: c.id, name: c.name, ...line(c.id) }))} columns={[{ key: 'n', header: 'City', cell: (x) => x.name, mobile: 'title' }, ...(['revenue', 'collected', 'due', 'spent', 'refunded'] as const).map((k) => ({ key: k, header: { revenue: 'Order revenue', collected: 'Collections', due: 'Receivables', spent: 'Expenses', refunded: 'Refunds approved' }[k], align: 'right' as const, cell: (x: Record<typeof k, number>) => inr(x[k]) }))]} />
      <Card title="Company liabilities" description="Held centrally, not split by city"><div className="grid gap-4 sm:grid-cols-2"><TwoLine top={<span className="tnum text-lg">{inr(sum(customers, (c) => c.prepaidBalance))}</span>} bottom="Unused prepaid balances" /><TwoLine top={<span className="tnum text-lg">{inr(sum(suppliers, (s) => s.payable))}</span>} bottom="Payable to suppliers" /></div></Card>
    </Report>
  )
}

/** Demand signals per PIN code. Counts only, so no customer is identifiable. */
function useLocalities(r: ReturnType<typeof useReport>) {
  const enquiries = useScoped('enquiries').filter((e) => inRange(e.createdAt, r.range)), pickups = useScoped('pickups').filter((p) => inRange(p.createdAt, r.range)), address = useLookup('addresses'), city = useLookup('cities'), locations = useCollection('locations')
  const map = new Map<string, { id: string; pin: string; locality: string; cityId: string; city: string; served: boolean; enquiries: number; pickups: number; failed: number; walkIns: number; deliveries: number; orders: Order[] }>()
  const at = (pin: string, locality: string, cityId: string) => { if (!map.has(pin)) map.set(pin, { id: pin, pin, locality, cityId, city: city(cityId)?.name ?? '', served: locations.some((l) => l.pin === pin && l.type === 'Spoke' && l.status === 'Active'), enquiries: 0, pickups: 0, failed: 0, walkIns: 0, deliveries: 0, orders: [] }); return map.get(pin)! }
  enquiries.forEach((e) => { at(e.pin, e.locality, e.cityId).enquiries++ })
  pickups.forEach((p) => { const a = address(p.addressId); if (a) { const x = at(a.pin, a.locality, a.cityId); x.pickups++; if (p.status === 'Failed attempt' || p.status === 'Cancelled') x.failed++ } })
  r.inPeriod.forEach((o) => { const x = at(o.pin, o.locality, o.cityId); x.orders.push(o); if (o.intake === 'Hub Walk-in') x.walkIns++; if (o.fulfilment === 'Home Delivery') x.deliveries++ })
  return [...map.values()].map((x) => { const people = groupBy(x.orders, (o) => o.customerId); return { ...x, count: x.orders.length, revenue: revenueOf(x.orders), repeat: [...people.values()].filter((l) => l.length > 1).length, customers: people.size } })
}
type Locality = ReturnType<typeof useLocalities>[number]
const RAMP = ['#eff5fc', '#cce3fd', '#9dc8f7', '#6aabf1', '#2f73bf', '#173f73']
function HeatGrid({ rows, measure, format }: { rows: Locality[]; measure: (x: Locality) => number; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map(measure))
  return <div className="space-y-4">{[...groupBy(rows, (x) => x.city)].map(([city, list]) => <div key={city}><p className="mb-1.5 text-[13px] font-medium text-ink-soft">{city}</p><ul className="grid grid-cols-2 gap-0.5 sm:grid-cols-3 lg:grid-cols-6">{[...list].sort((a, b) => measure(b) - measure(a)).map((x) => { const step = measure(x) ? Math.max(1, Math.ceil((measure(x) / max) * 5)) : 0; return <li key={x.pin} title={`${x.locality}: ${format(measure(x))}`} className="rounded-md p-3" style={{ background: RAMP[step], color: step >= 4 ? '#fff' : 'var(--color-ink)' }}><span className="block truncate font-medium">{x.locality}</span><span className="tnum block text-xs opacity-90">{x.pin}</span><span className="tnum mt-1 block text-base font-semibold">{format(measure(x))}</span></li> })}</ul></div>)}</div>
}
export function LocalityReport() {
  const r = useReport(), rows = useLocalities(r), [m, setM] = useState('orders'), measures: Record<string, [string, (x: Locality) => number, (v: number) => string]> = { orders: ['Orders', (x) => x.count, number], revenue: ['Revenue', (x) => x.revenue, inr], enquiries: ['Enquiries', (x) => x.enquiries, number], pickups: ['Pickup requests', (x) => x.pickups, number], repeat: ['Repeat customers', (x) => x.repeat, number] }
  return (
    <Report r={r} name="Locality report">
      <Card title="Demand by locality" description="Darker means more. Grouped by PIN code, without customer details" actions={<Select aria-label="Measure" className="!w-44" value={m} onChange={(e) => setM(e.target.value)} options={Object.entries(measures).map(([v, [label]]) => ({ value: v, label }))} />}><HeatGrid rows={rows} measure={measures[m][1]} format={measures[m][2]} /><Notice className="mt-5">A map heatmap replaces this grid once Google Maps is connected.</Notice></Card>
      <DataTable exportAs={{ name: 'Locality report', module: 'Reports' }} rows={rows} pageSize={25} searchText={(x) => `${x.locality} ${x.pin}`} searchPlaceholder="Locality or PIN" columns={[{ key: 'l', header: 'Locality', cell: (x) => <TwoLine top={x.locality} bottom={`${x.city} ${x.pin}`} />, sort: (x) => x.locality, mobile: 'title' }, { key: 'e', header: 'Enquiries', align: 'right', cell: (x) => x.enquiries, sort: (x) => x.enquiries }, { key: 'p', header: 'Pickup requests', align: 'right', cell: (x) => x.pickups, sort: (x) => x.pickups }, { key: 'f', header: 'Failed or cancelled', align: 'right', cell: (x) => x.failed, sort: (x) => x.failed }, { key: 'w', header: 'Hub walk-ins', align: 'right', cell: (x) => x.walkIns }, { key: 'd', header: 'Home deliveries', align: 'right', cell: (x) => x.deliveries }, { key: 'o', header: 'Orders', align: 'right', cell: (x) => x.count, sort: (x) => x.count }, { key: 'r', header: 'Revenue', align: 'right', cell: (x) => inr(x.revenue), sort: (x) => x.revenue }, { key: 'c', header: 'Repeat customers', align: 'right', cell: (x) => `${x.repeat} of ${x.customers}`, sort: (x) => x.repeat }]} />
    </Report>
  )
}
export function ExpansionReport() {
  const r = useReport(), rows = useLocalities(r).filter((x) => !x.served), best = [...rows].sort((a, b) => b.revenue - a.revenue)
  return (
    <Report r={r} name="Expansion report" stats={[{ label: 'Localities without a Spoke', value: rows.length }, { label: 'Orders from them', value: sum(rows, (x) => x.count) }, { label: 'Revenue from them', value: inr(sum(rows, (x) => x.revenue)) }, { label: 'Repeat customers there', value: sum(rows, (x) => x.repeat) }]}>
      <Notice>Enquiry volume alone is not enough to open a Spoke. Weigh order density, repeat business and revenue together with rider travel and running cost.</Notice>
      <div className="grid gap-5 lg:grid-cols-2"><ChartCard title="Revenue without a local Spoke" kind="rows" format={inr} data={best.slice(0, 8).map((x) => ({ k: x.locality, revenue: x.revenue }))} x="k" xLabel="Locality" series={one('revenue', 'Revenue')} /><ChartCard title="Enquiries, pickup requests and orders" kind="bar" data={best.slice(0, 5).map((x) => ({ k: x.locality, enquiries: x.enquiries, pickups: x.pickups, orders: x.count }))} x="k" xLabel="Locality" series={[{ key: 'enquiries', label: 'Enquiries', color: 'var(--chart-2)' }, { key: 'pickups', label: 'Pickup requests', color: 'var(--chart-3)' }, { key: 'orders', label: 'Orders', color: 'var(--chart-1)' }]} height={272} /></div>
      <DataTable exportAs={{ name: 'Expansion report', module: 'Reports' }} rows={best} columns={[{ key: 'l', header: 'Locality', cell: (x) => <TwoLine top={x.locality} bottom={`${x.city} ${x.pin}`} />, mobile: 'title' }, { key: 'o', header: 'Orders', align: 'right', cell: (x) => x.count, sort: (x) => x.count }, { key: 'cu', header: 'Customers', align: 'right', cell: (x) => x.customers, sort: (x) => x.customers }, { key: 'rp', header: 'Repeat rate', align: 'right', cell: (x) => pct(x.repeat, x.customers), sort: (x) => x.repeat / Math.max(1, x.customers) }, { key: 'r', header: 'Revenue', align: 'right', cell: (x) => inr(x.revenue), sort: (x) => x.revenue }, { key: 't', header: 'Rider trips', align: 'right', cell: (x) => x.pickups + x.deliveries, sort: (x) => x.pickups + x.deliveries }, { key: 'km', header: 'Travel distance', cell: () => <span className="text-ink-mute">Needs Google Maps</span> }]} />
    </Report>
  )
}
const FILES: [string, string, PermissionModule][] = [['orders', 'Orders', 'Orders'], ['pickups', 'Pickups', 'Pickups'], ['deliveries', 'Deliveries', 'Delivery'], ['invoices', 'Invoices, for the GST return', 'Billing'], ['credit-notes', 'Credit notes', 'Billing'], ['payments', 'Payments', 'Billing'], ['expenses', 'Expenses', 'Expenses'], ['stock-movements', 'Stock movements', 'Inventory']]
/** Full files from the server. Unlike the Export button on a table, they also reach back before the last six months. */
export function Exports() {
  const [range, setRange] = useState<DateRange>(() => presetRange('30')), { cityId, locationId, label } = useScope(), can = useCan(), { attempt } = useFeedback(), files = FILES.filter(([, , m]) => can(m, 'export')), log = useCollection('auditLogs').filter((l) => l.area === 'Export')
  const get = async (key: string) => {
    const q = new URLSearchParams({ ...(range.from && { from: range.from }), ...(range.to && { to: range.to }), ...(cityId !== 'all' && { cityId }), ...(locationId !== 'all' && { locationId }) })
    download(await callBlob(`/exports/${key}?${q}`), `${key}-${range.from}-${range.to}.csv`)
  }
  return (
    <Page actions={<DateRangePicker value={range} onChange={setRange} allowAll={false} />}>
      <Notice>CSV files open in Excel. They cover {label}, {rangeLabel(range).toLowerCase()}. Every download is written to the audit log.</Notice>
      <Card title="Download">{files.length ? <ul className="divide-y">{files.map(([key, name]) => <li key={key} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><span className="font-medium">{name}</span><Button size="sm" icon={Download} onClick={() => attempt(() => get(key), `${name} downloaded.`)}>Download</Button></li>)}</ul> : <EmptyState title="Your role cannot export data" />}</Card>
      {can('Security') && <section><h2 className="mb-3 text-[15px] font-semibold">Recent exports</h2><DataTable rows={log} emptyTitle="No exports yet" columns={[{ key: 'n', header: 'File', cell: (l) => <span className="font-medium">{l.entity}</span>, mobile: 'title' }, { key: 'f', header: 'Filters', cell: (l) => l.reason || '—' }, { key: 'r', header: 'Size', cell: (l) => l.after }, { key: 'b', header: 'Person', cell: (l) => l.actor }, { key: 'at', header: 'When', cell: (l) => dateTime(l.at), sort: (l) => l.at }]} /></section>}
    </Page>
  )
}
