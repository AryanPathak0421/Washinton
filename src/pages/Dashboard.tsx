import { AlertTriangle, Banknote, Boxes, ClipboardCheck, IndianRupee, PackageCheck, PackageSearch, Shirt, Truck, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChartCard } from '@/components/charts/charts'
import { DateRangePicker } from '@/components/data/DateRangePicker'
import { DataTable } from '@/components/data/DataTable'
import { ExportButton } from '@/components/data/ExportButton'
import { Stats } from '@/components/data/Stats'
import { CustomerName, HubSpokeMap, SlaBadge, UpdatedAt } from '@/components/domain/domain'
import { Button, Card, EmptyState, Progress } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useCurrentEmployee, useLookup, useScope, useScoped, useStages } from '@/hooks/useData'
import { useWorkItems } from '@/hooks/useWorkItems'
import { Page } from '@/layouts/Page'
import { invoiceDue } from '@/services/operations.service'
import { ORDER_STAGES, type Order } from '@/types'
import { dateTime, inr, inrCompact, number, plural } from '@/utils/format'
import { isOpen, revenueOf, sum, trend } from '@/utils/metrics'
import { inRange, presetRange, rangeLabel } from '@/utils/range'

export function Dashboard() {
  const [range, setRange] = useState(() => presetRange('30'))
  const me = useCurrentEmployee(), can = useCan(), navigate = useNavigate()
  const { cityId, city, location, label } = useScope()
  const allOrders = useCollection('orders'), cities = useCollection('cities'), locations = useCollection('locations')
  const orders = useScoped('orders'), pickups = useScoped('pickups'), deliveries = useScoped('deliveries'), garments = useScoped('garments'), invoices = useScoped('invoices'), stock = useScoped('stock')
  const { items: work, now, refresh } = useWorkItems()
  const hub = useLookup('locations')
  const showMoney = can('Billing') || can('Reports')
  const inPeriod = orders.filter((o) => inRange(o.createdAt, range))
  const active = orders.filter(isOpen)
  const count = (...stages: string[]) => active.filter((o) => stages.includes(o.stage)).length
  const lowStock = stock.filter((s) => s.qty <= s.minQty)
  const outstanding = sum(invoices.filter((v) => v.status !== 'Draft'), invoiceDue)
  const overdue = work.filter((w) => w.state === 'Overdue')
  const isSpoke = location?.type === 'Spoke'
  const stageCounts = ORDER_STAGES.map((s) => ({ stage: s, orders: active.filter((o) => o.stage === s).length })).filter((s) => s.orders)
  const floor = useStages().map(({ name: s }) => ({ stage: s, garments: garments.filter((g) => g.stage === s && active.some((o) => o.id === g.orderId)).length }))
  const performance = cityId === 'all'
    ? cities.filter((c) => c.status === 'Active').map((c) => ({ id: c.id, name: c.name, list: allOrders.filter((o) => o.cityId === c.id && inRange(o.createdAt, range)), open: allOrders.filter((o) => o.cityId === c.id && isOpen(o)).length, late: work.filter((w) => w.cityId === c.id && w.state === 'Overdue').length }))
    : locations.filter((l) => l.cityId === cityId && l.status === 'Active').map((l) => ({ id: l.id, name: l.name, list: allOrders.filter((o) => o.receivingLocationId === l.id && inRange(o.createdAt, range)), open: allOrders.filter((o) => o.receivingLocationId === l.id && isOpen(o)).length, late: work.filter((w) => (w.orderId ? allOrders.find((o) => o.id === w.orderId)?.receivingLocationId : w.locationId) === l.id && w.state === 'Overdue').length }))
  const best = Math.max(...performance.map((p) => revenueOf(p.list)), 1)
  const customersServed = new Set(inPeriod.map((o) => o.customerId)).size

  return (
    <Page title={cityId === 'all' ? 'Company dashboard' : `${label} dashboard`} description={location ? (isSpoke ? `Collection point. Garments are processed at ${hub(locations.find((l) => l.cityId === cityId && l.type === 'Hub')?.id)?.name}.` : `Processing Hub for ${city?.name}.`) : cityId === 'all' ? 'All cities, Hubs and Spokes.' : `${city?.name}: the Hub and every Spoke.`}
      actions={<><UpdatedAt now={now} refresh={refresh} /><DateRangePicker value={range} onChange={setRange} allowAll={false} /><ExportButton name="Dashboard" module="Dashboard" filters={rangeLabel(range)} table={() => [[cityId === 'all' ? 'City' : 'Location', ...(showMoney ? ['Revenue'] : []), 'Orders', 'Open now', 'Overdue'], ...performance.map((p) => [p.name, ...(showMoney ? [revenueOf(p.list)] : []), p.list.length, p.open, p.late])]} /></>}>
      {overdue.length > 0 && (
        <Link to="/sla/overdue" className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-900 hover:border-red-300"><AlertTriangle className="size-5 shrink-0" aria-hidden /><span className="flex-1"><strong className="font-semibold">{plural(overdue.length, 'task')} overdue.</strong> Most affected: {Object.entries(overdue.reduce<Record<string, number>>((a, w) => ({ ...a, [w.stage]: (a[w.stage] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s, n]) => `${s.toLowerCase()} (${n})`).join(', ')}.</span><span className="font-medium whitespace-nowrap underline">View tasks</span></Link>
      )}
      <Stats items={[
        ...(showMoney ? [{ label: 'Total revenue', value: inr(revenueOf(inPeriod)), hint: rangeLabel(range), icon: IndianRupee, to: can('Reports') ? '/reports/revenue' : undefined }] : []),
        { label: 'Total orders', value: number(inPeriod.length), hint: rangeLabel(range), icon: PackageSearch, to: '/orders' },
        { label: 'Total customers', value: number(customersServed), hint: 'Ordered in this period', icon: Users, to: can('Customers') ? '/customers' : undefined },
        ...(can('Pickups') ? [{ label: 'Pending pickups', value: pickups.filter((p) => ['Requested', 'Assigned', 'On the way', 'Failed attempt'].includes(p.status)).length, hint: plural(pickups.filter((p) => p.status === 'Requested').length, 'unassigned', 'unassigned'), icon: Truck, to: can('Pickups') ? '/pickups' : undefined }] : []),
        ...(can('Delivery') ? [{ label: 'Pending deliveries', value: deliveries.filter((d) => d.status !== 'Delivered').length, hint: plural(deliveries.filter((d) => d.status === 'Failed attempt').length, 'failed attempt'), icon: Truck, to: can('Delivery') ? '/delivery' : undefined }] : []),
        { label: 'In production', value: count('In Production', 'Packing'), hint: 'Orders on the floor', icon: Shirt, to: can('Production') ? '/production' : undefined },
        ...(can('Garments') ? [{ label: 'QC pending', value: garments.filter((g) => g.stage === 'QC').length, hint: 'Garments', icon: ClipboardCheck, to: can('Quality control') ? '/production/qc' : undefined }] : []),
        { label: 'Ready for dispatch', value: count('Ready'), hint: 'Orders', icon: PackageCheck, to: can('Production') ? '/production/ready' : undefined },
        ...(can('Billing') ? [{ label: 'Outstanding payments', value: inr(outstanding), hint: 'On issued invoices', icon: Banknote, to: '/finance/receivables' }] : []),
        ...(can('Inventory') ? [{ label: 'Low stock alerts', value: lowStock.length, hint: 'At or below minimum', icon: Boxes, to: can('Inventory') ? '/inventory/stock' : undefined, tone: lowStock.length ? 'amber' as const : undefined }] : []),
      ]} />

      <div className="grid gap-5 xl:grid-cols-3">
        {showMoney ? <ChartCard className="xl:col-span-2" title="Revenue trend" description="Approved orders, by the day they were received" kind="area" data={trend(orders, (o) => o.createdAt, range, { revenue: revenueOf })} x="label" xLabel="Period" series={[{ key: 'revenue', label: 'Revenue', color: 'var(--chart-1)' }]} format={inr} tickFormat={inrCompact} height={264} />
          : <ChartCard className="xl:col-span-2" title="Order trend" description="By the day they were received" kind="area" data={trend(orders, (o) => o.createdAt, range, { orders: (g) => g.length })} x="label" xLabel="Period" series={[{ key: 'orders', label: 'Orders', color: 'var(--chart-1)' }]} height={264} />}
        <ChartCard title="Order status" description={`${plural(active.length, 'open order')}`} kind="rows" data={stageCounts} x="stage" xLabel="Stage" series={[{ key: 'orders', label: 'Orders', color: 'var(--chart-1)' }]} />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title={cityId === 'all' ? 'City performance' : 'Hub and Spoke performance'} description={cityId === 'all' ? rangeLabel(range) : `Orders by receiving location, ${rangeLabel(range).toLowerCase()}`}>
          <div className="scroll-slim overflow-x-auto"><table className="w-full min-w-120 text-left"><thead><tr className="border-b text-xs text-ink-mute"><th className="py-2 font-medium">{cityId === 'all' ? 'City' : 'Location'}</th>{showMoney && <th className="px-3 py-2 font-medium">Revenue</th>}<th className="px-3 py-2 text-right font-medium">Orders</th><th className="px-3 py-2 text-right font-medium">Open now</th><th className="py-2 pl-3 text-right font-medium">Overdue</th></tr></thead>
            <tbody>{performance.map((p) => <tr key={p.id} className="border-b last:border-0"><td className="py-2.5 font-medium">{p.name}</td>{showMoney && <td className="w-2/5 px-3"><div className="flex items-center gap-3"><Progress label={`${p.name} revenue`} value={revenueOf(p.list)} max={best} /><span className="tnum w-20 shrink-0 text-right">{inr(revenueOf(p.list))}</span></div></td>}<td className="tnum px-3 text-right">{p.list.length}</td><td className="tnum px-3 text-right">{p.open}</td><td className={`tnum pl-3 text-right ${p.late ? 'font-semibold text-red-700' : ''}`}>{p.late}</td></tr>)}</tbody></table></div>
        </Card>
        {city ? <Card title="Network" description="One Hub, with collection-only Spokes"><HubSpokeMap city={city} activeId={location?.id} onSelect={can('Cities & locations') ? (id) => navigate(`/locations/${id}`) : undefined} /></Card>
          : pickupDelivery()}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        {!isSpoke && <ChartCard title="Production overview" description="Garments of open orders, by stage" kind="bar" data={floor} x="stage" xLabel="Stage" series={[{ key: 'garments', label: 'Garments', color: 'var(--chart-1)' }]} className="xl:col-span-2" />}
        {city ? pickupDelivery() : null}
        <Card title="Pending tasks" description="Earliest due first" className={city ? 'xl:col-span-3' : isSpoke ? 'xl:col-span-2' : ''} actions={<Button size="sm" to="/sla/pending">View all</Button>}>
          {work.length ? <ul className="divide-y">{work.slice(0, 6).map((w) => <li key={w.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0"><div className="min-w-0"><Link to={w.link} className="font-medium hover:text-brand-700 hover:underline">{w.action}</Link><p className="text-[13px] text-ink-mute">{w.ref} · {w.responsible}</p></div><SlaBadge item={w} now={now} /></li>)}</ul> : <EmptyState title="Nothing pending">All work in this view is up to date.</EmptyState>}
        </Card>
      </div>

      <section><h2 className="mb-3 text-[15px] font-semibold">Recent orders</h2>
        <DataTable<Order> rows={orders.slice(0, 40)} pageSize={6} onRowClick={(o) => navigate(`/orders/${o.id}`)} columns={[
          { key: 'code', header: 'Order ID', cell: (o) => <TagId>{o.code}</TagId>, mobile: 'title' },
          { key: 'customer', header: 'Customer', cell: (o) => <CustomerName id={o.customerId} link={can('Customers')} /> },
          { key: 'intake', header: 'Intake', cell: (o) => o.intake },
          { key: 'stage', header: 'Status', cell: (o) => <StatusBadge status={o.stage} />, mobile: 'status' },
          { key: 'garments', header: 'Garments', cell: (o) => o.garmentCount, align: 'right' },
          ...(showMoney ? [{ key: 'amount', header: 'Amount', cell: (o: Order) => (o.amount && !['Received at Spoke', 'In Transit to Hub', 'Inspection'].includes(o.stage) ? inr(o.amount) : 'Not quoted'), align: 'right' as const }] : []),
          { key: 'created', header: 'Received', cell: (o) => dateTime(o.createdAt) },
        ]} />
      </section>
      {me.cityId && <p className="text-xs text-ink-mute">You see {label} because your account is assigned there.</p>}
    </Page>
  )

  function pickupDelivery() {
    const rows: [string, number, number, string][] = [
      ['Pickups to assign', pickups.filter((p) => p.status === 'Requested').length, pickups.filter((p) => !p.orderId).length, '/pickups/assignment'],
      ['Pickups under way', pickups.filter((p) => ['Assigned', 'On the way'].includes(p.status)).length, pickups.filter((p) => !p.orderId).length, '/pickups/tracking'],
      ['Deliveries to schedule', deliveries.filter((d) => d.status === 'To schedule').length, deliveries.filter((d) => d.status !== 'Delivered').length, '/delivery/schedule'],
      ['Out for delivery', deliveries.filter((d) => d.status === 'Out for delivery').length, deliveries.filter((d) => d.status !== 'Delivered').length, '/delivery/tracking'],
      ['Failed attempts', deliveries.filter((d) => d.status === 'Failed attempt').length + pickups.filter((p) => p.status === 'Failed attempt').length, deliveries.filter((d) => d.status !== 'Delivered').length + pickups.filter((p) => !p.orderId).length, '/delivery/failed'],
    ]
    return <Card title="Pickup and delivery" description="Right now"><ul className="space-y-3.5">{rows.map(([l, n, max, to]) => <li key={l}><Link to={to} className="group block"><span className="mb-1.5 flex justify-between"><span className="group-hover:text-brand-700 group-hover:underline">{l}</span><span className="tnum font-semibold">{n}</span></span><Progress label={l} value={n} max={max} tone={l === 'Failed attempts' ? 'bad' : 'brand'} /></Link></li>)}</ul></Card>
  }
}
