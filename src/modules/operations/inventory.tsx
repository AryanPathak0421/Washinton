import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChartCard } from '@/components/charts/charts'
import { DataTable, type Column } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { TwoLine } from '@/components/domain/domain'
import { Button, Card, EmptyState, Notice, Progress, Select } from '@/components/ui/primitives'
import { StatusBadge } from '@/components/ui/status'
import { useCan, useCollection, useLookup, usePlaceName, useScope, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { adjustStock, saveItem, setMinimum, type ItemInput } from '@/services/operations.service'
import type { Item, StockBalance, StockMovement } from '@/types'
import { dateTime, inr, number } from '@/utils/format'
import { groupBy, sum, trend } from '@/utils/metrics'
import { presetRange } from '@/utils/range'

const CATEGORIES: Item['category'][] = ['Detergent', 'Chemical', 'Packaging', 'Consumable', 'Spare']
export const stockState = (s: StockBalance) => (s.qty === 0 ? 'Out of stock' : s.qty <= s.minQty ? 'Low stock' : 'In stock')
const value = (s: StockBalance) => s.qty * s.unitCost

export function InventoryDashboard() {
  const stock = useScoped('stock'), moves = useScoped('stockMovements'), transfers = useScoped('stockTransfers'), item = useLookup('items'), place = usePlaceName(), navigate = useNavigate(), low = stock.filter((s) => s.qty <= s.minQty)
  const by = [...groupBy(stock, (s) => place(s.locationId))].map(([location, l]) => ({ location, value: sum(l, value) })).sort((a, b) => b.value - a.value)
  return (
    <Page>
      <Stats items={[{ label: 'Stock value', value: inr(sum(stock, value)) }, { label: 'Low or out of stock', value: low.length, tone: low.length ? 'amber' : undefined, to: '/inventory/stock' }, { label: 'Requests to approve', value: transfers.filter((t) => t.status === 'Requested').length, to: '/inventory/transfers' }, { label: 'On the way', value: transfers.filter((t) => t.status === 'Dispatched').length }]} />
      <div className="grid gap-5 xl:grid-cols-2"><ChartCard title="Stock value by location" kind="rows" format={inr} data={by} x="location" xLabel="Location" series={[{ key: 'value', label: 'Value', color: 'var(--chart-1)' }]} /><ChartCard title="Recorded consumption" description="Value used per day, last 30 days" kind="bar" format={inr} data={trend(moves.filter((m) => m.type === 'Consumption'), (m) => m.at, presetRange('30'), { used: (g) => sum(g, (m) => Math.abs(m.qty) * (stock.find((s) => s.itemId === m.itemId)?.unitCost ?? 0)) })} x="label" xLabel="Day" series={[{ key: 'used', label: 'Consumed', color: 'var(--chart-1)' }]} /></div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title="Needs restocking" actions={<Button size="sm" to="/inventory/purchase-orders">Purchase orders</Button>}>{low.length ? <ul className="divide-y">{low.slice(0, 8).map((s) => <li key={s.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><TwoLine top={item(s.itemId)?.name} bottom={place(s.locationId)} /><span className="text-right"><span className="tnum block font-semibold">{number(s.qty)} {item(s.itemId)?.unit}</span><span className="text-xs text-ink-mute">minimum {number(s.minQty)}</span></span></li>)}</ul> : <EmptyState title="Every item is above its minimum" />}</Card>
        <section className="min-w-0"><h2 className="mb-3 text-[15px] font-semibold">Latest movements</h2><MovementTable rows={moves.slice(0, 7)} compact onOpen={() => navigate('/inventory/movements')} /></section>
      </div>
    </Page>
  )
}
export function Items() {
  const rows = useCollection('items'), stock = useCollection('stock'), can = useCan(), [dialog, setDialog] = useState<Item | 'new' | null>(null), edit = dialog === 'new' ? undefined : dialog, total = (i: Item) => sum(stock.filter((s) => s.itemId === i.id), (s) => s.qty)
  return (
    <Page actions={can('Inventory', 'approve') && <Button variant="primary" icon={Plus} onClick={() => setDialog('new')}>Add item</Button>}>
      <DataTable rows={rows} searchText={(i) => `${i.name} ${i.code}`} searchPlaceholder="Item or code" filters={[{ key: 'c', label: 'Category', options: CATEGORIES, match: (i, v) => i.category === v }, { key: 's', label: 'Status', options: ['Active', 'Inactive'], match: (i, v) => i.status === v }]} exportAs={{ name: 'Items', module: 'Inventory' }} pageSize={25} columns={[{ key: 'n', header: 'Item', cell: (i) => <TwoLine top={i.name} bottom={i.code} />, sort: (i) => i.name, mobile: 'title' }, { key: 'c', header: 'Category', cell: (i) => i.category, sort: (i) => i.category }, { key: 'u', header: 'Unit', cell: (i) => i.unit }, { key: 'q', header: 'Total in stock', align: 'right', cell: (i) => number(total(i)), sort: total }, { key: 's', header: 'Status', cell: (i) => <StatusBadge status={i.status} />, mobile: 'status' }]} actions={can('Inventory', 'approve') ? (i) => [{ label: 'Edit', onClick: () => setDialog(i) }] : undefined} />
      {dialog && <FormDialog title={edit ? `Edit ${edit.name}` : 'Add item'} fields={[{ name: 'name', label: 'Item name', required: true, wide: true }, { name: 'category', label: 'Category', type: 'select', options: CATEGORIES, required: true }, { name: 'unit', label: 'Unit', type: 'select', options: ['L', 'kg', 'pcs', 'roll', 'box'], required: true }, { name: 'status', label: 'Status', type: 'select', options: ['Active', 'Inactive'], required: true }]} defaults={edit ?? { status: 'Active' }} submitLabel="Save item" success="Item saved." onClose={() => setDialog(null)} onSubmit={(v) => saveItem({ name: v.name, category: v.category, unit: v.unit, status: v.status } as ItemInput, edit?.id)} />}
    </Page>
  )
}
function StockTable({ rows, showLocation }: { rows: StockBalance[]; showLocation?: boolean }) {
  const item = useLookup('items'), place = usePlaceName(), can = useCan(), [edit, setEdit] = useState<StockBalance | null>(null)
  const columns: Column<StockBalance>[] = [{ key: 'i', header: 'Item', cell: (s) => <TwoLine top={item(s.itemId)?.name} bottom={item(s.itemId)?.category} />, sort: (s) => item(s.itemId)?.name ?? '', mobile: 'title' }, ...(showLocation ? [{ key: 'l', header: 'Location', cell: (s: StockBalance) => place(s.locationId), sort: (s: StockBalance) => place(s.locationId) }] : []), { key: 'q', header: 'In stock', align: 'right', cell: (s) => `${number(s.qty)} ${item(s.itemId)?.unit}`, sort: (s) => s.qty }, { key: 'm', header: 'Minimum', align: 'right', cell: (s) => number(s.minQty) }, { key: 'b', header: 'Level', cell: (s) => <span className="block w-24"><Progress label="Stock level" value={s.qty} max={Math.max(s.minQty * 2, s.qty)} tone={s.qty <= s.minQty ? 'warn' : 'good'} /></span>, mobile: 'hide' }, { key: 'v', header: 'Value', align: 'right', cell: (s) => inr(value(s)), sort: value }, { key: 's', header: 'Status', cell: (s) => <StatusBadge status={stockState(s)} />, sort: stockState, mobile: 'status' }]
  return <><DataTable rows={rows} columns={columns} tabs={[{ value: 'all', label: 'All stock', match: () => true }, { value: 'low', label: 'Low or out', match: (s) => s.qty <= s.minQty }]} searchText={(s) => `${item(s.itemId)?.name} ${place(s.locationId)}`} searchPlaceholder="Item or location" filters={[{ key: 'c', label: 'Category', options: CATEGORIES, match: (s, v) => item(s.itemId)?.category === v }]} exportAs={{ name: 'Stock', module: 'Inventory' }} actions={can('Inventory', 'approve') ? (s) => [{ label: 'Set minimum', onClick: () => setEdit(s) }] : undefined} emptyTitle="No stock here" />{edit && <FormDialog as="modal" size="sm" columns={1} title={`Minimum for ${item(edit.itemId)?.name}`} subtitle={place(edit.locationId)} fields={[{ name: 'minQty', label: `Minimum (${item(edit.itemId)?.unit})`, type: 'number', min: 0, required: true, help: 'The Owner and City Manager are alerted at or below this level.' }]} defaults={{ minQty: edit.minQty }} submitLabel="Save minimum" success="Minimum saved." onClose={() => setEdit(null)} onSubmit={(v) => setMinimum(edit.id, v.minQty)} />}</>
}
export const StockOverview = () => <Page><StockTable rows={useScoped('stock')} showLocation /></Page>
export function HubStock() {
  const hubs = useScoped('locations').filter((l) => l.type === 'Hub' && l.status === 'Active'), stock = useCollection('stock'), [id, setId] = useState(hubs[0]?.id ?? ''), hub = hubs.find((h) => h.id === id) ?? hubs[0], rows = stock.filter((s) => s.locationId === hub?.id)
  if (!hub) return <Page><Notice>Choose a Hub in the location selector. Spokes hold only small supplies from their Hub.</Notice></Page>
  return <Page actions={<><Select aria-label="Hub" className="!w-60" value={hub.id} onChange={(e) => setId(e.target.value)} options={hubs.map((h) => ({ value: h.id, label: h.name }))} /><Button to="/inventory/transfers">Request from Central Stores</Button></>}><Stats items={[{ label: 'Items held', value: rows.length }, { label: 'Stock value', value: inr(sum(rows, value)) }, { label: 'Low or out', value: rows.filter((s) => s.qty <= s.minQty).length, tone: 'amber' }, { label: 'Spokes supplied', value: stock.filter((s) => s.cityId === hub.cityId && s.locationId !== hub.id).length ? new Set(stock.filter((s) => s.cityId === hub.cityId && s.locationId !== hub.id).map((s) => s.locationId)).size : 0 }]} /><StockTable key={hub.id} rows={rows} /></Page>
}

function MovementTable({ rows, compact, onOpen }: { rows: StockMovement[]; compact?: boolean; onOpen?: () => void }) {
  const item = useLookup('items'), place = usePlaceName(), types = ['Goods receipt', 'Transfer in', 'Transfer out', 'Consumption', 'Count correction', 'Damaged', 'Expired', 'Missing']
  return <DataTable rows={rows} {...(compact ? {} : { searchText: (m: StockMovement) => `${m.code} ${item(m.itemId)?.name} ${m.by} ${m.reason}`, searchPlaceholder: 'Item, person or reason', dateOf: (m: StockMovement) => m.at, filters: [{ key: 't', label: 'Type', options: types, match: (m: StockMovement, v: string) => m.type === v }], exportAs: { name: 'Stock movements', module: 'Inventory' as const } })} onRowClick={onOpen} emptyTitle="No movements" columns={[{ key: 'i', header: 'Item', cell: (m) => <TwoLine top={item(m.itemId)?.name} bottom={m.code} />, mobile: 'title' }, { key: 'l', header: 'Location', cell: (m) => place(m.locationId) }, { key: 't', header: 'Type', cell: (m) => m.type }, { key: 'q', header: 'Change', align: 'right', cell: (m) => <span className={m.qty < 0 ? 'text-red-700' : 'text-emerald-800'}>{m.qty > 0 ? '+' : '−'}{number(Math.abs(m.qty))} {item(m.itemId)?.unit}</span>, sort: (m) => m.qty, mobile: 'status' }, ...(compact ? [] : [{ key: 'r', header: 'Reason', cell: (m: StockMovement) => m.reason }, { key: 'b', header: 'By', cell: (m: StockMovement) => m.by }]), { key: 'at', header: 'When', cell: (m) => dateTime(m.at), sort: (m) => m.at }]} />
}
export const Movements = () => <Page><MovementTable rows={[...useScoped('stockMovements')].sort((a, b) => b.at.localeCompare(a.at))} /></Page>

type AdjustType = 'Consumption' | 'Count correction' | 'Damaged' | 'Expired' | 'Missing'
function AdjustDialog({ types, onClose }: { types: AdjustType[]; onClose: () => void }) {
  const stock = useScoped('stock'), item = useLookup('items'), place = usePlaceName(), { locationId } = useScope(), sites = [...new Set(stock.map((s) => s.locationId))], at = (v: Record<string, unknown>) => stock.find((s) => s.locationId === v.locationId && s.itemId === v.itemId)
  return <FormDialog title={types.includes('Consumption') ? 'Record stock change' : 'Write off stock'} fields={[{ name: 'locationId', label: 'Location', type: 'select', required: true, options: sites.map((s) => ({ value: s, label: place(s) })) }, { name: 'itemId', label: 'Item', type: 'select', required: true, show: (v) => !!v.locationId, options: (v) => stock.filter((s) => s.locationId === v.locationId).map((s) => ({ value: s.itemId, label: item(s.itemId)?.name ?? '' })), help: (v) => { const s = at(v); return s && `${number(s.qty)} ${item(s.itemId)?.unit} in stock` } }, { name: 'type', label: 'Type', type: 'select', options: types, required: true }, { name: 'qty', label: 'Quantity', type: 'number', required: true, help: (v) => (v.type === 'Count correction' ? 'Use a minus sign when the count is lower.' : 'Enter the amount removed.') }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]} defaults={{ locationId: locationId !== 'all' ? locationId : '', type: types[0] }} submitLabel="Save" success="Stock updated and logged." onClose={onClose} onSubmit={(v) => adjustStock({ itemId: v.itemId, locationId: v.locationId, type: v.type, qty: v.qty, reason: v.reason })} />
}
export function Adjustments() {
  const rows = useScoped('stockMovements').filter((m) => m.type === 'Consumption' || m.type === 'Count correction'), can = useCan(), [add, setAdd] = useState(false)
  return <Page actions={can('Inventory', 'create') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Record change</Button>}><Notice>Staff record actual consumption. The system does not calculate assumed usage or forecast wastage.</Notice><MovementTable rows={rows} />{add && <AdjustDialog types={['Consumption', 'Count correction']} onClose={() => setAdd(false)} />}</Page>
}
export function WriteOffs() {
  const rows = useScoped('stockMovements').filter((m) => ['Damaged', 'Expired', 'Missing'].includes(m.type)), stock = useCollection('stock'), can = useCan(), [add, setAdd] = useState(false), cost = (t: string) => sum(rows.filter((m) => m.type === t), (m) => Math.abs(m.qty) * (stock.find((s) => s.itemId === m.itemId)?.unitCost ?? 0))
  return <Page actions={can('Inventory', 'create') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Write off stock</Button>}><Stats items={['Damaged', 'Expired', 'Missing'].map((t) => ({ label: t, value: inr(cost(t)), hint: `${rows.filter((m) => m.type === t).length} entries` }))} /><MovementTable rows={rows} />{add && <AdjustDialog types={['Damaged', 'Expired', 'Missing']} onClose={() => setAdd(false)} />}</Page>
}
