import { Bell, CircleHelp, CreditCard, LogOut, Mail, MapPin, MessageSquareText, Phone, Share, Smartphone, SquarePlus, UserRound, Wallet } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Empty, Fact, Input, Loading, Notice, Page, Row, Rows, Sheet, Tick, useFeedback } from '@/components/ui'
import { save, signOut, useApi } from '@/lib/api'
import { dayTime, inr, plural, tel } from '@/lib/format'
import { useInstall } from '@/lib/install'
import type { About, List, Me, PrepaidTxn } from '@/lib/types'

export function Account() {
  const { data: me, error, reload } = useApi<Me>('/customer/me'), { way } = useInstall(), [leave, setLeave] = useState(false), { attempt, busy } = useFeedback(), navigate = useNavigate()
  if (!me) return <Page title="Account"><Loading error={error} retry={reload} /></Page>
  return (
    <Page title="Account">
      <div className="flex items-center gap-4 rounded-2xl bg-brand-900 p-5 text-white"><span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-white/10 text-xl font-bold">{me.name[0]?.toUpperCase()}</span><div className="min-w-0"><p className="truncate text-lg font-bold">{me.name}</p><p className="tnum text-brand-200">{me.mobile}</p><p className="tnum text-sm text-brand-200">Customer {me.code}</p></div></div>
      <Rows>
        <Row icon={UserRound} title="My details" note={me.email || 'Name, email, WhatsApp updates'} to="/account/profile" />
        <Row icon={MapPin} title="My addresses" note={me.addresses.length ? me.addresses.map((a) => a.label).join(', ') : 'None yet'} to="/account/addresses" />
        {me.type === 'Retail' && <Row icon={Wallet} title="Prepaid balance" note={inr(me.prepaidBalance)} to="/account/prepaid" />}
        {me.credit && <Row icon={CreditCard} title="Credit" note={me.credit.overdue > 0 ? `${inr(me.credit.overdue)} overdue` : !me.credit.creditLimit ? 'No limit set yet' : `${inr(Math.max(0, me.credit.creditLimit - me.credit.used))} available`} to="/account/credit" />}
        <Row icon={Bell} title="Notifications" to="/notifications" />
      </Rows>
      <Rows>{way && <Row icon={Smartphone} title="Put the app on your phone" note="Opens like any other app" to="/account/install" />}<Row icon={CircleHelp} title="Help and complaints" to="/help" /><Row icon={LogOut} title="Sign out" onClick={() => setLeave(true)} /></Rows>
      {leave && <Sheet title="Sign out?" onClose={() => setLeave(false)}><p className="mb-5 text-ink-soft">You need a new code on WhatsApp to come back in.</p><div className="flex gap-3 *:flex-1"><Button look="plain" onClick={() => setLeave(false)}>Stay</Button><Button busy={busy} onClick={() => attempt(async () => { navigate('/', { replace: true }); await signOut() })}>Sign out</Button></div></Sheet>}
    </Page>
  )
}
export function Profile() {
  const { data: me, error, reload } = useApi<Me>('/customer/me')
  return <Page title="My details" back="/account">{me ? <ProfileForm me={me} /> : <Loading error={error} retry={reload} />}</Page>
}
function ProfileForm({ me }: { me: Me }) {
  const [v, setV] = useState({ name: me.name, email: me.email, altMobile: me.altMobile, whatsappConsent: me.whatsappConsent }), { attempt, busy } = useFeedback(), navigate = useNavigate(), set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }))
  const submit = async (e: FormEvent) => { e.preventDefault(); if (await attempt(() => save('PUT', '/customer/me', { ...v, name: v.name.trim(), email: v.email.trim(), altMobile: v.altMobile.trim() }), 'Saved.')) navigate('/account', { replace: true }) }
  return (
    <form onSubmit={submit} className="space-y-5">
      <Input label="Full name" autoComplete="name" maxLength={120} value={v.name} onValue={(name) => set({ name })} />
      <Input label="Mobile number" value={me.mobile} onValue={() => {}} disabled help="You sign in with it. To change it, contact us." />
      <Input label="Another number (optional)" type="tel" inputMode="tel" maxLength={20} value={v.altMobile} onValue={(altMobile) => set({ altMobile })} help="We call it if we cannot reach you." />
      <Input label="Email (optional)" type="email" autoComplete="email" maxLength={200} value={v.email} onValue={(email) => set({ email })} />
      <Tick checked={v.whatsappConsent} onValue={(whatsappConsent) => set({ whatsappConsent })} label="Send me updates on WhatsApp" note="Pickup times, quotations and delivery OTPs" />
      <Button type="submit" className="w-full" busy={busy} disabled={!v.name.trim()}>Save</Button>
    </form>
  )
}
const TXN = { 'Top-up': 'Added', Redeemed: 'Used for a bill', Refund: 'Refund' }
export function Prepaid() {
  const { data: me } = useApi<Me>('/customer/me'), { data, error, reload } = useApi<List<PrepaidTxn>>('/customer/prepaid?limit=100')
  return (
    <Page title="Prepaid balance" back="/account">
      <div className="rounded-2xl bg-brand-900 p-5 text-white"><p className="text-brand-200">Balance</p><p className="tnum text-3xl font-bold">{me ? inr(me.prepaidBalance) : '—'}</p><p className="mt-2 text-sm text-brand-100">Add money at the store. Ask our team to use it for a bill.</p></div>
      {!data ? <Loading error={error} retry={reload} /> : !data.rows.length ? <Empty icon={Wallet} title="No movements yet" /> : <Rows>{data.rows.map((t) => <Row key={t.id} title={TXN[t.type]} note={dayTime(t.at)} end={<span className="text-right"><span className={`tnum block font-bold ${t.type === 'Redeemed' ? '' : 'text-emerald-700'}`}>{t.type === 'Redeemed' ? '−' : '+'}{inr(Math.abs(t.amount))}</span><span className="tnum text-sm text-ink-mute">{inr(t.balanceAfter)}</span></span>} />)}</Rows>}
    </Page>
  )
}
export function Credit() {
  const { data: me, error, reload } = useApi<Me>('/customer/me'), c = me?.credit
  if (!me) return <Page title="Credit" back="/account"><Loading error={error} retry={reload} /></Page>
  if (!c) return <Page title="Credit" back="/account"><Empty icon={CreditCard} title="No credit account">Credit is for business customers.</Empty></Page>
  if (!c.creditLimit && !c.used) return <Page title="Credit" back="/account"><Empty icon={CreditCard} title="No credit limit yet">Our team sets it with you. Call us to ask for one.</Empty></Page>
  const left = c.creditLimit - c.used, part = c.creditLimit > 0 ? Math.min(100, (c.used / c.creditLimit) * 100) : c.used > 0 ? 100 : 0
  return (
    <Page title="Credit" back="/account">
      <div className="rounded-2xl bg-brand-900 p-5 text-white"><p className="text-brand-200">{left < 0 ? 'Over the limit by' : 'Available'}</p><p className="tnum text-3xl font-bold">{inr(Math.abs(left))}</p><div className="mt-4 h-2 overflow-hidden rounded-full bg-white/20" aria-hidden><div className={left < 0 ? 'h-full bg-amber-400' : 'h-full bg-brand-300'} style={{ width: `${part}%` }} /></div><p className="tnum mt-2 text-sm text-brand-100">{inr(c.used)} due of {inr(c.creditLimit)}</p></div>
      {c.overdue > 0 && <Notice tone="amber" action={<Button to="/bills" className="min-h-10 px-4 text-sm">See the bills</Button>}>{inr(c.overdue)} is past its due date.</Notice>}
      <Card><dl className="space-y-3"><Fact label="Credit limit">{inr(c.creditLimit)}</Fact><Fact label="Not billed yet">{inr(c.unbilled)}</Fact><Fact label="Billed">{c.billingCycle}</Fact><Fact label="Pay within">{plural(c.paymentTermsDays, 'day')}</Fact></dl></Card>
    </Page>
  )
}
export function Install() {
  const { way, install } = useInstall()
  return (
    <Page title="Put the app on your phone" back="/account" foot={way === 'ask' ? <Button icon={Smartphone} onClick={install}>Add to home screen</Button> : undefined}>
      <p className="text-ink-soft">It opens from your home screen like any other app, and takes almost no space.</p>
      {way === 'iphone' && <Card title="On an iPhone"><ol className="space-y-4"><li className="flex items-center gap-3"><Share className="size-6 shrink-0 text-brand-600" aria-hidden />Tap Share in Safari</li><li className="flex items-center gap-3"><SquarePlus className="size-6 shrink-0 text-brand-600" aria-hidden />Choose “Add to Home Screen”</li></ol></Card>}
      {!way && <Empty icon={Smartphone} title="Already there, or not possible here">Look for Washinton on your home screen. Otherwise, open this page in Chrome or Safari on your phone.</Empty>}
    </Page>
  )
}
const ANSWERS = [
  ['When do I know the price?', 'After we receive your clothes, we check each item and send you a quotation. We start only when you approve it.'],
  ['Can I change my pickup time?', 'Yes. Open the pickup and tap “Change time”. This is possible until the rider starts.'],
  ['Can I cancel an order?', 'Yes, until we start cleaning. If you reject the quotation, we return your clothes at no charge.'],
  ['What is the delivery OTP?', 'It proves that you received your clothes. It shows in the order when the rider leaves. Tell it to the rider only after you have your clothes.'],
  ['Can I change where my order is delivered?', 'Yes. Open the order and choose another address, or a store to collect it from. This is possible until it is on the way. An extra charge may apply.'],
] as const
export function Help() {
  const { data: about, error, reload } = useApi<About>('/customer/about'), { data: me } = useApi<Me>('/customer/me'), s = about?.support
  return (
    <Page title="Help and complaints" back="/account">
      {!about ? <Loading error={error} retry={reload} rows={1} /> : s && <><div className="flex gap-3 *:flex-1">{s.phone && <Button icon={Phone} href={tel(s.phone)}>Call us</Button>}{s.email && <Button look="plain" icon={Mail} href={`mailto:${s.email}?subject=${encodeURIComponent(`Help for customer ${me?.code ?? ''}`)}`}>Email us</Button>}</div></>}
      <Rows><Row icon={MessageSquareText} title="Send a complaint" note="Something is damaged, missing or late" to="/complaints/new" /><Row icon={MessageSquareText} title="My complaints" note="Our answers" to="/complaints" /></Rows>
      <div className="divide-y overflow-hidden rounded-2xl bg-white ring-1 ring-line">{ANSWERS.map(([q, a]) => <details key={q} className="group px-4"><summary className="flex min-h-14 list-none items-center justify-between gap-3 py-3 font-semibold [&::-webkit-details-marker]:hidden">{q}<span aria-hidden className="text-xl text-ink-mute transition-transform group-open:rotate-45">+</span></summary><p className="pb-4 text-ink-soft">{a}</p></details>)}</div>
    </Page>
  )
}
