import { Check, Minus, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DataTable } from '@/components/data/DataTable'
import { EntityForm, type FieldDef } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { TwoLine } from '@/components/domain/domain'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { Avatar, Button, Card, DescriptionList, EmptyState, Notice, Tabs } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useCurrentEmployee, useLookup, usePlaceName, useRecord, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { NotFound } from '@/pages/NotFound'
import { confirmAccessReview, resetAccess, saveEmployee, setEmployeeStatus, setPermission, type EmployeeInput } from '@/services/administration.service'
import { PERMISSION_ACTIONS, PERMISSION_MODULES, type Employee, type EmployeeStatus, type RoleName } from '@/types'
import { ago, date, dateTime, deviceName } from '@/utils/format'

const ROLES: RoleName[] = ['Owner / Director', 'City Manager', 'Store Employee', 'Production Employee', 'Customer Care Agent', 'Rider']

export function useEmployeeStatusAction() {
  const { confirm, attempt } = useFeedback()
  return async (e: Employee, status: EmployeeStatus) => {
    const verb = { Active: 'Reinstate', Suspended: 'Suspend', Deactivated: 'Deactivate' }[status]
    const { ok, reason } = await confirm({ title: `${verb} ${e.name}?`, body: status === 'Active' ? 'They can sign in again with their current roles.' : 'Every active session ends immediately. Their records and history are kept.', confirmLabel: `${verb} account`, danger: status !== 'Active', reason: 'required' })
    if (ok) attempt(() => setEmployeeStatus(e, status, reason), `${e.name} is now ${status.toLowerCase()}.`)
  }
}

export function Employees() {
  const employees = useScoped('employees'), cities = useCollection('cities'), place = usePlaceName(), city = useLookup('cities')
  const navigate = useNavigate(), can = useCan()
  return (
    <Page actions={can('Employees', 'create') && <Button variant="primary" icon={Plus} to="/employees/new">Add employee</Button>}>
      <Stats items={[{ label: 'Employees', value: employees.length }, { label: 'Active', value: employees.filter((e) => e.status === 'Active').length }, { label: 'Riders on duty', value: employees.filter((e) => e.rider?.onDuty).length }, { label: 'Access reviews due', value: employees.filter((e) => !e.accessReviewed).length, hint: 'After a transfer', tone: employees.some((e) => !e.accessReviewed) ? 'amber' : undefined }]} />
      <DataTable rows={employees} tabs={[{ value: 'active', label: 'Active', match: (e) => e.status === 'Active' }, { value: 'inactive', label: 'Suspended or deactivated', match: (e) => e.status !== 'Active' }, { value: 'all', label: 'All', match: () => true }]}
        searchText={(e) => `${e.name} ${e.code} ${e.email} ${e.mobile}`} searchPlaceholder="Name, ID, email or mobile" filters={[{ key: 'role', label: 'Role', options: ROLES, match: (e, v) => e.roles.includes(v as RoleName) }, { key: 'city', label: 'City', options: cities.map((c) => ({ value: c.id, label: c.name })), match: (e, v) => e.cityId === v }]} exportAs={{ name: 'Employees', module: 'Employees' }} onRowClick={(e) => navigate(`/employees/${e.id}`)}
        columns={[
          { key: 'name', header: 'Employee', cell: (e) => <span className="flex items-center gap-2.5"><Avatar name={e.name} /><TwoLine top={e.name} bottom={e.email} /></span>, sort: (e) => e.name, mobile: 'title' },
          { key: 'code', header: 'ID', cell: (e) => <TagId muted>{e.code}</TagId>, sort: (e) => e.code }, { key: 'role', header: 'Roles', cell: (e) => e.roles.join(', '), sort: (e) => e.roles[0] },
          { key: 'scope', header: 'Assigned to', cell: (e) => (e.locationId ? place(e.locationId) : e.cityId ? `All of ${city(e.cityId)?.name}` : 'Company-wide') },
          { key: 'status', header: 'Status', cell: (e) => <StatusBadge status={e.accessReviewed ? e.status : 'Review access'} />, mobile: 'status' }, { key: 'last', header: 'Last active', cell: (e) => ago(e.lastActiveAt), sort: (e) => e.lastActiveAt ?? '' },
        ]}
        actions={can('Employees', 'edit') ? (e) => [{ label: 'Edit', onClick: () => navigate(`/employees/${e.id}/edit`) }] : undefined} />
    </Page>
  )
}

export function EmployeeDetails() {
  const { id } = useParams()
  const e = useRecord('employees', id), city = useRecord('cities', e?.cityId), place = usePlaceName()
  const policies = useCollection('rolePolicies').filter((p) => e?.roles.includes(p.role))
  const logs = useCollection('auditLogs').filter((l) => l.actor === e?.name || l.entity === e?.code), sessions = useCollection('sessions').filter((s) => s.employeeId === id)
  const can = useCan(), changeStatus = useEmployeeStatusAction(), { attempt, confirm } = useFeedback(), me = useCurrentEmployee()
  const [tab, setTab] = useState('profile'), [password, setPassword] = useState('')
  if (!e) return <NotFound />
  const reset = async (mfa: boolean) => {
    const { ok } = await confirm({ title: mfa ? `Reset MFA for ${e.name}?` : `Reset the password of ${e.name}?`, body: `They are signed out everywhere and sign in again with a temporary password.${mfa ? ' They then set up their authenticator app again.' : ''}`, confirmLabel: 'Reset', danger: true })
    if (ok) await attempt(async () => setPassword(await resetAccess(e, mfa)))
  }
  return (
    <Page title={e.name} description={<span className="flex flex-wrap items-center gap-2"><TagId muted>{e.code}</TagId><StatusBadge status={e.status} />{e.roles.join(', ')}</span>}
      actions={can('Employees', 'edit') && <>{e.status === 'Active' ? <><Button variant="danger" onClick={() => changeStatus(e, 'Suspended')}>Suspend</Button><Button variant="danger" onClick={() => changeStatus(e, 'Deactivated')}>Deactivate</Button></> : <Button onClick={() => changeStatus(e, 'Active')}>Reinstate</Button>}<Button variant="primary" icon={Pencil} to={`/employees/${e.id}/edit`}>Edit</Button></>}>
      {!e.accessReviewed && <Notice tone="warning" action={can('Roles & permissions', 'edit') && <Button size="sm" onClick={() => attempt(() => confirmAccessReview(e), 'Access review recorded.')}>Mark as reviewed</Button>}>This employee was transferred. A transfer does not grant new access, so check their permissions before they continue.</Notice>}
      <Tabs value={tab} onChange={setTab} items={[{ value: 'profile', label: 'Profile' }, { value: 'access', label: 'Access' }, { value: 'activity', label: 'Activity', count: logs.length }]} />
      {tab === 'profile' && <Card><DescriptionList columns={3} items={[['Mobile', e.mobile], ['Email', e.email], ['Joined', date(e.joinedOn)], ['City', city?.name ?? 'Company-wide'], ['Location', e.locationId ? place(e.locationId) : 'All in scope'], ['Last active', ago(e.lastActiveAt)], ['MFA', <StatusBadge key="m" status={e.mfaEnabled ? 'Enabled' : 'Not configured'} />], ...(e.rider ? [['Vehicle', e.rider.vehicle], ['Work started', e.rider.onDuty ? dateTime(e.rider.workStartedAt) : 'Off duty']] as [string, string][] : [])]} /></Card>}
      {tab === 'access' && <div className="grid gap-5 lg:grid-cols-2">{policies.map((p) => <Card key={p.id} title={p.role} description={`Scope: ${p.scope.toLowerCase()}`}><ul className="space-y-1.5">{PERMISSION_MODULES.filter((m) => p.permissions[m].length).map((m) => <li key={m} className="flex justify-between gap-4"><span>{m}</span><span className="text-right text-ink-mute">{p.permissions[m].length === 6 ? 'Full access' : p.permissions[m].join(', ')}</span></li>)}</ul></Card>)}{can('Employees', 'edit') && e.id !== me.id && <Card title="Sign-in" description="For a forgotten password or a lost phone"><div className="flex flex-wrap gap-2"><Button onClick={() => reset(false)}>Reset password</Button>{e.mfaEnabled && <Button onClick={() => reset(true)}>Reset password and MFA</Button>}</div></Card>}{can('Security') && <Card title="Sessions">{sessions.length ? <ul className="divide-y">{sessions.map((s) => <li key={s.id} className="flex justify-between gap-3 py-2"><TwoLine top={deviceName(s.device)} bottom={`Active ${ago(s.lastSeenAt).toLowerCase()}`} /><StatusBadge status={s.status} /></li>)}</ul> : <EmptyState title="No sessions" />}</Card>}</div>}
      {password && <PasswordOnce name={e.name} password={password} onClose={() => setPassword('')} />}
      {tab === 'activity' && <DataTable rows={logs} emptyTitle="No recorded activity" columns={[{ key: 'at', header: 'When', cell: (l) => dateTime(l.at) }, { key: 'action', header: 'Action', cell: (l) => l.action, mobile: 'title' }, { key: 'entity', header: 'Record', cell: (l) => l.entity }, { key: 'reason', header: 'Reason', cell: (l) => l.reason || '—' }]} />}
    </Page>
  )
}

/** A temporary password is shown one time only. The server keeps nothing that could show it again. */
function PasswordOnce({ name, password, onClose }: { name: string; password: string; onClose: () => void }) {
  return (
    <Modal size="sm" title={`Temporary password for ${name}`} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>I have noted it</Button>}>
      <p className="rounded-lg border bg-canvas px-4 py-3 text-center font-mono text-lg break-all select-all">{password}</p>
      <p className="mt-3 text-ink-soft">Give it to {name} privately. It is shown only now. They must choose their own password when they sign in.</p>
    </Modal>
  )
}

export function EmployeeForm() {
  const { id } = useParams()
  const e = useRecord('employees', id), cities = useCollection('cities'), locations = useCollection('locations')
  const navigate = useNavigate(), { toast } = useFeedback(), [created, setCreated] = useState<{ id: string; name: string; password: string } | null>(null)
  if (id && !e) return <NotFound />
  const wide = (r: string[]) => r.some((x) => x === 'Owner / Director' || x === 'Customer Care Agent')
  const fields: FieldDef[] = [
    { name: 'name', label: 'Full name', required: true }, { name: 'mobile', label: 'Mobile', type: 'tel', required: true }, { name: 'email', label: 'Work email', type: 'email', required: true, help: 'This is their personal login.' }, { name: 'joinedOn', label: 'Joining date', type: 'date', required: true },
    { name: 'roles', label: 'Roles', type: 'multi', options: ROLES, required: true, help: 'Choose more than one only when authorised. Location limits still apply.' },
    { name: 'cityId', label: 'City', type: 'select', placeholder: 'Company-wide', options: cities.map((c) => ({ value: c.id, label: c.name })), help: (v) => (wide(v.roles) ? 'Optional for this role.' : 'Required for this role.') },
    { name: 'locationId', label: 'Hub or Spoke', type: 'select', placeholder: 'All locations in the city', show: (v) => !!v.cityId, options: (v) => locations.filter((l) => l.cityId === v.cityId && (!v.roles.includes('Production Employee') || l.type === 'Hub')).map((l) => ({ value: l.id, label: l.name })), help: (v) => (v.roles.includes('Production Employee') ? 'Production work happens only at a Hub.' : undefined) },
    { name: 'vehicle', label: 'Vehicle', type: 'select', options: ['Two-wheeler', 'Van'], show: (v) => v.roles.includes('Rider'), required: true },
  ]
  return (
    <Page title={e ? `Edit ${e.name}` : 'Add employee'}>
      <Card className="max-w-3xl">
        <EntityForm fields={fields} defaults={e ? { ...e, cityId: e.cityId ?? '', locationId: e.locationId ?? '', vehicle: e.rider?.vehicle ?? '' } : { joinedOn: new Date().toISOString().slice(0, 10) }}
          onSubmit={async (v) => { const r = await saveEmployee({ name: v.name, mobile: v.mobile, email: v.email, roles: v.roles, joinedOn: v.joinedOn, cityId: v.cityId || null, locationId: v.cityId ? v.locationId || null : null, vehicle: v.vehicle } as EmployeeInput, id); toast(e ? (e.cityId !== (v.cityId || null) || e.locationId !== (v.cityId ? v.locationId || null : null) ? 'Employee transferred. Review their access next.' : 'Employee updated.') : 'Employee added.'); if (r.temporaryPassword) setCreated({ id: r.employee.id, name: v.name, password: r.temporaryPassword }); else navigate(`/employees/${r.employee.id}`) }}>
          {e && <Notice>Changing the city or location flags this account for an access review.</Notice>}
          <div className="flex justify-end gap-2 border-t pt-4"><Button to={e ? `/employees/${e.id}` : '/employees'}>Cancel</Button><Button type="submit" variant="primary">{e ? 'Save employee' : 'Add employee'}</Button></div>
        </EntityForm>
      </Card>
      {created && <PasswordOnce name={created.name} password={created.password} onClose={() => navigate(`/employees/${created.id}`)} />}
    </Page>
  )
}

export function Roles() {
  const policies = useCollection('rolePolicies'), employees = useScoped('employees'), navigate = useNavigate()
  return (
    <Page actions={<Button to="/permissions">Open permission matrix</Button>}>
      <Notice>Roles are predefined. Custom roles are not part of this release. Inspection, QC, packing and inventory are tasks inside the Store and Production roles.</Notice>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {policies.map((p) => {
          const holders = employees.filter((e) => e.roles.includes(p.role))
          return (
            <Card key={p.id} title={p.role} description={p.responsibility}>
              <DescriptionList items={[['Scope', p.scope], ['Modules', `${PERMISSION_MODULES.filter((m) => p.permissions[m].length).length} of ${PERMISSION_MODULES.length}`]]} />
              <div className="mt-4 border-t pt-3"><p className="mb-2 text-xs text-ink-mute">{holders.length} assigned</p><div className="flex flex-wrap gap-1.5">{holders.map((e) => <button key={e.id} type="button" onClick={() => navigate(`/employees/${e.id}`)} className="rounded-full border px-2.5 py-1 text-[13px] hover:border-brand-300 hover:bg-brand-50">{e.name}</button>)}{!holders.length && <span className="text-[13px] text-ink-mute">No one in this view</span>}</div></div>
            </Card>
          )
        })}
      </div>
    </Page>
  )
}

export function Permissions() {
  const policies = useCollection('rolePolicies'), can = useCan(), { attempt } = useFeedback()
  const [role, setRole] = useState<RoleName>('City Manager')
  const policy = policies.find((p) => p.role === role)!
  const editable = can('Roles & permissions', 'edit') && role !== 'Owner / Director'
  return (
    <Page>
      <Notice tone="warning">This matrix is a working draft. The final role permissions and approval limits are still to be confirmed by the business.</Notice>
      <Card flush>
        <Tabs className="px-2 pt-1" value={role} onChange={(v) => setRole(v as RoleName)} items={ROLES.map((r) => ({ value: r, label: r }))} />
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"><p className="text-ink-soft">{policy.responsibility}</p><StatusBadge status={policy.scope} tone="blue" label={`Scope: ${policy.scope.toLowerCase()}`} /></div>
        <div className="scroll-slim overflow-x-auto">
          <table className="w-full min-w-160 text-left">
            <thead><tr className="border-y bg-canvas/70 text-xs text-ink-mute"><th className="sticky left-0 z-10 bg-canvas px-4 py-2 font-medium sm:px-5">Module</th>{PERMISSION_ACTIONS.map((a) => <th key={a} className="px-3 py-2 text-center font-medium capitalize">{a}</th>)}</tr></thead>
            <tbody>{PERMISSION_MODULES.map((m) => (
              <tr key={m} className="border-b last:border-0">
                <th scope="row" className="px-4 py-1 font-medium max-md:sticky max-md:left-0 max-md:z-10 max-md:bg-white sm:px-5">{m}</th>
                {PERMISSION_ACTIONS.map((a) => {
                  const on = policy.permissions[m].includes(a)
                  return <td key={a} className="px-3 py-1 text-center"><button type="button" role="checkbox" aria-checked={on} aria-label={`${role}: ${a} ${m}`} disabled={!editable} onClick={() => attempt(() => setPermission(policy.id, m, a, !on))} className={`inline-flex size-8 items-center justify-center rounded-lg transition-colors disabled:cursor-default ${on ? 'bg-brand-100 text-brand-800' : 'text-line-strong enabled:hover:bg-canvas'}`}>{on ? <Check className="size-4" strokeWidth={2.5} /> : <Minus className="size-4" />}</button></td>
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
      <p className="text-[13px] text-ink-mute">{role === 'Owner / Director' ? 'The Owner keeps full company-wide authority.' : 'Changes apply at once to everyone with this role, and are written to the audit log.'}</p>
    </Page>
  )
}
