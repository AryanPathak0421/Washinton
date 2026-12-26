import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DataTable, type Column } from '@/components/data/DataTable'
import { FormDialog, rules } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { TwoLine } from '@/components/domain/domain'
import { Drawer, useFeedback } from '@/components/ui/overlay'
import { Button, DescriptionList, Notice } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, useRecord, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { addFollowUp, convertEnquiry, saveEnquiry, type EnquiryInput } from '@/services/customers.service'
import type { Enquiry } from '@/types'
import { ago, dateTime, fromLocalInput } from '@/utils/format'
import { SERVICE_OPTIONS } from '@/utils/catalogue'

function useColumns(): Column<Enquiry>[] {
  const city = useLookup('cities')
  return [
    { key: 'name', header: 'Enquirer', cell: (e) => <TwoLine top={e.name} bottom={e.mobile} />, sort: (e) => e.name, mobile: 'title' }, { key: 'code', header: 'Enquiry ID', cell: (e) => <TagId muted>{e.code}</TagId> }, { key: 'loc', header: 'Locality', cell: (e) => <TwoLine top={e.locality} bottom={`${city(e.cityId)?.name ?? ''} ${e.pin}`} /> },
    { key: 'svc', header: 'Interested in', cell: (e) => e.services.join(', ') }, { key: 'src', header: 'Source', cell: (e) => e.source }, { key: 'status', header: 'Status', cell: (e) => <StatusBadge status={e.status} />, mobile: 'status' },
  ]
}
function EnquiryDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const e = useRecord('enquiries', id)!, city = useLookup('cities'), can = useCan(), navigate = useNavigate(), { confirm, attempt } = useFeedback()
  const [follow, setFollow] = useState(false)
  const open = e.status === 'New' || e.status === 'Follow-up'
  const convert = async () => {
    const { ok } = await confirm({ title: `Create a customer profile for ${e.name}?`, body: 'This adds a customer only. It does not create a pickup request or an order.', confirmLabel: 'Create profile' })
    if (ok) { let key = ''; if (await attempt(async () => { key = await convertEnquiry(e) }, 'Customer profile created.')) navigate(`/customers/${key}`) }
  }
  return (
    <Drawer title={e.name} subtitle={<span className="flex items-center gap-2"><TagId muted>{e.code}</TagId><StatusBadge status={e.status} /></span>} onClose={onClose} footer={open && can('Enquiries', 'edit') && <><Button onClick={() => setFollow(true)}>Log follow-up</Button><Button variant="primary" onClick={convert}>Create customer profile</Button></>}>
      <DescriptionList items={[['Mobile', e.mobile], ['Email', e.email], ['City', city(e.cityId)?.name], ['Locality', `${e.locality}, ${e.pin}`], ['Interested in', e.services.join(', ')], ['Source', e.source], ['Received', dateTime(e.createdAt)], ['Next follow-up', dateTime(e.nextFollowUpAt)]]} />
      <div><h3 className="mb-1 font-semibold">Notes</h3><p className="text-ink-soft">{e.notes || 'No notes.'}</p></div>
      <div><h3 className="mb-2 font-semibold">Follow-up history</h3>{e.followUps.length ? <ul className="space-y-3">{e.followUps.map((f) => <li key={f.at} className="rounded-lg border px-3.5 py-2.5"><p>{f.note}</p><p className="mt-1 text-xs text-ink-mute">{f.by}, {dateTime(f.at)}{f.nextAt && `. Next: ${dateTime(f.nextAt)}`}</p></li>)}</ul> : <p className="text-ink-mute">No follow-ups yet.</p>}</div>
      <Notice>Give approximate verbal estimates only, and say clearly that they are estimates. Never share the price list.</Notice>
      {follow && <FollowUpDialog e={e} onClose={() => setFollow(false)} />}
    </Drawer>
  )
}
const FollowUpDialog = ({ e, onClose }: { e: Enquiry; onClose: () => void }) => <FormDialog as="modal" size="sm" columns={1} title={`Follow up with ${e.name}`} fields={[{ name: 'note', label: 'What was discussed', type: 'textarea', required: true }, { name: 'close', label: 'Close this enquiry', type: 'checkbox' }, { name: 'nextAt', label: 'Next follow-up', type: 'datetime-local', required: true, show: (v) => !v.close }]} submitLabel="Save follow-up" success="Follow-up saved." onClose={onClose} onSubmit={(v) => addFollowUp(e, v.note, v.close ? null : fromLocalInput(v.nextAt), !!v.close)} />

export function Enquiries() {
  const rows = useScoped('enquiries'), cities = useCollection('cities'), can = useCan(), columns = useColumns()
  const [open, setOpen] = useState<string | null>(null), [add, setAdd] = useState(false)
  const converted = rows.filter((e) => e.status === 'Converted').length
  return (
    <Page actions={can('Enquiries', 'create') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Add enquiry</Button>}>
      <Stats items={[{ label: 'Enquiries', value: rows.length }, { label: 'New', value: rows.filter((e) => e.status === 'New').length }, { label: 'In follow-up', value: rows.filter((e) => e.status === 'Follow-up').length, to: '/enquiries/follow-ups' }, { label: 'Converted', value: `${Math.round((converted / Math.max(rows.length, 1)) * 100)}%`, hint: 'Became customers' }]} />
      <DataTable rows={rows} columns={[...columns, { key: 'at', header: 'Received', cell: (e) => ago(e.createdAt), sort: (e) => e.createdAt }]} tabs={[{ value: 'open', label: 'Open', match: (e) => e.status === 'New' || e.status === 'Follow-up' }, { value: 'converted', label: 'Converted', match: (e) => e.status === 'Converted' }, { value: 'closed', label: 'Closed', match: (e) => e.status === 'Closed' }, { value: 'all', label: 'All', match: () => true }]} searchText={(e) => `${e.name} ${e.mobile} ${e.code} ${e.locality} ${e.pin}`} searchPlaceholder="Name, mobile, locality or PIN" dateOf={(e) => e.createdAt} filters={[{ key: 'src', label: 'Source', options: ['Phone call', 'WhatsApp', 'Walk-in', 'Website', 'Referral'], match: (e, v) => e.source === v }]} exportAs={{ name: 'Enquiries', module: 'Enquiries' }} onRowClick={(e) => setOpen(e.id)} />
      {open && <EnquiryDrawer id={open} onClose={() => setOpen(null)} />}
      {add && <FormDialog title="Add enquiry" subtitle="Records interest only" fields={[{ name: 'name', label: 'Name', required: true }, { name: 'mobile', label: 'Mobile', type: 'tel', required: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'source', label: 'Source', type: 'select', options: ['Phone call', 'WhatsApp', 'Walk-in', 'Website', 'Referral'], required: true }, { name: 'cityId', label: 'City', type: 'select', options: cities.map((c) => ({ value: c.id, label: c.name })), required: true }, { name: 'pin', label: 'PIN code', required: true, schema: rules.pin }, { name: 'locality', label: 'Locality', required: true, wide: true }, { name: 'services', label: 'Interested services', type: 'multi', options: SERVICE_OPTIONS, required: true }, { name: 'notes', label: 'Notes', type: 'textarea' }]} submitLabel="Add enquiry" success="Enquiry added." onClose={() => setAdd(false)} onSubmit={(v) => saveEnquiry(v as EnquiryInput)} />}
    </Page>
  )
}
export function FollowUps() {
  const rows = useScoped('enquiries').filter((e) => e.status === 'Follow-up' || e.status === 'New'), columns = useColumns(), can = useCan()
  const [open, setOpen] = useState<string | null>(null), [log, setLog] = useState<Enquiry | null>(null)
  const now = new Date().toISOString()
  const late = (e: Enquiry) => !!e.nextFollowUpAt && e.nextFollowUpAt < now
  return (
    <Page>
      <DataTable rows={[...rows].sort((a, b) => (a.nextFollowUpAt ?? '0').localeCompare(b.nextFollowUpAt ?? '0'))} tabs={[{ value: 'all', label: 'All open', match: () => true }, { value: 'late', label: 'Overdue', match: late }, { value: 'up', label: 'Upcoming', match: (e) => !!e.nextFollowUpAt && !late(e) }, { value: 'new', label: 'Never contacted', match: (e) => e.status === 'New' }]} searchText={(e) => `${e.name} ${e.mobile}`} searchPlaceholder="Name or mobile" rowTone={(e) => (late(e) ? 'red' : undefined)} onRowClick={(e) => setOpen(e.id)} emptyTitle="No follow-ups due"
        columns={[...columns.filter((c) => c.key !== 'src'), { key: 'next', header: 'Next follow-up', cell: (e) => (e.nextFollowUpAt ? <span className={late(e) ? 'font-medium text-red-700' : ''}>{dateTime(e.nextFollowUpAt)}</span> : 'Call now'), sort: (e) => e.nextFollowUpAt ?? '' }]} actions={can('Enquiries', 'edit') ? (e) => [{ label: 'Log follow-up', onClick: () => setLog(e) }] : undefined} />
      {open && <EnquiryDrawer id={open} onClose={() => setOpen(null)} />}{log && <FollowUpDialog e={log} onClose={() => setLog(null)} />}
    </Page>
  )
}
