import { useState } from 'react'
import { DataTable } from '@/components/data/DataTable'
import { Stats } from '@/components/data/Stats'
import { TwoLine } from '@/components/domain/domain'
import { Drawer, useFeedback } from '@/components/ui/overlay'
import { Avatar, Button, Card, DescriptionList, Notice, Progress, Tabs } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, usePlaceName, useScoped, useServer } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { useEmployeeStatusAction } from '@/modules/foundation/people'
import { confirmAccessReview } from '@/services/administration.service'
import { revokeSession } from '@/services/platform.service'
import { PERMISSION_MODULES, type AuditLog, type Employee } from '@/types'
import { ago, dateTime, deviceName, minutesSince } from '@/utils/format'

export function SecurityDashboard() {
  const employees = useCollection('employees').filter((e) => e.status === 'Active'), sessions = useCollection('sessions').filter((s) => s.status === 'Active'), logins = useCollection('loginEvents'), logs = useCollection('auditLogs'), employee = useLookup('employees'), failed = logins.filter((l) => l.result !== 'Success'), mfa = employees.filter((e) => e.mfaEnabled).length, reviews = employees.filter((e) => !e.accessReviewed)
  return (
    <Page>
      <Stats items={[{ label: 'Active sessions', value: sessions.length, to: '/security/sessions' }, { label: 'Failed sign-ins', value: failed.length, hint: 'In recent attempts', to: '/security/sessions', tone: 'amber' }, { label: 'MFA turned on', value: `${mfa} of ${employees.length}`, to: '/security/mfa' }, { label: 'Access reviews due', value: reviews.length, to: '/security/permission-audit', tone: reviews.length ? 'amber' : undefined }]} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title="Failed sign-ins"><ul className="divide-y">{failed.slice(0, 6).map((l) => <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><TwoLine top={employee(l.employeeId)?.name} bottom={`${deviceName(l.device)}, ${ago(l.at).toLowerCase()}`} /><StatusBadge status={l.result} /></li>)}</ul></Card>
        <Card title="Sensitive activity" actions={<Button size="sm" to="/security/audit">Audit logs</Button>}><ul className="divide-y">{logs.filter((l) => ['Permission', 'Security', 'Employee', 'Financial', 'Export'].includes(l.area)).slice(0, 6).map((l) => <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0"><TwoLine top={l.action} bottom={`${l.actor}, ${l.entity}`} /><span className="text-[13px] whitespace-nowrap text-ink-mute">{ago(l.at)}</span></li>)}</ul></Card>
      </div>
    </Page>
  )
}
export function Sessions() {
  const sessions = useCollection('sessions'), logins = useCollection('loginEvents'), employee = useLookup('employees'), can = useCan(), { confirm, attempt } = useFeedback(), [tab, setTab] = useState('sessions')
  return (
    <Page>
      <Tabs value={tab} onChange={setTab} items={[{ value: 'sessions', label: 'Active sessions', count: sessions.filter((s) => s.status === 'Active').length }, { value: 'logins', label: 'Sign-in attempts', count: logins.length }]} />
      {tab === 'sessions' ? <DataTable key="s" rows={sessions} searchText={(s) => `${employee(s.employeeId)?.name} ${s.device}`} searchPlaceholder="Employee or device" filters={[{ key: 's', label: 'Status', options: ['Active', 'Revoked'], match: (s, v) => s.status === v }]} columns={[{ key: 'e', header: 'Employee', cell: (s) => <TwoLine top={<>{employee(s.employeeId)?.name}{s.current && <span className="font-normal text-ink-mute"> (you)</span>}</>} bottom={employee(s.employeeId)?.roles.join(', ')} />, mobile: 'title' }, { key: 'd', header: 'Device', cell: (s) => deviceName(s.device) }, { key: 'in', header: 'Signed in', cell: (s) => dateTime(s.signedInAt), sort: (s) => s.signedInAt }, { key: 'l', header: 'Last seen', cell: (s) => ago(s.lastSeenAt), sort: (s) => s.lastSeenAt }, { key: 's', header: 'Status', cell: (s) => <StatusBadge status={s.status} />, mobile: 'status' }]} actions={can('Security', 'edit') ? (s) => (s.status === 'Active' && !s.current ? [{ label: 'Revoke', danger: true, onClick: async () => { const { ok } = await confirm({ title: `Sign out ${employee(s.employeeId)?.name}?`, body: `${deviceName(s.device)} loses access immediately.`, confirmLabel: 'Revoke session', danger: true }); if (ok) attempt(() => revokeSession(s), 'Session revoked.') } }] : []) : undefined} />
        : <DataTable key="l" rows={logins} searchText={(l) => employee(l.employeeId)?.name ?? ''} searchPlaceholder="Employee" dateOf={(l) => l.at} filters={[{ key: 'r', label: 'Result', options: ['Success', 'Wrong password', 'MFA failed'], match: (l, v) => l.result === v }]} exportAs={{ name: 'Sign-in attempts', module: 'Security' }} columns={[{ key: 'e', header: 'Employee', cell: (l) => employee(l.employeeId)?.name, mobile: 'title' }, { key: 'd', header: 'Device', cell: (l) => deviceName(l.device) }, { key: 'at', header: 'When', cell: (l) => dateTime(l.at), sort: (l) => l.at }, { key: 'r', header: 'Result', cell: (l) => <StatusBadge status={l.result} />, mobile: 'status' }]} />}
    </Page>
  )
}
export function MfaSettings() {
  const rows = useCollection('employees').filter((e) => e.status === 'Active'), on = rows.filter((e) => e.mfaEnabled).length, admin = (r: string[]) => r.includes('Owner / Director')
  return (
    <Page>
      <Card title="Coverage"><div className="max-w-md"><p className="tnum mb-2 text-lg font-semibold">{on} of {rows.length} employees</p><Progress label="MFA coverage" value={on} max={rows.length} tone={on === rows.length ? 'good' : 'brand'} /></div><p className="mt-3 text-[13px] text-ink-mute">MFA cannot be turned off for an Owner. Other roles sign in with their password. Reset a lost phone on the employee’s page.</p></Card>
      <DataTable rows={rows} tabs={[{ value: 'all', label: 'Everyone', match: () => true }, { value: 'off', label: 'Without MFA', match: (e) => !e.mfaEnabled }]} searchText={(e) => e.name} searchPlaceholder="Employee" columns={[{ key: 'n', header: 'Employee', cell: (e) => <span className="flex items-center gap-2.5"><Avatar name={e.name} /><TwoLine top={e.name} bottom={e.roles.join(', ')} /></span>, sort: (e) => e.name, mobile: 'title' }, { key: 'p', header: 'Policy', cell: (e) => (admin(e.roles) ? 'Mandatory' : 'Password only') }, { key: 's', header: 'Status', cell: (e) => <StatusBadge status={e.mfaEnabled ? 'Enabled' : 'Not configured'} />, mobile: 'status' }]} />
    </Page>
  )
}
export function AuditLogs() {
  const rows = useCollection('auditLogs'), city = useLookup('cities'), [open, setOpen] = useState<AuditLog | null>(null)
  return (
    <Page>
      <DataTable rows={rows} onRowClick={setOpen} searchText={(l) => `${l.actor} ${l.action} ${l.entity} ${l.reason}`} searchPlaceholder="Person, action or record" dateOf={(l) => l.at} filters={[{ key: 'a', label: 'Area', options: ['Financial', 'Pricing', 'Employee', 'Permission', 'Customer', 'Location', 'Configuration', 'Stock', 'Order', 'Export', 'Security'], match: (l, v) => l.area === v }, { key: 'p', label: 'Person', options: [...new Set(rows.map((l) => l.actor))], match: (l, v) => l.actor === v }]} exportAs={{ name: 'Audit log', module: 'Security' }} columns={[{ key: 'at', header: 'When', cell: (l) => <span className="whitespace-nowrap">{dateTime(l.at)}</span>, sort: (l) => l.at }, { key: 'x', header: 'Action', cell: (l) => <span className="font-medium">{l.action}</span>, mobile: 'title' }, { key: 'p', header: 'Person', cell: (l) => l.actor }, { key: 'a', header: 'Area', cell: (l) => l.area }, { key: 'e', header: 'Record', cell: (l) => l.entity }, { key: 'c', header: 'Change', cell: (l) => (l.before || l.after ? `${l.before || 'None'} → ${l.after || 'None'}` : '—') }]} />
      <p className="text-[13px] text-ink-mute">Entries cannot be edited or deleted. The latest entries are shown.</p>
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
interface Backup { id: string; startedAt: string; finishedAt: string | null; file: string; bytes: number | null; status: 'Running' | 'Done' | 'Failed'; restoredAt: string | null; error: string }
const megabytes = (n: number) => `${(n / 1_048_576).toFixed(1)} MB`
export function Backups() {
  const { data, error } = useServer<{ on: boolean; everyMinutes: number; lastTested: string | null; runs: Backup[] }>('/backups'), last = data?.runs.find((r) => r.status === 'Done'), late = !!data?.on && (!last || minutesSince(last.startedAt) > data.everyMinutes * 2 + 5), untested = !data?.lastTested || minutesSince(data.lastTested) > 2880
  return (
    <Page>
      {error && <Notice tone="danger">{error}</Notice>}
      {data && (!data.on ? <Notice tone="warning">Automatic backups are off on this server. Turn them on with BACKUP_DIR before the business starts using it for real work.</Notice>
        : late ? <Notice tone="danger">There is no recent backup. Check the newest entry below and the space on the server.</Notice>
        : <Notice tone={untested ? 'warning' : 'success'}>A backup is made every {data.everyMinutes} minutes. {untested ? 'It has not been tested in the last two days.' : 'The restore test passed.'}</Notice>)}
      {data && <Stats items={[{ label: 'Last backup', value: last ? ago(last.startedAt) : 'None' }, { label: 'Size', value: last?.bytes ? megabytes(last.bytes) : '—' }, { label: 'Last restore test', value: data.lastTested ? ago(data.lastTested) : 'None' }]} />}
      <Card title="Approved recovery targets"><DescriptionList columns={3} items={[['Data loss (RPO)', 'At most 15 minutes'], ['Time to recover (RTO)', 'At most 4 hours'], ['Retention', '30 days']]} /></Card>
      {data && data.runs.length > 0 && <DataTable rows={data.runs} columns={[{ key: 'at', header: 'Started', cell: (r) => dateTime(r.startedAt), sort: (r) => r.startedAt, mobile: 'title' }, { key: 'f', header: 'File', cell: (r) => r.file || '—' }, { key: 'b', header: 'Size', align: 'right', cell: (r) => (r.bytes ? megabytes(r.bytes) : '—') }, { key: 't', header: 'Restore test', cell: (r) => (r.restoredAt ? `Passed ${dateTime(r.restoredAt)}` : r.error || '—') }, { key: 's', header: 'Status', cell: (r) => <StatusBadge status={r.status} tone={r.status === 'Done' ? 'green' : r.status === 'Failed' ? 'red' : 'amber'} />, mobile: 'status' }]} />}
      <p className="text-[13px] text-ink-mute">Every backup is kept for a day, then one per day for 30 days. Garment photos and the server’s secret key are not in these files and must be copied separately.</p>
    </Page>
  )
}
/** These are fixed in the server, so they are shown and not edited here. */
export function SystemConfig() {
  return (
    <Page>
      <Notice>These rules are built into the server and are the same for everyone.</Notice>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title="Regional"><DescriptionList columns={1} items={[['Time zone', 'India (Asia/Kolkata)'], ['Currency', 'Indian rupee (₹)'], ['Country code', '+91']]} /></Card>
        <Card title="Sign-in"><DescriptionList columns={1} items={[['Wrong passwords', 'Five, then a wait of 15 minutes'], ['Owner', 'Authenticator app is mandatory'], ['Signed in for', 'Owner 12 hours, everyone else 7 days'], ['New or reset password', 'Must be changed at the first sign-in']]} /></Card>
        <Card title="Panel data"><DescriptionList columns={1} items={[['Refresh', 'Every minute, and after every save'], ['Finished records', 'The last 180 days. For older ones, use Reports, Downloads.']]} /></Card>
      </div>
    </Page>
  )
}
