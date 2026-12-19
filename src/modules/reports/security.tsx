import { useState } from 'react'
import { DataTable } from '@/components/data/DataTable'
import { Stats } from '@/components/data/Stats'
import { TwoLine } from '@/components/domain/domain'
import { Drawer, useFeedback } from '@/components/ui/overlay'
import { Avatar, Button, Card, DescriptionList, Input, Notice, Progress, Select, Switch, Tabs } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, usePlaceName, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { useEmployeeStatusAction } from '@/modules/foundation/people'
import { confirmAccessReview } from '@/services/administration.service'
import { revokeSession, saveSetting, setMfa } from '@/services/platform.service'
import { PERMISSION_MODULES, type AuditLog, type Employee, type SystemSetting } from '@/types'
import { ago, dateTime, duration, minutesSince } from '@/utils/format'
import { groupBy } from '@/utils/metrics'

export function SecurityDashboard() {
  const employees = useCollection('employees').filter((e) => e.status === 'Active'), sessions = useCollection('sessions').filter((s) => s.status === 'Active'), logins = useCollection('loginEvents'), logs = useCollection('auditLogs'), employee = useLookup('employees'), failed = logins.filter((l) => l.result !== 'Success'), mfa = employees.filter((e) => e.mfaEnabled).length, reviews = employees.filter((e) => !e.accessReviewed)
  return (
    <Page>
      <Stats items={[{ label: 'Active sessions', value: sessions.length, to: '/security/sessions' }, { label: 'Failed sign-ins', value: failed.length, hint: 'In recent attempts', to: '/security/sessions', tone: 'amber' }, { label: 'MFA turned on', value: `${mfa} of ${employees.length}`, to: '/security/mfa' }, { label: 'Access reviews due', value: reviews.length, to: '/security/permission-audit', tone: reviews.length ? 'amber' : undefined }]} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title="Failed sign-ins"><ul className="divide-y">{failed.slice(0, 6).map((l) => <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><TwoLine top={employee(l.employeeId)?.name} bottom={`${l.device}, ${ago(l.at).toLowerCase()}`} /><StatusBadge status={l.result} /></li>)}</ul></Card>
        <Card title="Sensitive activity" actions={<Button size="sm" to="/security/audit">Audit logs</Button>}><ul className="divide-y">{logs.filter((l) => ['Permission', 'Security', 'Employee', 'Financial', 'Export'].includes(l.area)).slice(0, 6).map((l) => <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><TwoLine top={l.action} bottom={`${l.actor}, ${l.entity}`} /><span className="text-[13px] whitespace-nowrap text-ink-mute">{ago(l.at)}</span></li>)}</ul></Card>
      </div>
      <Notice>These figures are demonstration records. Real protection, including access checks on every request, is enforced by the backend.</Notice>
    </Page>
  )
}
export function Sessions() {
  const sessions = useCollection('sessions'), logins = useCollection('loginEvents'), employee = useLookup('employees'), can = useCan(), { confirm, attempt } = useFeedback(), [tab, setTab] = useState('sessions')
  return (
    <Page>
      <Tabs value={tab} onChange={setTab} items={[{ value: 'sessions', label: 'Active sessions', count: sessions.filter((s) => s.status === 'Active').length }, { value: 'logins', label: 'Sign-in attempts', count: logins.length }]} />
      {tab === 'sessions' ? <DataTable key="s" rows={sessions} searchText={(s) => `${employee(s.employeeId)?.name} ${s.device} ${s.place}`} searchPlaceholder="Employee, device or place" filters={[{ key: 'a', label: 'App', options: ['Owner/Admin Panel', 'Store Panel', 'Rider App'], match: (s, v) => s.app === v }, { key: 's', label: 'Status', options: ['Active', 'Revoked'], match: (s, v) => s.status === v }]} columns={[{ key: 'e', header: 'Employee', cell: (s) => <TwoLine top={<>{employee(s.employeeId)?.name}{s.current && <span className="font-normal text-ink-mute"> (you)</span>}</>} bottom={employee(s.employeeId)?.roles.join(', ')} />, mobile: 'title' }, { key: 'a', header: 'App', cell: (s) => s.app }, { key: 'd', header: 'Device', cell: (s) => <TwoLine top={<span className="font-normal">{s.device}</span>} bottom={s.place} /> }, { key: 'in', header: 'Signed in', cell: (s) => dateTime(s.signedInAt), sort: (s) => s.signedInAt }, { key: 'l', header: 'Last seen', cell: (s) => ago(s.lastSeenAt), sort: (s) => s.lastSeenAt }, { key: 's', header: 'Status', cell: (s) => <StatusBadge status={s.status} />, mobile: 'status' }]} actions={can('Security', 'edit') ? (s) => (s.status === 'Active' && !s.current ? [{ label: 'Revoke', danger: true, onClick: async () => { const { ok } = await confirm({ title: `Sign out ${employee(s.employeeId)?.name}?`, body: `${s.device} loses access immediately.`, confirmLabel: 'Revoke session', danger: true }); if (ok) attempt(() => revokeSession(s), 'Session revoked.') } }] : []) : undefined} />
        : <DataTable key="l" rows={logins} searchText={(l) => employee(l.employeeId)?.name ?? ''} searchPlaceholder="Employee" dateOf={(l) => l.at} filters={[{ key: 'r', label: 'Result', options: ['Success', 'Wrong password', 'MFA failed'], match: (l, v) => l.result === v }]} exportAs={{ name: 'Sign-in attempts', module: 'Security' }} columns={[{ key: 'e', header: 'Employee', cell: (l) => employee(l.employeeId)?.name, mobile: 'title' }, { key: 'd', header: 'Device', cell: (l) => l.device }, { key: 'at', header: 'When', cell: (l) => dateTime(l.at), sort: (l) => l.at }, { key: 'r', header: 'Result', cell: (l) => <StatusBadge status={l.result} />, mobile: 'status' }]} />}
    </Page>
  )
}
export function MfaSettings() {
  const rows = useCollection('employees').filter((e) => e.status === 'Active'), can = useCan(), { attempt } = useFeedback(), on = rows.filter((e) => e.mfaEnabled).length, admin = (r: string[]) => r.includes('Owner / Director')
  return (
    <Page>
      <Card title="Coverage"><div className="max-w-md"><p className="tnum mb-2 text-lg font-semibold">{on} of {rows.length} employees</p><Progress label="MFA coverage" value={on} max={rows.length} tone={on === rows.length ? 'good' : 'brand'} /></div><p className="mt-3 text-[13px] text-ink-mute">MFA cannot be turned off for anyone using the Owner/Admin Panel.</p></Card>
      <DataTable rows={rows} tabs={[{ value: 'all', label: 'Everyone', match: () => true }, { value: 'off', label: 'Without MFA', match: (e) => !e.mfaEnabled }]} searchText={(e) => e.name} searchPlaceholder="Employee" columns={[{ key: 'n', header: 'Employee', cell: (e) => <span className="flex items-center gap-2.5"><Avatar name={e.name} /><TwoLine top={e.name} bottom={e.roles.join(', ')} /></span>, sort: (e) => e.name, mobile: 'title' }, { key: 'p', header: 'Policy', cell: (e) => (admin(e.roles) ? 'Mandatory' : 'Set by the Owner') }, { key: 's', header: 'Status', cell: (e) => <StatusBadge status={e.mfaEnabled ? 'Enabled' : 'Not configured'} />, mobile: 'status' }, { key: 't', header: 'Require MFA', cell: (e) => <Switch label={`Require MFA for ${e.name}`} checked={e.mfaEnabled} disabled={admin(e.roles) || !can('Security', 'edit')} onChange={(v) => attempt(() => setMfa(e.id, v), `MFA ${v ? 'required' : 'no longer required'} for ${e.name}.`)} /> }]} />
    </Page>
  )
}
export function AuditLogs() {
  const rows = useCollection('auditLogs'), city = useLookup('cities'), [open, setOpen] = useState<AuditLog | null>(null)
  return (
    <Page>
      <DataTable rows={rows} onRowClick={setOpen} searchText={(l) => `${l.actor} ${l.action} ${l.entity} ${l.reason}`} searchPlaceholder="Person, action or record" dateOf={(l) => l.at} filters={[{ key: 'a', label: 'Area', options: ['Financial', 'Pricing', 'Employee', 'Permission', 'Customer', 'Location', 'Configuration', 'Stock', 'Order', 'Export', 'Security'], match: (l, v) => l.area === v }, { key: 'p', label: 'Person', options: [...new Set(rows.map((l) => l.actor))], match: (l, v) => l.actor === v }]} exportAs={{ name: 'Audit log', module: 'Security' }} columns={[{ key: 'at', header: 'When', cell: (l) => <span className="whitespace-nowrap">{dateTime(l.at)}</span>, sort: (l) => l.at }, { key: 'x', header: 'Action', cell: (l) => <span className="font-medium">{l.action}</span>, mobile: 'title' }, { key: 'p', header: 'Person', cell: (l) => l.actor }, { key: 'a', header: 'Area', cell: (l) => l.area }, { key: 'e', header: 'Record', cell: (l) => l.entity }, { key: 'c', header: 'Change', cell: (l) => (l.before || l.after ? `${l.before || 'None'} → ${l.after || 'None'}` : '—') }]} />
      <p className="text-[13px] text-ink-mute">Entries cannot be edited or deleted. Actions you take in this demo are added to the list.</p>
      {open && <Drawer size="sm" title={open.action} subtitle={dateTime(open.at)} onClose={() => setOpen(null)}><DescriptionList columns={1} items={[['Person', open.actor], ['Record', open.entity], ['Area', open.area], ['City', city(open.cityId)?.name ?? 'Company-wide'], ['Before', open.before], ['After', open.after], ['Reason', open.reason]]} /></Drawer>}
    </Page>
  )
}
export function PermissionAudit() {
  const rows = useScoped('employees').filter((e) => e.status !== 'Deactivated'), policies = useCollection('rolePolicies'), logs = useCollection('auditLogs').filter((l) => l.area === 'Permission'), place = usePlaceName(), city = useLookup('cities'), can = useCan(), { attempt } = useFeedback()
  const held = (roles: string[], action?: string) => PERMISSION_MODULES.filter((m) => policies.some((p) => roles.includes(p.role) && (action ? p.permissions[m].includes(action as 'approve') : p.permissions[m].length)))
  return (
    <Page>
      <DataTable rows={rows} tabs={[{ value: 'all', label: 'All access', match: () => true }, { value: 'due', label: 'Review due', match: (e) => !e.accessReviewed }, { value: 'multi', label: 'More than one role', match: (e) => e.roles.length > 1 }, { value: 'appr', label: 'Can approve', match: (e) => held(e.roles, 'approve').length > 0 }]} searchText={(e) => `${e.name} ${e.roles.join(' ')}`} searchPlaceholder="Employee or role" exportAs={{ name: 'Permission audit', module: 'Security' }} columns={[{ key: 'n', header: 'Employee', cell: (e) => <TwoLine top={e.name} bottom={e.roles.join(', ')} />, sort: (e) => e.name, mobile: 'title' }, { key: 's', header: 'Scope', cell: (e) => (e.locationId ? place(e.locationId) : e.cityId ? `All of ${city(e.cityId)?.name}` : 'Company-wide') }, { key: 'm', header: 'Modules', align: 'right', cell: (e) => held(e.roles).length, sort: (e) => held(e.roles).length }, { key: 'a', header: 'Can approve', cell: (e) => { const l = held(e.roles, 'approve'); return l.length === PERMISSION_MODULES.length ? 'Everything' : l.slice(0, 3).join(', ') + (l.length > 3 ? ` and ${l.length - 3} more` : '') || 'Nothing' } }, { key: 'x', header: 'Can export', align: 'right', cell: (e) => held(e.roles, 'export').length }, { key: 'r', header: 'Review', cell: (e) => <StatusBadge status={e.accessReviewed ? 'Verified' : 'Review access'} label={e.accessReviewed ? 'Reviewed' : 'Due'} />, mobile: 'status' }]} actions={can('Roles & permissions', 'edit') ? (e) => (e.accessReviewed ? [] : [{ label: 'Mark reviewed', onClick: () => attempt(() => confirmAccessReview(e), 'Review recorded.') }]) : undefined} />
      <section><h2 className="mb-3 text-[15px] font-semibold">Permission changes</h2><DataTable rows={logs} emptyTitle="No changes yet" columns={[{ key: 'e', header: 'Permission', cell: (l) => l.entity, mobile: 'title' }, { key: 'c', header: 'Change', cell: (l) => (l.after ? `${l.before} → ${l.after}` : l.action) }, { key: 'p', header: 'Changed by', cell: (l) => l.actor }, { key: 'at', header: 'When', cell: (l) => dateTime(l.at) }]} /></section>
    </Page>
  )
}
export function Accounts() {
  const rows = useScoped('employees'), sessions = useCollection('sessions'), can = useCan(), change = useEmployeeStatusAction()
  return (
    <Page actions={can('Employees', 'create') && <Button variant="primary" to="/employees/new">Add employee</Button>}>
      <Notice>Suspending or deactivating an account ends every session immediately. The person’s records stay attributed to them.</Notice>
      <DataTable rows={rows} tabs={(['Active', 'Suspended', 'Deactivated'] as const).map((s) => ({ value: s, label: s, match: (e: Employee) => e.status === s }))} searchText={(e) => `${e.name} ${e.email} ${e.code}`} searchPlaceholder="Name, email or ID" columns={[{ key: 'n', header: 'Account', cell: (e) => <TwoLine top={e.name} bottom={e.email} />, sort: (e) => e.name, mobile: 'title' }, { key: 'c', header: 'ID', cell: (e) => <TagId muted>{e.code}</TagId> }, { key: 'r', header: 'Roles', cell: (e) => e.roles.join(', ') }, { key: 'x', header: 'Sessions', align: 'right', cell: (e) => sessions.filter((s) => s.employeeId === e.id && s.status === 'Active').length }, { key: 'l', header: 'Last active', cell: (e) => ago(e.lastActiveAt) }, { key: 's', header: 'Status', cell: (e) => <StatusBadge status={e.status} />, mobile: 'status' }]} actions={can('Security', 'edit') ? (e) => (e.roles.includes('Owner / Director') ? [] : e.status === 'Active' ? [{ label: 'Suspend', onClick: () => change(e, 'Suspended') }, { label: 'Deactivate', danger: true, onClick: () => change(e, 'Deactivated') }] : [{ label: 'Reinstate', onClick: () => change(e, 'Active') }]) : undefined} />
    </Page>
  )
}
export function Backups() {
  const rows = useCollection('backups'), last = (k: string) => rows.find((b) => b.kind === k && b.status === 'Success'), full = last('Full backup'), log = last('Transaction log'), test = last('Restore test')
  return (
    <Page>
      <Notice>Sample status records. Real backups run on the hosting platform, and a backup counts only after a restore test succeeds.</Notice>
      <Stats items={[{ label: 'Last full backup', value: ago(full?.startedAt ?? null) }, { label: 'Last transaction log', value: ago(log?.startedAt ?? null) }, { label: 'Last restore test', value: ago(test?.startedAt ?? null), hint: `Took ${duration(test?.durationMin ?? 0)}` }, { label: 'Failed runs', value: rows.filter((b) => b.status === 'Failed').length, tone: 'amber' }]} />
      <Card title="Approved recovery targets" description="Design and test targets, not a guarantee"><DescriptionList columns={3} items={[['Data loss (RPO)', `At most 15 minutes. Newest log is ${duration(minutesSince(log!.startedAt))} old`], ['Time to recover (RTO)', `At most 4 hours. Last test took ${duration(test!.durationMin)}`], ['Retention', '30 days, planning baseline']]} /></Card>
      <DataTable rows={rows} filters={[{ key: 'k', label: 'Type', options: ['Full backup', 'Transaction log', 'Restore test'], match: (b, v) => b.kind === v }, { key: 's', label: 'Result', options: ['Success', 'Failed'], match: (b, v) => b.status === v }]} columns={[{ key: 'k', header: 'Run', cell: (b) => <span className="font-medium">{b.kind}</span>, mobile: 'title' }, { key: 'at', header: 'Started', cell: (b) => dateTime(b.startedAt), sort: (b) => b.startedAt }, { key: 'd', header: 'Duration', align: 'right', cell: (b) => duration(b.durationMin), sort: (b) => b.durationMin }, { key: 'z', header: 'Size', align: 'right', cell: (b) => `${b.sizeMb} MB`, sort: (b) => b.sizeMb }, { key: 's', header: 'Result', cell: (b) => <StatusBadge status={b.status} />, mobile: 'status' }]} />
    </Page>
  )
}
function SettingRow({ s }: { s: SystemSetting }) {
  const can = useCan(), { attempt } = useFeedback(), [v, setV] = useState(s.value), off = s.locked || !can('Security', 'edit')
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-64"><p className="font-medium">{s.label}{s.locked && <span className="ml-2 text-xs font-normal text-ink-mute">Fixed</span>}</p><p className="text-[13px] text-ink-mute">{s.help}</p></div>
      {s.kind === 'toggle' ? <Switch label={s.label} checked={s.value === 'on'} disabled={off} onChange={(x) => attempt(() => saveSetting(s.id, x ? 'on' : 'off'), 'Setting saved.')} /> : s.kind === 'select' ? <Select aria-label={s.label} className="sm:!w-44" disabled={off} value={s.value} options={s.options ?? []} onChange={(e) => attempt(() => saveSetting(s.id, e.target.value), 'Setting saved.')} />
        : <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (!attempt(() => saveSetting(s.id, v), 'Setting saved.')) setV(s.value) }}><Input aria-label={s.label} type="number" className="!w-24" disabled={off} value={v} onChange={(e) => setV(e.target.value)} /><span className="text-ink-mute">{s.unit}</span>{v !== s.value && <Button type="submit" size="sm" variant="primary">Save</Button>}</form>}
    </li>
  )
}
export function SystemConfig() {
  const settings = useCollection('systemSettings')
  return <Page><div className="grid items-start gap-5 xl:grid-cols-2">{[...groupBy(settings, (s) => s.group)].map(([g, list]) => <Card key={g} title={g}><ul className="divide-y">{list.map((s) => <SettingRow key={s.id} s={s} />)}</ul></Card>)}</div></Page>
}
