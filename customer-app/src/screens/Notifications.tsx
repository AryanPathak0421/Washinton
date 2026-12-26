import clsx from 'clsx'
import { Bell } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Card, Empty, Loading, Notice, Page, useFeedback } from '@/components/ui'
import { call, useApi } from '@/lib/api'
import { ago } from '@/lib/format'
import { pushOff, pushOn, usePush } from '@/lib/push'
import type { List, Notification } from '@/lib/types'

/** The staff panel's address of a bill is /finance/invoices/…; here it is /bills/…. */
const target = (link: string) => link.replace(/^\/finance\/invoices\//, '/bills/')
export function Notifications() {
  const { data, error, reload } = useApi<List<Notification>>('/customer/notifications?limit=50'), navigate = useNavigate(), [fresh, setFresh] = useState<Set<number>>(new Set())
  const unread = data?.rows.filter((n) => !n.read).map((n) => n.id).join()
  // Seen now, so the dot on the bell goes. They stay marked as new until the customer leaves.
  useEffect(() => { if (unread) { setFresh((f) => new Set([...f, ...unread.split(',').map(Number)])); call('POST', '/customer/notifications/read').then(reload, () => {}) } }, [unread, reload])
  return (
    <Page title="Notifications" back="/">
      <OnThisPhone />
      {!data ? <Loading error={error} retry={reload} /> : !data.rows.length ? <Empty icon={Bell} title="Nothing yet">Pickup times, quotations and deliveries show up here.</Empty> : <ul className="divide-y overflow-hidden rounded-2xl bg-white ring-1 ring-line">{data.rows.map((n) => (
        <li key={n.id}><button type="button" onClick={() => navigate(target(n.link))} className="flex w-full gap-3 px-4 py-3.5 text-left active:bg-canvas"><span className={clsx('mt-2 size-2 shrink-0 rounded-full', fresh.has(n.id) && 'bg-brand-600')} aria-hidden /><span className="min-w-0"><span className="block font-semibold">{n.title}{fresh.has(n.id) && <span className="sr-only"> (new)</span>}</span><span className="block break-words text-ink-soft">{n.body}</span><span className="mt-0.5 block text-sm text-ink-mute">{ago(n.at)}</span></span></button></li>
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
