import clsx from 'clsx'
import { Bell, Bike, CircleCheck, MessageSquareText, ReceiptIndianRupee, ReceiptText, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Empty, Loading, Notice, Page, useFeedback } from '@/components/ui'
import { call, useApi } from '@/lib/api'
import { ago } from '@/lib/format'
import { pushOff, pushOn, usePush } from '@/lib/push'
import type { List, Notification } from '@/lib/types'

/** The staff panel's address of a bill is /finance/invoices/…; here it is /bills/…. */
const target = (link: string) => link.replace(/^\/finance\/invoices\//, '/bills/')
/** What it is about, seen before it is read. */
const KINDS: [RegExp, LucideIcon, string][] = [[/complaint/i, MessageSquareText, 'bg-violet-100 text-violet-800'], [/quotation|price/i, ReceiptText, 'bg-amber-100 text-amber-900'], [/bill|invoice|payment|refund|credit/i, ReceiptIndianRupee, 'bg-brand-100 text-brand-700'], [/pickup|rider|delivery|on the way/i, Bike, 'bg-sky-100 text-sky-800'], [/ready|delivered|approved/i, CircleCheck, 'bg-emerald-100 text-emerald-800']]
const Mark = ({ title }: { title: string }) => { const [, Icon, look] = KINDS.find(([r]) => r.test(title)) ?? [null, Bell, 'bg-brand-100 text-brand-700']; return <span className={clsx('grid size-10 shrink-0 place-items-center rounded-xl', look)}><Icon className="size-5" aria-hidden /></span> }
export function Notifications() {
  const { data, error, reload } = useApi<List<Notification>>('/customer/notifications?limit=50'), navigate = useNavigate(), [fresh, setFresh] = useState<Set<number>>(new Set())
  const unread = data?.rows.filter((n) => !n.read).map((n) => n.id).join()
  // Seen now, so the dot on the bell goes. They stay marked as new until the customer leaves.
  useEffect(() => { if (unread) { setFresh((f) => new Set([...f, ...unread.split(',').map(Number)])); call('POST', '/customer/notifications/read').then(reload, () => {}) } }, [unread, reload])
  return (
    <Page title="Notifications" back="/">
      <OnThisPhone />
      {!data ? <Loading error={error} retry={reload} /> : !data.rows.length ? <Empty icon={Bell} title="Nothing yet">Pickup times, quotations and deliveries show up here.</Empty> : <ul className="divide-y overflow-hidden rounded-2xl bg-white shadow-card">{data.rows.map((n) => (
        <li key={n.id}><button type="button" onClick={() => navigate(target(n.link))} className="flex w-full gap-3 px-4 py-3.5 text-left active:bg-canvas"><Mark title={n.title} /><span className="min-w-0 flex-1"><span className="block font-semibold">{n.title}{fresh.has(n.id) && <span className="sr-only"> (new)</span>}</span><span className="block break-words text-ink-soft">{n.body}</span><span className="mt-0.5 block text-sm text-ink-mute">{ago(n.at)}</span></span>{fresh.has(n.id) && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-mint-500" aria-hidden />}</button></li>
      ))}</ul>}
    </Page>
  )
}
function OnThisPhone() {
  const state = usePush(), { attempt, say, busy } = useFeedback()
  if (state === 'checking' || state === 'no') return null
  if (state === 'install') return <Notice action={<Button to="/account/install" className="min-h-10 px-4 text-sm">Show me how</Button>}>Put the app on your home screen to get messages on this iPhone.</Notice>
  if (state === 'blocked') return <Notice tone="amber">Messages from Washinton are blocked on this phone. Allow notifications for this site in the settings of your browser.</Notice>
  return state === 'on'
    ? <Card><div className="flex items-center justify-between gap-3"><p className="font-semibold">On for this phone</p><Button look="quiet" busy={busy} onClick={() => attempt(pushOff, 'Turned off for this phone.')}>Turn off</Button></div></Card>
    : <Card><p className="font-semibold">Get messages on this phone</p><p className="mb-3 text-sm text-ink-soft">For your pickup, your quotation and your delivery, even when the app is closed.</p><Button className="w-full" busy={busy} onClick={() => attempt(async () => { if (await pushOn()) say('Turned on for this phone.') })}>Turn on</Button></Card>
}
