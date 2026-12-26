import clsx from 'clsx'
import { Bell, CheckCheck, ClipboardCheck, HandCoins, PackageOpen, Package, ReceiptText, ShieldCheck, ShoppingBag, WashingMachine, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Empty, Loading, Notice, Tabs } from '@/components/ui'
import { useApi } from '@/lib/api'
import { isProduction, isStore, useMe, usePlaces, useWork, workLink } from '@/lib/data'
import { dayTime } from '@/lib/format'
import type { List, Notification, Work } from '@/lib/types'

type Tile = [string, LucideIcon, string, number?]
const today = () => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date())
/** What waits for this person, oldest time limit first, and the few things they start themselves. */
export function Home() {
  const { data: me } = useMe(), { here } = usePlaces(), { work, loaded, error, reload } = useWork(), { data: bell } = useApi<List<Notification>>('/notifications?limit=50', 60), [show, setShow] = useState<'late' | 'all'>('all'), [more, setMore] = useState(false)
  useEffect(() => { document.title = 'Home · Staff' }, [])
  const at = (...stages: string[]) => work.filter((w) => stages.includes(w.stage)).length, late = work.filter((w) => w.state === 'Overdue'), unread = bell?.rows.filter((n) => !n.read).length ?? 0
  const store = isStore(me), hub = here?.type !== 'Spoke'
  const tiles: Tile[] = [
    ...(store ? [['New order', ShoppingBag, '/walk-in'], [hub ? 'Receive bags' : 'Send to Hub', PackageOpen, '/transfers', at('Hub inward')], ['Hand over', HandCoins, '/handover'], ['Payments', ReceiptText, '/bills']] as Tile[] : []),
    ...(isProduction(me) && hub ? [['Inspect', ClipboardCheck, '/inspect', at('Inspection')], ['Wash', WashingMachine, '/batches'], ['Quality', ShieldCheck, '/quality', at('QC')], ['Pack', Package, '/packing', at('Packing')]] as Tile[] : []),
  ]
  const rows = show === 'late' ? late : work, shown = more ? rows : rows.slice(0, 20)
  return (
    <>
      <header className="safe-top rounded-b-3xl bg-brand-900 text-white"><div className="px-5 pt-4 pb-5">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-brand-200">{today()}</p><h1 className="truncate text-2xl font-bold tracking-tight">{here?.name ?? me?.name}</h1></div>
          <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className="relative -mr-2 grid size-11 shrink-0 place-items-center rounded-full active:bg-brand-700"><Bell className="size-6" aria-hidden />{unread > 0 && <span aria-hidden className="tnum absolute top-0.5 right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-emerald-400 px-1 text-xs font-bold text-brand-950">{unread > 9 ? '9+' : unread}</span>}</Link></div>
        <nav aria-label="Start" className="mt-4 grid grid-cols-4 gap-2">{tiles.map(([label, Icon, to, n]) => <Link key={to} to={to} className="relative flex min-h-22 flex-col items-center justify-center gap-1.5 rounded-2xl bg-brand-700 px-1 text-center text-[13px] leading-tight font-semibold active:bg-brand-600"><Icon className="size-6 text-emerald-300" aria-hidden />{label}{!!n && <span className="tnum absolute top-1.5 right-1.5 grid h-5.5 min-w-5.5 place-items-center rounded-full bg-white px-1 text-xs font-bold text-brand-900">{n}</span>}</Link>)}</nav>
      </div></header>
      <div className="space-y-4 px-5 py-5">
        {me && !me.locationId && <Notice tone="amber">Your account has no location yet, so some work cannot be saved. Ask your manager to assign one.</Notice>}
        {!loaded ? <Loading error={error} retry={reload} /> : !work.length ? <Empty icon={CheckCheck} title="Nothing is waiting">New work shows up here by itself.</Empty> : <>
          <Tabs label="Show" options={[{ value: 'all', label: `To do ${work.length}` }, { value: 'late', label: `Late ${late.length}` }]} value={show} onValue={setShow} />
          {rows.length ? <ul className="space-y-2.5">{shown.map((w) => <Task key={w.id} w={w} />)}</ul> : <Empty icon={CheckCheck} title="Nothing is late" />}
          {rows.length > shown.length && <Button look="plain" className="w-full" onClick={() => setMore(true)}>Show all {rows.length}</Button>}
        </>}
      </div>
    </>
  )
}
function Task({ w }: { w: Work }) {
  const late = w.state === 'Overdue'
  return (
    <li><Link to={workLink(w)} className={clsx('block rounded-2xl bg-white p-4 ring-1 active:bg-canvas', late ? 'ring-red-300' : 'ring-line')}>
      <span className="flex items-start justify-between gap-3"><span className="font-bold">{w.action}</span>{late ? <Badge tone="red">Late</Badge> : w.state === 'Approaching limit' && <Badge tone="amber">Soon late</Badge>}</span>
      <span className="mt-0.5 block text-ink-soft">{w.reason}</span>
      <span className="tnum mt-2 flex flex-wrap justify-between gap-x-3 text-sm text-ink-mute"><span>{w.ref}</span>{w.dueAt && <span>{late ? 'Was due' : 'Due'} {dayTime(w.dueAt)}</span>}</span>
    </Link></li>
  )
}
