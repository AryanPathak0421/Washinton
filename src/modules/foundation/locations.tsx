import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DataTable } from '@/components/data/DataTable'
import { EntityForm, FormDialog, rules, type FieldDef } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, HubSpokeMap, TwoLine } from '@/components/domain/domain'
import { useFeedback } from '@/components/ui/overlay'
import { Button, Card, DescriptionList, EmptyState, Notice, Select } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useHolidayCovers, useLookup, useRecord, useScoped, useWorkingHours, weekdayOf } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { NotFound } from '@/pages/NotFound'
import { saveCity, saveHub, saveSpoke, setCityStatus, type CityInput, type LocationInput } from '@/services/administration.service'
import type { City, CityStatus, Location } from '@/types'
import { date, dateTime, isoDay, kg } from '@/utils/format'
import { isOpen, sum } from '@/utils/metrics'
import { z } from 'zod'

const STATUSES: CityStatus[] = ['Planned', 'Setup in Progress', 'Ready for Launch', 'Active', 'Temporarily Suspended', 'Closed']
const statusFilter = { key: 'status', label: 'Status', options: STATUSES, match: (r: { status: string }, v: string) => r.status === v }

export function Cities() {
  const cities = useScopedCities(), locations = useCollection('locations'), employee = useLookup('employees')
  const navigate = useNavigate(), can = useCan(), { confirm, attempt } = useFeedback()
  const [selected, setSelected] = useState(cities[0]?.id)
  const city = cities.find((c) => c.id === selected) ?? cities[0]
  const change = async (c: City, status: CityStatus) => {
    const { ok, reason } = await confirm({ title: `${status === 'Active' ? 'Activate' : 'Suspend'} ${c.name}?`, body: status === 'Active' ? 'Customers with covered addresses will be able to request pickups.' : 'New pickup requests stop. Records stay available.', confirmLabel: status === 'Active' ? 'Activate city' : 'Suspend city', danger: status !== 'Active', reason: 'required' })
    if (ok) attempt(() => setCityStatus(c, status, reason), `${c.name} is now ${status.toLowerCase()}.`)
  }
  return (
    <Page actions={can('Cities & locations', 'create') && <Button variant="primary" icon={Plus} to="/cities/new">Add city</Button>}>
      <Stats items={[{ label: 'Cities', value: cities.length }, { label: 'Active', value: cities.filter((c) => c.status === 'Active').length }, { label: 'Hubs', value: locations.filter((l) => l.type === 'Hub' && cities.some((c) => c.id === l.cityId)).length, hint: 'Exactly one per city' }, { label: 'Spokes', value: locations.filter((l) => l.type === 'Spoke' && cities.some((c) => c.id === l.cityId)).length, hint: 'Collection only' }]} />
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <DataTable rows={cities} searchText={(c) => `${c.name} ${c.code} ${c.pins.join(' ')}`} searchPlaceholder="City, code or PIN" filters={[statusFilter]} exportAs={{ name: 'Cities', module: 'Cities & locations' }} onRowClick={(c) => setSelected(c.id)}
            columns={[
              { key: 'name', header: 'City', cell: (c) => <TwoLine top={c.name} bottom={`${c.code} · ${c.state}`} />, sort: (c) => c.name, mobile: 'title' },
              { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.status} />, sort: (c) => c.status, mobile: 'status' },
              { key: 'manager', header: 'City Manager', cell: (c) => employee(c.managerId)?.name ?? <span className="text-amber-800">Not assigned</span> },
              { key: 'spokes', header: 'Spokes', align: 'right', cell: (c) => locations.filter((l) => l.cityId === c.id && l.type === 'Spoke').length, sort: (c) => locations.filter((l) => l.cityId === c.id && l.type === 'Spoke').length },
              { key: 'pins', header: 'PIN codes', align: 'right', cell: (c) => c.pins.length },
            ]}
            actions={can('Cities & locations', 'edit') ? (c) => [{ label: 'Edit', onClick: () => navigate(`/cities/${c.id}/edit`) }, c.status === 'Active' ? { label: 'Suspend', danger: true, onClick: () => change(c, 'Temporarily Suspended') } : c.status === 'Closed' ? { label: 'Closed', onClick: () => undefined } : { label: 'Activate', onClick: () => change(c, 'Active') }].filter((a) => a.label !== 'Closed') : undefined} />
        </div>
        {city && <Card title={`${city.name} network`} description={city.launchDate ? `Launched ${date(city.launchDate)}` : 'Not launched'}><HubSpokeMap city={city} onSelect={(id) => navigate(`/locations/${id}`)} /><p className="mt-3 text-[13px] text-ink-mute">PIN codes covered: <span className="tnum">{city.pins.join(', ') || 'none yet'}</span></p>{city.notes && <p className="mt-1 text-[13px] text-ink-mute">{city.notes}</p>}</Card>}
      </div>
    </Page>
  )
}
function useScopedCities() {
  const cities = useCollection('cities')
  const scoped = useScoped('locations')
  return cities.filter((c) => scoped.some((l) => l.cityId === c.id))
}

export function CityForm() {
  const { id } = useParams()
  const city = useRecord('cities', id)
  const employees = useCollection('employees')
  const hub = useCollection('locations').find((l) => l.cityId === id && l.type === 'Hub')
  const navigate = useNavigate()
  const { toast } = useFeedback()
  if (id && !city) return <NotFound />
  const cityFields: FieldDef[] = [
    { name: 'name', label: 'City name', required: true }, { name: 'code', label: 'City code', required: true, schema: z.string().regex(/^[A-Z]{2,5}$/, 'Use 2 to 5 capital letters, such as KOC.'), help: 'Used in Order IDs. Keep it permanent.' },
    { name: 'state', label: 'State', required: true }, { name: 'status', label: 'Status', type: 'select', options: STATUSES, required: true, help: (v) => (v.status && v.status !== 'Active' ? 'Customers cannot request pickups until the city is active.' : undefined) },
    { name: 'managerId', label: 'City Manager', type: 'select', placeholder: 'Not assigned', options: employees.filter((e) => e.roles.includes('City Manager') && e.status === 'Active').map((e) => ({ value: e.id, label: e.name })) },
    { name: 'pins', label: 'PIN codes covered', type: 'textarea', help: 'Separate with commas. Pickups and home delivery work only in these.', schema: z.string().refine((v) => v.split(/[\s,]+/).filter(Boolean).every((p) => /^[1-9]\d{5}$/.test(p)), 'Each PIN code must have 6 digits.') },
    { name: 'notes', label: 'Notes', type: 'textarea' },
    { name: 'hubAddress', label: 'Hub address', required: true, wide: true }, { name: 'hubLocality', label: 'Hub locality', required: true }, { name: 'hubPin', label: 'Hub PIN code', required: true, schema: rules.pin }, { name: 'hubPhone', label: 'Hub phone', type: 'tel', required: true },
  ]
  return (
    <Page title={city ? `Edit ${city.name}` : 'Add city'}>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <EntityForm fields={cityFields} defaults={city ? { ...city, managerId: city.managerId ?? '', pins: city.pins.join(', '), hubAddress: hub?.address, hubLocality: hub?.locality, hubPin: hub?.pin, hubPhone: hub?.phone } : { state: 'Kerala', status: 'Planned' }}
            onSubmit={async (v) => { await saveCity(v as CityInput, id); toast(city ? `${v.name} updated.` : `${v.name} and its Hub were created.`); navigate('/cities') }}>
            <div className="flex justify-end gap-2 border-t pt-4"><Button to="/cities">Cancel</Button><Button type="submit" variant="primary">{city ? 'Save city' : 'Create city and Hub'}</Button></div>
          </EntityForm>
        </Card>
        <Notice className="h-fit">Every city has exactly one Hub, so the two are created in one step. Add Spokes later from the Spokes screen.</Notice>
      </div>
    </Page>
  )
}

const locationFields = (cities: City[], spoke: boolean): FieldDef[] => [
  { name: 'name', label: 'Name', required: true, wide: true },
  ...(spoke ? [{ name: 'cityId', label: 'City', type: 'select' as const, required: true, options: cities.filter((c) => c.status !== 'Closed').map((c) => ({ value: c.id, label: c.name })) }] : []),
  { name: 'status', label: 'Status', type: 'select', options: STATUSES, required: true },
  { name: 'address', label: 'Address', required: true, wide: true }, { name: 'locality', label: 'Locality', required: true }, { name: 'pin', label: 'PIN code', required: true, schema: rules.pin }, { name: 'phone', label: 'Phone', type: 'tel', required: true },
]
function LocationDialog({ spoke, location, onClose }: { spoke: boolean; location?: Location; onClose: () => void }) {
  const cities = useCollection('cities')
  return <FormDialog title={location ? `Edit ${location.name}` : 'Add Spoke'} subtitle={spoke ? 'Spokes collect garments. They cannot process them.' : undefined} fields={locationFields(cities, spoke)} defaults={location ?? { status: 'Planned' }} submitLabel={location ? 'Save' : 'Add Spoke'} success={location ? 'Location updated.' : 'Spoke added.'} onClose={onClose} onSubmit={(v) => (spoke ? saveSpoke(v as LocationInput, location?.id) : saveHub(location!.id, { name: v.name, status: v.status, address: v.address, locality: v.locality, pin: v.pin, phone: v.phone }))} />
}

export function Hubs() {
  const hubs = useScoped('locations').filter((l) => l.type === 'Hub')
  const city = useLookup('cities'), orders = useCollection('orders'), machines = useCollection('machines'), locations = useCollection('locations')
  const navigate = useNavigate(), can = useCan()
  const [edit, setEdit] = useState<Location | null>(null)
  return (
    <Page>
      <Notice>A Hub is created with its city and cannot be added on its own. To open a Hub in a new city, <button type="button" className="font-semibold underline" onClick={() => navigate('/cities/new')}>add the city</button>.</Notice>
      <DataTable rows={hubs} searchText={(l) => `${l.name} ${l.code} ${l.locality} ${l.pin}`} searchPlaceholder="Hub, locality or PIN" filters={[statusFilter]} onRowClick={(l) => navigate(`/locations/${l.id}`)} exportAs={{ name: 'Hubs', module: 'Cities & locations' }}
        columns={[
          { key: 'name', header: 'Hub', cell: (l) => <TwoLine top={l.name} bottom={`${l.locality}, ${l.pin}`} />, sort: (l) => l.name, mobile: 'title' }, { key: 'code', header: 'Code', cell: (l) => <TagId muted>{l.code}</TagId> }, { key: 'city', header: 'City', cell: (l) => city(l.cityId)?.name },
          { key: 'status', header: 'Status', cell: (l) => <StatusBadge status={l.status} />, mobile: 'status' }, { key: 'spokes', header: 'Spokes served', align: 'right', cell: (l) => locations.filter((s) => s.cityId === l.cityId && s.type === 'Spoke').length },
          { key: 'machines', header: 'Machine capacity', align: 'right', cell: (l) => kg(sum(machines.filter((m) => m.hubId === l.id), (m) => m.capacityKg)) }, { key: 'open', header: 'Open orders', align: 'right', cell: (l) => orders.filter((o) => o.hubId === l.id && isOpen(o)).length, sort: (l) => orders.filter((o) => o.hubId === l.id && isOpen(o)).length },
        ]}
        actions={can('Cities & locations', 'edit') ? (l) => [{ label: 'Edit', onClick: () => setEdit(l) }] : undefined} />
      {edit && <LocationDialog spoke={false} location={edit} onClose={() => setEdit(null)} />}
    </Page>
  )
}

export function Spokes() {
  const spokes = useScoped('locations').filter((l) => l.type === 'Spoke')
  const city = useLookup('cities'), cities = useCollection('cities'), orders = useCollection('orders'), transfers = useCollection('transfers')
  const navigate = useNavigate(), can = useCan()
  const [dialog, setDialog] = useState<Location | 'new' | null>(null)
  return (
    <Page actions={can('Cities & locations', 'create') && <Button variant="primary" icon={Plus} onClick={() => setDialog('new')}>Add Spoke</Button>}>
      <DataTable rows={spokes} searchText={(l) => `${l.name} ${l.code} ${l.locality} ${l.pin}`} searchPlaceholder="Spoke, locality or PIN" filters={[statusFilter, { key: 'city', label: 'City', options: cities.map((c) => ({ value: c.id, label: c.name })), match: (l, v) => l.cityId === v }]} onRowClick={(l) => navigate(`/locations/${l.id}`)} exportAs={{ name: 'Spokes', module: 'Cities & locations' }} emptyTitle="No Spokes here" emptyText="This city runs from its Hub only. Add a Spoke when demand supports it."
        columns={[
          { key: 'name', header: 'Spoke', cell: (l) => <TwoLine top={l.name} bottom={`${l.locality}, ${l.pin}`} />, sort: (l) => l.name, mobile: 'title' }, { key: 'code', header: 'Code', cell: (l) => <TagId muted>{l.code}</TagId> }, { key: 'city', header: 'City', cell: (l) => city(l.cityId)?.name, sort: (l) => city(l.cityId)?.name ?? '' },
          { key: 'status', header: 'Status', cell: (l) => <StatusBadge status={l.status} />, mobile: 'status' }, { key: 'orders', header: 'Orders received', align: 'right', cell: (l) => orders.filter((o) => o.receivingLocationId === l.id).length, sort: (l) => orders.filter((o) => o.receivingLocationId === l.id).length },
          { key: 'transfers', header: 'Open transfers', align: 'right', cell: (l) => transfers.filter((t) => (t.fromId === l.id || t.toId === l.id) && t.status !== 'Completed').length },
        ]}
        actions={can('Cities & locations', 'edit') ? (l) => [{ label: 'Edit', onClick: () => setDialog(l) }] : undefined} />
      {dialog && <LocationDialog spoke location={dialog === 'new' ? undefined : dialog} onClose={() => setDialog(null)} />}
    </Page>
  )
}

export function LocationDetails() {
  const { id } = useParams()
  const location = useRecord('locations', id), city = useRecord('cities', location?.cityId)
  const employees = useCollection('employees').filter((e) => e.locationId === id || (location && e.roles.includes('City Manager') && e.cityId === location.cityId))
  const orders = useCollection('orders').filter((o) => (location?.type === 'Hub' ? o.hubId === id : o.receivingLocationId === id))
  const machines = useCollection('machines').filter((m) => m.hubId === id), stock = useCollection('stock').filter((s) => s.locationId === id)
  const covers = useHolidayCovers()
  const holidays = useCollection('holidays').filter((h) => h.placeId && covers(h, id) && h.date >= isoDay(new Date()))
  const locations = useCollection('locations').filter((l) => l.cityId === location?.cityId)
  const navigate = useNavigate(), can = useCan(), today = useWorkingHours()(id).find((d) => d.day === weekdayOf(isoDay(new Date())))!
  const [edit, setEdit] = useState(false)
  if (!location || !city) return <NotFound />
  const hub = location.type === 'Hub'
  return (
    <Page title={location.name} description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={location.type} /><StatusBadge status={location.status} />{hub ? `Processes every garment collected in ${city.name}` : 'Collection only. Garments go to the Hub'}</span>}
      actions={<><Select aria-label="Switch location" className="!w-48" value={location.id} onChange={(e) => navigate(`/locations/${e.target.value}`)} options={locations.map((l) => ({ value: l.id, label: l.name }))} />{can('Cities & locations', 'edit') && <Button icon={Pencil} onClick={() => setEdit(true)}>Edit</Button>}</>}>
      <Stats items={[{ label: 'Open orders', value: orders.filter(isOpen).length }, { label: hub ? 'All orders processed' : 'All orders received', value: orders.length }, { label: 'Team', value: employees.length }, { label: 'Low stock items', value: stock.filter((s) => s.qty <= s.minQty).length }]} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Details" className="xl:col-span-2"><DescriptionList columns={3} items={[['Code', location.code], ['City', city.name], ['Phone', location.phone], ['Address', location.address], ['Locality', `${location.locality}, ${location.pin}`], ['Opened', date(location.openedOn)], ['Hours today', today.closed ? 'Closed' : `${today.open} to ${today.close}`], ...(hub ? [['PIN codes covered', city.pins.join(', ')] as [string, string], ['Machines', String(machines.length)] as [string, string], ['Rated capacity', kg(sum(machines, (m) => m.capacityKg))] as [string, string]] : [])]} />{holidays.map((h) => <Notice key={h.id} tone="warning" className="mt-4">{h.name} on {date(h.date)}. {h.reason}</Notice>)}</Card>
        <Card title="Network"><HubSpokeMap city={city} activeId={location.id} onSelect={(l) => navigate(`/locations/${l}`)} /></Card>
        <Card title="Team" className="xl:col-span-1">{employees.length ? <ul className="divide-y">{employees.map((e) => <li key={e.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><TwoLine top={e.name} bottom={e.roles.join(', ')} /><StatusBadge status={e.status} /></li>)}</ul> : <EmptyState title="No one assigned">Assign employees from the Employees screen.</EmptyState>}</Card>
        <div className="min-w-0 xl:col-span-2"><DataTable rows={orders} pageSize={6} onRowClick={(o) => navigate(`/orders/${o.id}`)} emptyTitle="No orders yet" columns={[{ key: 'code', header: 'Order ID', cell: (o) => <TagId>{o.code}</TagId>, mobile: 'title' }, { key: 'customer', header: 'Customer', cell: (o) => <CustomerName id={o.customerId} /> }, { key: 'intake', header: 'Intake', cell: (o) => o.intake }, { key: 'stage', header: 'Status', cell: (o) => <StatusBadge status={o.stage} />, mobile: 'status' }, { key: 'at', header: 'Received', cell: (o) => dateTime(o.createdAt) }]} /></div>
      </div>
      {edit && <LocationDialog spoke={!hub} location={location} onClose={() => setEdit(false)} />}
    </Page>
  )
}
