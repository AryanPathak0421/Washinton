import { Plus } from 'lucide-react'
import { useState } from 'react'
import { EntityForm, FormDialog, rules, type FieldDef } from '@/components/data/EntityForm'
import { DataTable } from '@/components/data/DataTable'
import { useFeedback } from '@/components/ui/overlay'
import { Button, Card, Input, Notice, Switch } from '@/components/ui/primitives'
import { StatusBadge } from '@/components/ui/status'
import { useCan, useCollection, useHolidayCovers, useLookup, useScope, useWorkingHours } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { clearWorkingHours, removeHoliday, saveCompany, saveHoliday, saveWorkingHours } from '@/services/administration.service'
import type { CompanySettings, Holiday, Location, WorkingDay } from '@/types'
import { date, isoDay } from '@/utils/format'

const blankToNull = (v: number | string) => (v === '' || Number.isNaN(v) ? null : Number(v))

export function CompanySettingsPage() {
  const company = useCollection('company')[0], { toast } = useFeedback()
  const block = (title: string, description: string, fields: FieldDef[], map: (v: Record<string, never>) => Partial<CompanySettings> = (v) => v as Partial<CompanySettings>, note?: string) => (
    <Card title={title} description={description}>
      {note && <Notice tone="warning" className="mb-4">{note}</Notice>}
      <EntityForm fields={fields} defaults={Object.fromEntries(fields.map((f) => [f.name, (company as unknown as Record<string, unknown>)[f.name] ?? '']))} onSubmit={async (v) => { await saveCompany(map(Object.fromEntries(fields.map((f) => [f.name, v[f.name]])) as Record<string, never>)); toast(`${title} saved.`) }}>
        <div className="flex justify-end"><Button type="submit" variant="primary">Save {title.toLowerCase()}</Button></div>
      </EntityForm>
    </Card>
  )
  return (
    <Page>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {block('Business identity', 'Printed on invoices, receipts and packing labels', [{ name: 'legalName', label: 'Legal name', required: true }, { name: 'brandName', label: 'Brand name', required: true }, { name: 'gstin', label: 'GSTIN', schema: rules.gstin, help: 'Enter the existing Kerala registration.' }, { name: 'registeredState', label: 'Registered state', required: true }, { name: 'address', label: 'Registered address', type: 'textarea', required: true }, { name: 'supportPhone', label: 'Support phone', type: 'tel', required: true }, { name: 'supportEmail', label: 'Support email', type: 'email', required: true }])}
        <div className="space-y-5">
          {block('Approval limits', 'Amounts a City Manager can approve without the Owner', [{ name: 'expenseApprovalLimit', label: 'Expense limit (₹)', type: 'number', min: 0, placeholder: 'Not set' }, { name: 'discountApprovalLimitPct', label: 'Discount limit (%)', type: 'number', min: 0, max: 100, placeholder: 'Not set' }], (v) => ({ expenseApprovalLimit: blankToNull(v.expenseApprovalLimit), discountApprovalLimitPct: blankToNull(v.discountApprovalLimitPct) }), company.expenseApprovalLimit === null ? 'No expense limit is confirmed yet. Until one is set, every expense goes to the Owner.' : undefined)}
          {block('Document numbering', 'Prefixes for controlled document numbers', [{ name: 'invoicePrefix', label: 'Invoice prefix', required: true, help: 'Up to 4 capital letters or numbers.' }, { name: 'creditNotePrefix', label: 'Credit note prefix', required: true, help: 'Up to 4 capital letters or numbers.' }], undefined, 'Numbering rules need tax adviser confirmation before launch.')}
          {block('Quotation for the customer', 'In the customer app and behind the quotation link', [{ name: 'showItemPrices', label: 'Show the price of each item', type: 'checkbox', help: 'Without it, customers see only the total.' }], (v) => ({ showItemPrices: !!v.showItemPrices }))}
          {block('Promised date', 'Set when the customer approves the quotation', [{ name: 'promiseDays', label: 'Open days after approval', type: 'number', min: 1, max: 60, step: 1, placeholder: 'Not set', help: 'Closed days and holidays of the Hub do not count. A date typed by staff stays. Leave empty to set no date.' }], (v) => ({ promiseDays: blankToNull(v.promiseDays) }))}
          {block('Pickup charge policy', 'For customers with repeated failed pickups', [{ name: 'pickupChargePolicy', label: 'Policy wording', type: 'textarea', placeholder: 'Not decided', help: 'The charge must be shown and accepted before a request is confirmed.' }])}
        </div>
      </div>
    </Page>
  )
}

const COMPANY = 'company'
/** Open locations of a city, Hub first. */
const cityLocations = (list: Location[], cityId: string) => list.filter((l) => l.cityId === cityId && l.status !== 'Closed').sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
export function WorkingHours() {
  const { cityId, locationId } = useScope()
  // The top bar decides where the screen opens. Changing it there opens that place.
  return <HoursEditor key={`${cityId}/${locationId}`} start={locationId !== 'all' ? locationId : cityId !== 'all' ? cityId : COMPANY} />
}
function HoursEditor({ start }: { start: string }) {
  const { cityId } = useScope(), cities = useCollection('cities').filter((c) => c.status !== 'Closed' && (cityId === 'all' || c.id === cityId)), locations = useCollection('locations'), own = useLookup('placeHours')
  const hoursOf = useWorkingHours(), can = useCan(), { attempt, confirm } = useFeedback()
  const [place, setPlace] = useState(start), [draft, setDraft] = useState<WorkingDay[] | null>(null)
  const location = locations.find((l) => l.id === place), city = cities.find((c) => c.id === (location?.cityId ?? place))
  const isCompany = place === COMPANY, hasOwn = !!own(place), name = isCompany ? 'All cities' : (location?.name ?? city?.name ?? '')
  const parent = location && own(location.cityId) ? city!.name : 'company'
  const saved = hoursOf(isCompany ? null : place), days = draft ?? saved, dirty = JSON.stringify(days) !== JSON.stringify(saved)
  const set = (id: string, patch: Partial<WorkingDay>) => setDraft(days.map((d) => (d.id === id ? { ...d, ...patch } : d)))
  const editable = can('Company settings', 'edit')
  const open = async (id: string) => {
    if (id === place) return
    if (dirty && !(await confirm({ title: `Discard changes to ${name}?`, body: 'The new hours are not saved yet.', confirmLabel: 'Discard changes', danger: true })).ok) return
    setDraft(null); setPlace(id)
  }
  const reset = async () => {
    const { ok } = await confirm({ title: `Use ${parent} hours for ${name}?`, body: `The separate hours for ${name} are removed.`, confirmLabel: `Use ${parent} hours` })
    if (ok && await attempt(() => clearWorkingHours(place), `${name} now follows ${parent} hours.`)) setDraft(null)
  }
  const row = (id: string, label: string, note: string, nested = false) => (
    <li key={id}><button type="button" aria-current={id === place || undefined} onClick={() => open(id)} className={`flex min-h-10 w-full flex-wrap items-center justify-between gap-x-3 rounded-lg px-3 py-1.5 text-left hover:bg-brand-50 ${nested ? 'pl-7' : 'font-medium'} ${id === place ? 'bg-brand-100 text-brand-800' : ''}`}><span>{label}</span><span className={`shrink-0 text-xs font-normal ${own(id) ? 'text-brand-800' : 'text-ink-mute'}`}>{note}</span></button></li>
  )
  return (
    <Page>
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Card title="City, Hub or Spoke" description="Choose whose hours to see or change">
          <ul className="-mx-2 space-y-0.5">
            {row(COMPANY, 'All cities', 'Company hours')}
            {cities.map((c) => [row(c.id, c.name, own(c.id) ? 'Own hours' : 'Same as company'), ...cityLocations(locations, c.id).map((l) => row(l.id, l.name, own(l.id) ? 'Own hours' : own(c.id) ? 'Same as city' : 'Same as company', true))])}
          </ul>
        </Card>
        <div className="min-w-0 space-y-5 lg:col-span-2">
          <Card title={isCompany ? 'Company hours' : `${name} hours`} description={isCompany ? 'Used by every city and Hub without its own hours' : hasOwn ? 'Own hours' : `Same as ${parent} hours. Save a change to give ${name} its own hours.`} actions={editable && hasOwn && <Button size="sm" onClick={reset}>Use {parent} hours</Button>}>
            <ul className="divide-y">{days.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <span className="w-28 font-medium">{d.day}</span><Switch label={`${d.day} open`} checked={!d.closed} disabled={!editable} onChange={(on) => set(d.id, { closed: !on })} />
                {d.closed ? <span className="text-ink-mute">Closed</span> : <span className="flex items-center gap-2 max-sm:w-full"><Input type="time" aria-label={`${d.day} opens`} value={d.open} disabled={!editable} onChange={(e) => set(d.id, { open: e.target.value })} className="sm:!w-32" /><span className="text-ink-mute">to</span><Input type="time" aria-label={`${d.day} closes`} value={d.close} disabled={!editable} onChange={(e) => set(d.id, { close: e.target.value })} className="sm:!w-32" /></span>}
              </li>
            ))}</ul>
            {editable && <div className="flex justify-end gap-2 border-t pt-4"><Button disabled={!dirty} onClick={() => setDraft(null)}>Discard</Button><Button variant="primary" disabled={!dirty} onClick={async () => { if (await attempt(() => saveWorkingHours(isCompany ? null : place, days), `${isCompany ? 'Company' : name} hours saved.`)) setDraft(null) }}>Save hours</Button></div>}
          </Card>
          <Notice>A Hub or Spoke uses its own hours if it has them, then its city’s, then the company’s. Pickup and delivery times are checked against the Hub’s hours. For a single day, add a holiday or closure under Holidays.</Notice>
        </div>
      </div>
    </Page>
  )
}

export function Holidays() {
  const holidays = useCollection('holidays'), cities = useCollection('cities'), locations = useCollection('locations'), covers = useHolidayCovers(), { cityId, locationId } = useScope(), can = useCan(), { confirm, attempt } = useFeedback()
  const [dialog, setDialog] = useState<Holiday | 'new' | null>(null)
  const today = isoDay(new Date())
  const cityOf = (h: Holiday) => locations.find((l) => l.id === h.placeId)?.cityId ?? h.placeId
  const rows = holidays.filter((h) => (locationId !== 'all' ? covers(h, locationId) : cityId === 'all' || !h.placeId || cityOf(h) === cityId)).sort((a, b) => a.date.localeCompare(b.date))
  const appliesTo = (h: Holiday) => { const c = cities.find((x) => x.id === h.placeId); return !h.placeId ? 'Every location' : c ? `All of ${c.name}` : (locations.find((l) => l.id === h.placeId)?.name ?? '—') }
  const places = [{ value: 'all', label: 'Every location' }, ...cities.filter((c) => c.status !== 'Closed').flatMap((c) => [{ value: c.id, label: `All of ${c.name}` }, ...cityLocations(locations, c.id).map((l) => ({ value: l.id, label: l.name }))])]
  const editable = can('Company settings', 'edit')
  const fields: FieldDef[] = [
    { name: 'name', label: 'Name', required: true, wide: true }, { name: 'date', label: 'Date', type: 'date', required: true }, { name: 'kind', label: 'Type', type: 'select', options: ['Holiday', 'Emergency closure'], required: true },
    { name: 'placeId', label: 'Applies to', type: 'select', required: true, options: places, wide: true, help: (v) => (v.kind === 'Emergency closure' && v.placeId === 'all' ? 'Choose the city, Hub or Spoke that is closed.' : cities.some((c) => c.id === v.placeId) ? 'Covers the Hub and every Spoke in this city.' : undefined) }, { name: 'reason', label: 'Reason', type: 'textarea', required: true, show: (v) => v.kind === 'Emergency closure', help: 'Saved in the audit log.' },
  ]
  return (
    <Page actions={editable && <Button variant="primary" icon={Plus} onClick={() => setDialog('new')}>Add holiday or closure</Button>}>
      <DataTable rows={rows} tabs={[{ value: 'up', label: 'Upcoming', match: (h) => h.date >= today }, { value: 'past', label: 'Past', match: (h) => h.date < today }]} searchText={(h) => `${h.name} ${h.reason} ${appliesTo(h)}`} filters={[{ key: 'kind', label: 'Type', options: ['Holiday', 'Emergency closure'], match: (h, v) => h.kind === v }]}
        columns={[{ key: 'name', header: 'Name', cell: (h) => <span className="font-medium">{h.name}</span>, mobile: 'title' }, { key: 'date', header: 'Date', cell: (h) => date(h.date), sort: (h) => h.date }, { key: 'kind', header: 'Type', cell: (h) => <StatusBadge status={h.kind} tone={h.kind === 'Holiday' ? 'blue' : 'amber'} />, mobile: 'status' }, { key: 'loc', header: 'Applies to', cell: appliesTo, sort: appliesTo }, { key: 'reason', header: 'Reason', cell: (h) => h.reason || '—' }]}
        actions={editable ? (h) => [{ label: 'Edit', onClick: () => setDialog(h) }, { label: 'Remove', danger: true, onClick: async () => { const { ok } = await confirm({ title: `Remove ${h.name}?`, body: `${appliesTo(h)}. Scheduling will treat this date as a normal working day.`, confirmLabel: 'Remove', danger: true }); if (ok) attempt(() => removeHoliday(h), `${h.name} removed.`) } }] : undefined} />
      {dialog && <FormDialog as="modal" title={dialog === 'new' ? 'Add holiday or closure' : `Edit ${dialog.name}`} fields={fields} defaults={dialog === 'new' ? { kind: 'Holiday', placeId: locationId !== 'all' ? locationId : cityId } : { ...dialog, placeId: dialog.placeId ?? 'all' }} submitLabel="Save" success="Calendar updated." onClose={() => setDialog(null)} onSubmit={(v) => saveHoliday({ name: v.name, date: v.date, kind: v.kind, placeId: v.placeId === 'all' ? null : v.placeId, reason: v.kind === 'Emergency closure' ? v.reason : '' }, dialog === 'new' ? undefined : dialog.id)} />}
    </Page>
  )
}
