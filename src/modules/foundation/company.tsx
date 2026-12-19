import { Plus } from 'lucide-react'
import { useState } from 'react'
import { EntityForm, FormDialog, rules, type FieldDef } from '@/components/data/EntityForm'
import { DataTable } from '@/components/data/DataTable'
import { useFeedback } from '@/components/ui/overlay'
import { Button, Card, Input, Notice, Switch } from '@/components/ui/primitives'
import { StatusBadge } from '@/components/ui/status'
import { useCan, useCollection, usePlaceName } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { removeHoliday, saveCompany, saveHoliday, saveWorkingDay } from '@/services/administration.service'
import type { CompanySettings, Holiday, WorkingDay } from '@/types'
import { date, isoDay } from '@/utils/format'

const blankToNull = (v: number | string) => (v === '' || Number.isNaN(v) ? null : Number(v))

export function CompanySettingsPage() {
  const company = useCollection('company')[0], { toast } = useFeedback()
  const block = (title: string, description: string, fields: FieldDef[], map: (v: Record<string, never>) => Partial<CompanySettings> = (v) => v as Partial<CompanySettings>, note?: string) => (
    <Card title={title} description={description}>
      {note && <Notice tone="warning" className="mb-4">{note}</Notice>}
      <EntityForm fields={fields} defaults={Object.fromEntries(fields.map((f) => [f.name, (company as unknown as Record<string, unknown>)[f.name] ?? '']))} onSubmit={(v) => { saveCompany(map(Object.fromEntries(fields.map((f) => [f.name, v[f.name]])) as Record<string, never>), title); toast(`${title} saved.`) }}>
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
          {block('Document numbering', 'Prefixes for controlled document numbers', [{ name: 'invoicePrefix', label: 'Invoice prefix', required: true }, { name: 'creditNotePrefix', label: 'Credit note prefix', required: true }], undefined, 'Numbering rules need tax adviser confirmation before launch.')}
          {block('Pickup charge policy', 'For customers with repeated failed pickups', [{ name: 'pickupChargePolicy', label: 'Policy wording', type: 'textarea', placeholder: 'Not decided', help: 'The charge must be shown and accepted before a request is confirmed.' }])}
        </div>
      </div>
    </Page>
  )
}

export function WorkingHours() {
  const days = useCollection('workingDays'), can = useCan(), { attempt } = useFeedback()
  const [draft, setDraft] = useState<WorkingDay[]>(days)
  const dirty = JSON.stringify(draft) !== JSON.stringify(days)
  const set = (id: string, patch: Partial<WorkingDay>) => setDraft(draft.map((d) => (d.id === id ? { ...d, ...patch } : d)))
  const editable = can('Company settings', 'edit')
  return (
    <Page>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Weekly schedule" description="Sample hours. Confirm before launch.">
          <ul className="divide-y">{draft.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <span className="w-28 font-medium">{d.day}</span><Switch label={`${d.day} open`} checked={!d.closed} disabled={!editable} onChange={(on) => set(d.id, { closed: !on })} />
              {d.closed ? <span className="text-ink-mute">Closed</span> : <span className="flex items-center gap-2 max-sm:w-full"><Input type="time" aria-label={`${d.day} opens`} value={d.open} disabled={!editable} onChange={(e) => set(d.id, { open: e.target.value })} className="sm:!w-32" /><span className="text-ink-mute">to</span><Input type="time" aria-label={`${d.day} closes`} value={d.close} disabled={!editable} onChange={(e) => set(d.id, { close: e.target.value })} className="sm:!w-32" /></span>}
            </li>
          ))}</ul>
          {editable && <div className="flex justify-end gap-2 border-t pt-4"><Button disabled={!dirty} onClick={() => setDraft(days)}>Discard</Button><Button variant="primary" disabled={!dirty} onClick={() => attempt(() => draft.forEach(saveWorkingDay), 'Working hours saved.')}>Save hours</Button></div>}
        </Card>
        <Notice className="h-fit">These hours apply to every city, Hub and Spoke. Pickup and delivery scheduling follows them. For a one-off change at a single location, record an emergency closure under Holidays.</Notice>
      </div>
    </Page>
  )
}

export function Holidays() {
  const holidays = useCollection('holidays'), locations = useCollection('locations'), place = usePlaceName(), can = useCan(), { confirm, attempt } = useFeedback()
  const [dialog, setDialog] = useState<Holiday | 'new' | null>(null)
  const today = isoDay(new Date())
  const editable = can('Company settings', 'edit')
  const fields: FieldDef[] = [
    { name: 'name', label: 'Name', required: true, wide: true }, { name: 'date', label: 'Date', type: 'date', required: true }, { name: 'kind', label: 'Type', type: 'select', options: ['Company holiday', 'Emergency closure'], required: true },
    { name: 'locationId', label: 'Location', type: 'select', required: true, show: (v) => v.kind === 'Emergency closure', options: locations.map((l) => ({ value: l.id, label: l.name })), wide: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true, show: (v) => v.kind === 'Emergency closure', help: 'Saved in the audit log.' },
  ]
  return (
    <Page actions={editable && <Button variant="primary" icon={Plus} onClick={() => setDialog('new')}>Add holiday or closure</Button>}>
      <DataTable rows={[...holidays].sort((a, b) => a.date.localeCompare(b.date))} tabs={[{ value: 'up', label: 'Upcoming', match: (h) => h.date >= today }, { value: 'past', label: 'Past', match: (h) => h.date < today }]} searchText={(h) => `${h.name} ${h.reason}`} filters={[{ key: 'kind', label: 'Type', options: ['Company holiday', 'Emergency closure'], match: (h, v) => h.kind === v }]}
        columns={[{ key: 'name', header: 'Name', cell: (h) => <span className="font-medium">{h.name}</span>, mobile: 'title' }, { key: 'date', header: 'Date', cell: (h) => date(h.date), sort: (h) => h.date }, { key: 'kind', header: 'Type', cell: (h) => <StatusBadge status={h.kind} tone={h.kind === 'Company holiday' ? 'blue' : 'amber'} />, mobile: 'status' }, { key: 'loc', header: 'Applies to', cell: (h) => (h.locationId ? place(h.locationId) : 'Every location') }, { key: 'reason', header: 'Reason', cell: (h) => h.reason || '—' }]}
        actions={editable ? (h) => [{ label: 'Edit', onClick: () => setDialog(h) }, { label: 'Remove', danger: true, onClick: async () => { const { ok } = await confirm({ title: `Remove ${h.name}?`, body: 'Scheduling will treat this date as a normal working day.', confirmLabel: 'Remove', danger: true }); if (ok) attempt(() => removeHoliday(h), `${h.name} removed.`) } }] : undefined} />
      {dialog && <FormDialog as="modal" title={dialog === 'new' ? 'Add holiday or closure' : `Edit ${dialog.name}`} fields={fields} defaults={dialog === 'new' ? { kind: 'Company holiday' } : dialog} submitLabel="Save" success="Calendar updated." onClose={() => setDialog(null)} onSubmit={(v) => saveHoliday({ name: v.name, date: v.date, kind: v.kind, locationId: v.kind === 'Emergency closure' ? v.locationId : null, reason: v.kind === 'Emergency closure' ? v.reason : '' }, dialog === 'new' ? undefined : dialog.id)} />}
    </Page>
  )
}
