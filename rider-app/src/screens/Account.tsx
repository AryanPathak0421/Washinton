import { Bell, Bike, Clock, KeyRound, LogOut, Phone, Share, Smartphone, SquarePlus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Empty, Loading, Page, Row, Rows, Sheet, useFeedback } from '@/components/ui'
import { call, signOut } from '@/lib/api'
import { dayTime, inr, tel } from '@/lib/format'
import { useInstall } from '@/lib/install'
import { useMe, usePlaces, useRider } from '@/lib/tasks'
import { PasswordForm } from './SignIn'

export function Account() {
  const { data: me } = useMe(), { rider, error, reload } = useRider(), { support } = usePlaces(), { way } = useInstall(), [leave, setLeave] = useState(false), { attempt, busy } = useFeedback(), navigate = useNavigate()
  if (!rider || !me) return <Page title="Account"><Loading error={error} retry={reload} /></Page>
  // A phone that nobody is signed in to must not stay on duty.
  const out = () => attempt(async () => { if (rider.onDuty) await call('POST', `/riders/${rider.id}/duty`, { onDuty: false }); navigate('/', { replace: true }); await signOut() })
  return (
    <Page title="Account">
      <div className="flex items-center gap-4 rounded-2xl bg-brand-900 p-5 text-white"><span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-amber-400 text-xl font-bold text-brand-950">{rider.name[0]?.toUpperCase()}</span><div className="min-w-0"><p className="truncate text-lg font-bold">{rider.name}</p><p className="tnum text-brand-200">{rider.mobile}</p><p className="truncate text-sm text-brand-200">{me.email}</p></div></div>
      <Card><p className="text-ink-mute">Cash with you</p><p className="tnum text-3xl font-bold">{inr(rider.cashInHand)}</p><p className="mt-1 text-sm text-ink-soft">{rider.cashInHand > 0 ? 'Give the full amount to the store. They record it, and this goes to ₹0.' : 'Nothing to hand in.'}</p></Card>
      <Rows><Row icon={Bike} title="Vehicle" note={rider.vehicle || 'Not recorded'} />{rider.onDuty && rider.workStartedAt && <Row icon={Clock} title="On duty since" note={dayTime(rider.workStartedAt)} />}</Rows>
      <Rows><Row icon={Bell} title="Notifications" to="/notifications" /><Row icon={KeyRound} title="Change password" to="/account/password" />{way && <Row icon={Smartphone} title="Put the app on your phone" to="/account/install" />}{support && <li><a href={tel(support)} className="flex items-center gap-3 px-4 py-3.5 active:bg-canvas"><span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600"><Phone className="size-5" aria-hidden /></span><span><span className="block font-semibold">Call the office</span><span className="tnum block text-sm text-ink-mute">{support}</span></span></a></li>}<Row icon={LogOut} title="Sign out" onClick={() => setLeave(true)} /></Rows>
      {leave && <Sheet title="Sign out?" onClose={() => setLeave(false)}><p className="mb-5 text-ink-soft">{rider.onDuty ? 'You also go off duty. ' : ''}You need your password to come back in.</p><div className="flex gap-3 *:flex-1"><Button look="plain" onClick={() => setLeave(false)}>Stay</Button><Button busy={busy} onClick={out}>Sign out</Button></div></Sheet>}
    </Page>
  )
}
export function Password() {
  const navigate = useNavigate()
  return <Page title="Change password" back="/account"><PasswordForm onDone={() => navigate('/account', { replace: true })} /></Page>
}
export function Install() {
  const { way, install } = useInstall()
  return (
    <Page title="Put the app on your phone" back="/account" foot={way === 'ask' ? <Button icon={Smartphone} onClick={install}>Add to home screen</Button> : undefined}>
      <p className="text-ink-soft">It opens from your home screen like any other app.</p>
      {way === 'iphone' && <Card title="On an iPhone"><ol className="space-y-4"><li className="flex items-center gap-3"><Share className="size-6 shrink-0 text-brand-600" aria-hidden />Tap Share in Safari</li><li className="flex items-center gap-3"><SquarePlus className="size-6 shrink-0 text-brand-600" aria-hidden />Choose “Add to Home Screen”</li></ol></Card>}
      {!way && <Empty icon={Smartphone} title="Already there, or not possible here">Look for W Rider on your home screen. Otherwise, open this page in Chrome or Safari on your phone.</Empty>}
    </Page>
  )
}
