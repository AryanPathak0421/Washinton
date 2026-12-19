import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DataTable } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { SlaBadge, Timeline, TwoLine, UpdatedAt } from '@/components/domain/domain'
import { Drawer, useFeedback } from '@/components/ui/overlay'
import { Button, Card, DescriptionList, EmptyState, Notice, Switch } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, useMyNotifications, usePlaceName } from '@/hooks/useData'
import { useWorkItems, type SlaState, type WorkItem } from '@/hooks/useWorkItems'
import { Page } from '@/layouts/Page'
import { markAllRead, markRead, retryNotification, saveNotificationRule, saveSlaRule } from '@/services/platform.service'
import type { NotificationRule, SlaRule } from '@/types'
import { ago, dateTime, duration, minutesSince } from '@/utils/format'

const mins = (v: number | null) => (v === null ? <span className="text-ink-mute">Not set</span> : duration(v))
export function SlaDashboard() {
  const { items, now, refresh } = useWorkItems(), rules = useCollection('slaRules'), can = useCan(), [edit, setEdit] = useState<SlaRule | null>(null), n = (s: SlaState, stage?: string) => items.filter((i) => i.state === s && (!stage || i.stage === stage)).length, unset = rules.filter((r) => r.targetMins === null).length
  return (
    <Page actions={<UpdatedAt now={now} refresh={refresh} />}>
      {unset > 0 && <Notice tone="warning">{unset} of {rules.length} time limits are not set, because the exact thresholds are still to be confirmed. Until then, work counts as overdue only when it passes its own scheduled or promised time.</Notice>}
      <Stats items={[{ label: 'Overdue', value: n('Overdue'), tone: 'red', to: '/sla/overdue' }, { label: 'Approaching limit', value: n('Approaching limit'), tone: 'amber', hint: 'Needs a warning window' }, { label: 'On track', value: n('On track') }, { label: 'No limit set', value: n('No limit set') }]} />
      <DataTable rows={rules} pageSize={25} columns={[{ key: 's', header: 'Stage', cell: (r) => <span className="font-medium">{r.stage}</span>, mobile: 'title' }, { key: 't', header: 'Time limit', cell: (r) => mins(r.targetMins) }, { key: 'w', header: 'Warn before', cell: (r) => mins(r.warningMins) }, { key: 'o', header: 'Open', align: 'right', cell: (r) => items.filter((i) => i.stage === r.stage).length }, { key: 'a', header: 'Approaching', align: 'right', cell: (r) => n('Approaching limit', r.stage) }, { key: 'd', header: 'Overdue', align: 'right', cell: (r) => <span className={n('Overdue', r.stage) ? 'font-semibold text-red-700' : ''}>{n('Overdue', r.stage)}</span> }]} actions={can('SLA & notifications', 'edit') ? (r) => [{ label: 'Set limit', onClick: () => setEdit(r) }] : undefined} />
      <p className="text-[13px] text-ink-mute">Limits apply to every city. Rules for pausing the clock during holidays, customer holds and failed attempts are still to be specified.</p>
      {edit && <FormDialog as="modal" size="sm" columns={1} title={`${edit.stage} time limit`} subtitle="Use only values confirmed by the business" fields={[{ name: 'targetMins', label: 'Time limit (minutes)', type: 'number', min: 1, placeholder: 'Not set', help: 'Counted from when the task entered this stage.' }, { name: 'warningMins', label: 'Warn this many minutes before', type: 'number', min: 1, placeholder: 'Not set' }]} defaults={{ targetMins: edit.targetMins ?? '', warningMins: edit.warningMins ?? '' }} submitLabel="Save limit" success="Time limit saved. All timers updated." onClose={() => setEdit(null)} onSubmit={(v) => saveSlaRule(edit, Number.isFinite(v.targetMins) ? v.targetMins : null, Number.isFinite(v.warningMins) ? v.warningMins : null)} />}
    </Page>
  )
}
function WorkTable({ overdueOnly }: { overdueOnly?: boolean }) {
  const { items, now, refresh } = useWorkItems(), rules = useCollection('slaRules'), place = usePlaceName(), navigate = useNavigate(), order = useLookup('orders'), [open, setOpen] = useState<WorkItem | null>(null), rows = overdueOnly ? items.filter((i) => i.state === 'Overdue') : items, city = useLookup('cities')
  return (
    <Page actions={<UpdatedAt now={now} refresh={refresh} />}>
      <DataTable rows={rows} rowTone={(i) => (i.state === 'Overdue' ? 'red' : i.state === 'Approaching limit' ? 'amber' : undefined)} searchText={(i) => `${i.ref} ${i.responsible} ${i.reason}`} searchPlaceholder="Order, pickup or person" filters={[{ key: 's', label: 'Stage', options: rules.map((r) => r.stage), match: (i, v) => i.stage === v }, ...(overdueOnly ? [] : [{ key: 'st', label: 'Status', options: ['Overdue', 'Approaching limit', 'On track', 'No limit set'], match: (i: WorkItem, v: string) => i.state === v }])]} exportAs={{ name: overdueOnly ? 'Overdue tasks' : 'Pending work', module: 'Reports' }} onRowClick={setOpen} emptyTitle={overdueOnly ? 'Nothing is overdue' : 'Nothing is pending'}
        columns={[{ key: 'r', header: 'Reference', cell: (i) => <TagId muted>{i.ref}</TagId>, mobile: 'title' }, { key: 's', header: 'Stage', cell: (i) => i.stage, sort: (i) => i.stage }, { key: 'a', header: 'Action needed', cell: (i) => <TwoLine top={i.action} bottom={i.reason} /> }, { key: 'l', header: 'Location', cell: (i) => place(i.locationId) }, { key: 'p', header: 'Responsible', cell: (i) => i.responsible, sort: (i) => i.responsible }, { key: 'g', header: 'Open for', cell: (i) => duration(minutesSince(i.since, now)), sort: (i) => i.since }, { key: 'd', header: 'Time limit', cell: (i) => <SlaBadge item={i} now={now} />, sort: (i) => i.dueAt ?? '9', mobile: 'status' }]} />
      {open && <Drawer title={open.action} subtitle={<span className="flex items-center gap-2"><TagId muted>{open.ref}</TagId><SlaBadge item={open} now={now} /></span>} onClose={() => setOpen(null)} footer={<Button variant="primary" onClick={() => navigate(open.link)}>Open record</Button>}><DescriptionList items={[['Stage', open.stage], ['Reason', open.reason], ['Responsible', open.responsible], ['Location', place(open.locationId)], ['City', city(open.cityId)?.name], ['Open since', dateTime(open.since)], ['Open for', duration(minutesSince(open.since, now))], ['Due', dateTime(open.dueAt)]]} />{order(open.orderId) && <div><h3 className="mb-3 font-semibold">Event history</h3><Timeline events={order(open.orderId)!.timeline} /></div>}</Drawer>}
    </Page>
  )
}
export const PendingWork = () => <WorkTable />
export const OverdueTasks = () => <WorkTable overdueOnly />

export function NotificationCentre() {
  const all = useMyNotifications(), navigate = useNavigate(), [only, setOnly] = useState(false), list = only ? all.filter((n) => !n.read) : all, unread = all.filter((n) => !n.read).length
  return (
    <Page actions={<><label className="flex min-h-9 items-center gap-2.5"><Switch label="Unread only" checked={only} onChange={setOnly} />Unread only</label><Button disabled={!unread} onClick={() => markAllRead(all.map((n) => n.id))}>Mark all read</Button></>}>
      <Card flush>{list.length ? <ul className="divide-y">{list.map((n) => <li key={n.id}><button type="button" onClick={() => { markRead(n.id); navigate(n.link) }} className={`flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-canvas sm:px-5 ${n.read ? '' : 'bg-brand-50/50'}`}><span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? 'bg-line-strong' : 'bg-brand-600'}`} /><span className="min-w-0 flex-1"><span className="block font-medium">{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</span><span className="text-ink-soft">{n.body}</span></span><span className="shrink-0 text-[13px] text-ink-mute">{ago(n.at)}</span></button></li>)}</ul> : <EmptyState title="You are up to date" />}</Card>
    </Page>
  )
}
export function NotificationHistory() {
  const rows = useCollection('notifications'), can = useCan(), { attempt } = useFeedback()
  return (
    <Page>
      <Stats items={(['Delivered', 'Queued', 'Retrying', 'Failed'] as const).map((s) => ({ label: s, value: rows.filter((n) => n.status === s).length, tone: s === 'Failed' ? 'red' as const : undefined }))} />
      <Notice>Sample records. No WhatsApp or push message has been sent from this application.</Notice>
      <DataTable rows={rows} tabs={[{ value: 'c', label: 'Customers', match: (n) => n.audience === 'Customer' }, { value: 's', label: 'Staff', match: (n) => n.audience === 'Staff' }]} searchText={(n) => `${n.recipient} ${n.event} ${n.body}`} searchPlaceholder="Recipient or event" dateOf={(n) => n.at} filters={[{ key: 'c', label: 'Channel', options: ['WhatsApp', 'Push', 'In-app'], match: (n, v) => n.channel === v }, { key: 's', label: 'Status', options: ['Delivered', 'Queued', 'Retrying', 'Failed'], match: (n, v) => n.status === v }]} exportAs={{ name: 'Notification history', module: 'SLA & notifications' }} columns={[{ key: 'e', header: 'Event', cell: (n) => <TwoLine top={n.event} bottom={n.body} />, mobile: 'title' }, { key: 'r', header: 'Recipient', cell: (n) => n.recipient }, { key: 'c', header: 'Channel', cell: (n) => n.channel }, { key: 'n', header: 'Retries', align: 'right', cell: (n) => n.retries }, { key: 's', header: 'Status', cell: (n) => <StatusBadge status={n.status} />, mobile: 'status' }, { key: 'at', header: 'When', cell: (n) => dateTime(n.at), sort: (n) => n.at }]} actions={can('SLA & notifications', 'edit') ? (n) => (n.status === 'Failed' ? [{ label: 'Retry', onClick: () => attempt(() => retryNotification(n), 'Queued again.') }] : []) : undefined} />
    </Page>
  )
}
function RuleScreen({ channel }: { channel: 'whatsapp' | 'push' }) {
  const rules = useCollection('notificationRules'), can = useCan(), edit = can('Integrations', 'edit'), { toast } = useFeedback(), [open, setOpen] = useState<NotificationRule | null>(null), name = channel === 'whatsapp' ? 'WhatsApp' : 'Push', link = useCollection('integrations').find((i) => i.id === 'whatsapp')
  return (
    <Page actions={channel === 'whatsapp' && <Button to="/integrations/whatsapp">Account configuration</Button>}>
      {channel === 'whatsapp' && link?.status === 'Not configured' && <Notice tone="warning">The WhatsApp Business account is not configured. You can prepare events and wording now.</Notice>}
      {(['Customer', 'Staff'] as const).map((aud) => <Card key={aud} title={`${aud} notifications`} description={aud === 'Customer' ? 'Sent only to customers who agreed to receive them' : 'Sent by role and location'}><ul className="divide-y">{rules.filter((r) => r.audience === aud).map((r) => <li key={r.id} className="flex items-start justify-between gap-4 py-3.5 first:pt-0 last:pb-0"><div className="min-w-0"><p className="font-medium">{r.event}</p><p className="text-[13px] break-words text-ink-mute">{r.template}</p>{edit && <button type="button" className="mt-1 min-h-7 text-[13px] font-medium text-brand-700 hover:underline" onClick={() => setOpen(r)}>Edit wording</button>}</div><Switch label={`${r.event} by ${name}`} disabled={!edit} checked={r[channel]} onChange={(v) => { saveNotificationRule(r.id, { [channel]: v }); toast(`${r.event}: ${name} ${v ? 'on' : 'off'}.`) }} /></li>)}</ul></Card>)}
      {open && <FormDialog as="modal" columns={1} title={`Wording for ${open.event.toLowerCase()}`} fields={[{ name: 'template', label: 'Message', type: 'textarea', required: true, help: 'Keep the fields in double braces. WhatsApp templates need provider approval before use.' }]} defaults={open} submitLabel="Save wording" success="Wording saved." onClose={() => setOpen(null)} onSubmit={(v) => saveNotificationRule(open.id, { template: v.template })} />}
    </Page>
  )
}
export const WhatsAppNotifications = () => <RuleScreen channel="whatsapp" />
export const PushNotifications = () => <RuleScreen channel="push" />
