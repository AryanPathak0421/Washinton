import { Banknote, Bell, Boxes, ClipboardCheck, HandCoins, KeyRound, LogOut, MessageCircleQuestion, Package, Phone, ReceiptText, Share, Smartphone, SquarePlus, Truck, Undo2, Users, Wallet, WashingMachine, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Confirm, Empty, Loading, Page, Row, Rows, useFeedback } from '@/components/ui'
import { signOut } from '@/lib/api'
import { isProduction, isStore, useCan, useMe, usePlaces } from '@/lib/data'
import { tel } from '@/lib/format'
import { useInstall } from '@/lib/install'
import { PasswordForm } from './SignIn'

export function More() {
  const { data: me, error, reload } = useMe(), { here, support } = usePlaces(), can = useCan(), { way } = useInstall(), [leave, setLeave] = useState(false), { attempt } = useFeedback(), navigate = useNavigate()
  if (!me) return <Page title="More"><Loading error={error} retry={reload} /></Page>
  const store = isStore(me), hub = here?.type !== 'Spoke'
  const work = ([
    [store && isProduction(me), Users, 'Customers', '/customers'], [can('Enquiries'), MessageCircleQuestion, 'Enquiries', '/enquiries'], [can('Transfers'), Truck, 'Bags and transfers', '/transfers'], [store && can('Delivery', 'edit'), HandCoins, 'Hand over to customers', '/handover'], [can('Billing'), ReceiptText, 'Bills and payments', '/bills'], [can('Billing', 'edit'), Banknote, 'Cash drawer and closing', '/cash'], [can('Expenses'), Wallet, 'Expenses', '/expenses'], [can('Refunds'), Undo2, 'Refunds', '/refunds'],
    [hub && can('Garments', 'edit'), ClipboardCheck, 'Inspection', '/inspect'], [hub && can('Production'), WashingMachine, 'Wash batches', '/batches'], [hub && can('Production'), Package, 'Packing', '/packing'], [can('Inventory'), Boxes, 'Stock and supplies', '/stock'],
  ] as [boolean, LucideIcon, string, string][]).filter(([on]) => on)
  return (
    <Page title="More">
      <div className="flex items-center gap-4 rounded-2xl bg-brand-900 p-5 text-white"><span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-emerald-400 text-xl font-bold text-brand-950">{me.name[0]?.toUpperCase()}</span><div className="min-w-0"><p className="truncate text-lg font-bold">{me.name}</p><p className="text-brand-200">{me.roles.join(', ')}</p><p className="truncate text-sm text-brand-200">{here?.name ?? 'No fixed location'}</p></div></div>
      <Rows>{work.map(([, icon, title, to]) => <Row key={to} icon={icon} title={title} to={to} />)}</Rows>
      <Rows><Row icon={Bell} title="Notifications" to="/notifications" /><Row icon={KeyRound} title="Change password" to="/account/password" />{way && <Row icon={Smartphone} title="Put the app on your phone" to="/account/install" />}{support && <li><a href={tel(support)} className="flex items-center gap-3 px-4 py-3.5 active:bg-canvas"><span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-600"><Phone className="size-5" aria-hidden /></span><span><span className="block font-semibold">Call the office</span><span className="tnum block text-sm text-ink-mute">{support}</span></span></a></li>}<Row icon={LogOut} title="Sign out" onClick={() => setLeave(true)} /></Rows>
      {leave && <Confirm title="Sign out?" yes="Sign out" onClose={() => setLeave(false)} run={() => attempt(async () => { navigate('/', { replace: true }); await signOut() })}>You need your password to come back in.</Confirm>}
    </Page>
  )
}
export function Password() {
  const navigate = useNavigate()
  return <Page title="Change password" back="/more"><PasswordForm onDone={() => navigate('/more', { replace: true })} /></Page>
}
export function Install() {
  const { way, install } = useInstall()
  return (
    <Page title="Put the app on your phone" back="/more" foot={way === 'ask' ? <Button icon={Smartphone} onClick={install}>Add to home screen</Button> : undefined}>
      <p className="text-ink-soft">It opens from your home screen like any other app.</p>
      {way === 'iphone' && <Card title="On an iPhone"><ol className="space-y-4"><li className="flex items-center gap-3"><Share className="size-6 shrink-0 text-brand-600" aria-hidden />Tap Share in Safari</li><li className="flex items-center gap-3"><SquarePlus className="size-6 shrink-0 text-brand-600" aria-hidden />Choose “Add to Home Screen”</li></ol></Card>}
      {!way && <Empty icon={Smartphone} title="Already there, or not possible here">Look for W Staff on your home screen. Otherwise, open this page in Chrome or Safari on your phone.</Empty>}
    </Page>
  )
}
