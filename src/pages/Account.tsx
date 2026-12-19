import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Avatar, Button, Card, DescriptionList, Notice, Switch, Tabs } from '@/components/ui/primitives'
import { StatusBadge } from '@/components/ui/status'
import { useFeedback } from '@/components/ui/overlay'
import { useCollection, useCurrentEmployee, usePlaceName } from '@/hooks/useData'
import { revokeSession } from '@/services/platform.service'
import { ago, date, dateTime } from '@/utils/format'

export function Account() {
  const me = useCurrentEmployee()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'profile'
  const place = usePlaceName()
  const { attempt } = useFeedback()
  const cities = useCollection('cities')
  const sessions = useCollection('sessions').filter((s) => s.employeeId === me.id)
  const [prefs, setPrefs] = useState({ 'Approvals waiting for me': true, 'Overdue work in my scope': true, 'Low stock alerts': true })
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4"><Avatar name={me.name} size="lg" /><div><h1 className="text-[22px] font-semibold tracking-tight">{me.name}</h1><p className="text-ink-mute">{me.roles.join(', ')}</p></div></div>
      <Tabs value={tab} onChange={(t) => setParams({ tab: t })} items={[{ value: 'profile', label: 'Profile' }, { value: 'settings', label: 'Account settings' }, { value: 'sessions', label: 'Sessions', count: sessions.length }]} />
      {tab === 'profile' && <Card title="Profile" description="Changes to your role or location are made by the Owner or an authorised Admin."><DescriptionList columns={3} items={[['Employee ID', me.code], ['Email', me.email], ['Mobile', me.mobile], ['City', cities.find((c) => c.id === me.cityId)?.name ?? 'Company-wide'], ['Location', me.locationId ? place(me.locationId) : 'All in scope'], ['Joined', date(me.joinedOn)], ['Account', <StatusBadge key="s" status={me.status} />], ['MFA', <StatusBadge key="m" status={me.mfaEnabled ? 'Enabled' : 'Not configured'} />]]} /></Card>}
      {tab === 'settings' && <Card title="Alerts I receive" description="In-app and push alerts. Saved for this demo session only."><ul className="divide-y">{Object.entries(prefs).map(([k, v]) => <li key={k} className="flex items-center justify-between gap-4 py-3"><span>{k}</span><Switch label={k} checked={v} onChange={(n) => setPrefs({ ...prefs, [k]: n })} /></li>)}</ul></Card>}
      {tab === 'sessions' && <Card title="Where you are signed in">{sessions.length ? <ul className="divide-y">{sessions.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-medium">{s.device}{s.current && ' (this device)'}</p><p className="text-[13px] text-ink-mute">{s.app} · {s.place} · signed in {dateTime(s.signedInAt)} · active {ago(s.lastSeenAt).toLowerCase()}</p></div>{s.status === 'Revoked' ? <StatusBadge status="Revoked" /> : <Button variant="danger" size="sm" disabled={s.current} onClick={() => attempt(() => revokeSession(s), 'Session revoked.')}>Revoke</Button>}</li>)}</ul> : <Notice>No recorded sessions for this demo account.</Notice>}</Card>}
    </div>
  )
}
