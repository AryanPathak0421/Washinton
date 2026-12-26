import clsx from 'clsx'
import { Bell, ChevronRight, ScanLine, Search, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Art, type ArtName } from '@/components/Art'
import { Badge, Button, Loading, Notice, Tabs } from '@/components/ui'
import { useApi } from '@/lib/api'
import { isProduction, isStore, useMe, usePlaces, useWork, workLink } from '@/lib/data'
import { dayTime, plural } from '@/lib/format'
import type { List, Notification, Work } from '@/lib/types'

type Tile = [string, ArtName, string, number?]
const NAVY = '#12305a', round = 'relative grid size-10 shrink-0 place-items-center rounded-full bg-white text-brand-950 shadow-card active:bg-canvas'
const today = () => new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date())
/** Pictures in a grid: the ways into the work. */
export const Tiles = ({ label, list }: { label: string; list: Tile[] }) => (
  <nav aria-label={label} className="grid grid-cols-3 gap-x-3 gap-y-5 md:grid-cols-6">{list.map(([name, art, to, n]) => <Link key={to} to={to} className="group text-center text-[13px] leading-tight font-medium"><span className="relative mb-2 grid h-22 place-items-center rounded-2xl bg-gradient-to-b from-[#e9eff7] to-[#f8fafd] group-active:from-line"><Art of={art} className="size-14" />{!!n && <span className="tnum absolute top-1.5 right-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-brand-600 px-1.5 text-xs font-bold text-white">{n}<span className="sr-only"> waiting</span></span>}</span>{name}</Link>)}</nav>
)
/** What waits for this person, oldest time limit first, and the few things they start themselves. */
export function Home() {
  const { data: me } = useMe(), { here } = usePlaces(), { work, loaded, error, reload } = useWork(), { data: bell } = useApi<List<Notification>>('/notifications?limit=50', 60), [show, setShow] = useState<'late' | 'all'>('all'), [more, setMore] = useState(false)
  const at = (...stages: string[]) => work.filter((w) => stages.includes(w.stage)).length, late = work.filter((w) => w.state === 'Overdue'), unread = bell?.rows.filter((n) => !n.read).length ?? 0, first = late[0] ?? work[0]
  // The head tells how the work stands: yellow when something is late, green when nothing waits, navy otherwise. The phone's own status bar follows.
  const colour = !loaded ? NAVY : late.length ? '#fcd34d' : work.length ? NAVY : '#0b6b50', light = late.length > 0
  useEffect(() => { document.title = 'Home · Staff' }, [])
  useEffect(() => { const m = document.querySelector<HTMLMetaElement>('meta[name=theme-color]'); if (m) m.content = colour; return () => { if (m) m.content = NAVY } }, [colour])
  const store = isStore(me), production = isProduction(me), hub = here?.type !== 'Spoke'
  const tiles: Tile[] = [
    ...(store ? [['New order', 'order', '/walk-in'], [hub ? 'Receive bags' : 'Send to Hub', 'bags', '/transfers', at('Hub inward')], ['Hand over', 'handover', '/handover'], ['Payments', 'payments', '/bills'], ...(production ? [] : [['Customers', 'customers', '/customers']])] as Tile[] : []),
    ...(production && hub ? [['Inspect', 'inspect', '/inspect', at('Inspection')], ['Wash', 'wash', '/batches'], ['Quality', 'quality', '/quality', at('QC')], ['Pack', 'pack', '/packing', at('Packing')], ...(store ? [] : [['Floor', 'floor', '/floor']])] as Tile[] : []),
    ['All work', 'all', '/more'],
  ]
  const rows = show === 'late' && late.length ? late : work, shown = more ? rows : rows.slice(0, 20)
  return (
    <div className="-mb-20 min-h-dvh bg-white pb-20">
      <header className={clsx('safe-top overflow-hidden rounded-b-[1.75rem] transition-colors duration-500', light ? 'text-brand-950' : 'text-white')} style={{ backgroundColor: colour }}>
        <div className="flex items-center gap-2.5 px-5 pt-3">
          <div className="min-w-0 flex-1"><h1 className="truncate text-xl leading-tight font-bold tracking-tight">{here?.name ?? me?.name}</h1><p className="truncate pt-0.5 text-[13px]">{today()}</p></div>
          <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className={round}><Bell className="size-5" aria-hidden />{unread > 0 && <span aria-hidden className="tnum absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white ring-2 ring-white">{unread > 9 ? '9+' : unread}</span>}</Link>
          <Link to="/more" aria-label="Your account" className={round}><UserRound className="size-5" aria-hidden /></Link>
        </div>
        <div className="px-5 pt-4"><div className="flex h-12 items-center rounded-full bg-white text-ink-mute shadow-card"><Link to="/orders" state={{ find: true }} className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-l-full pl-4 active:bg-canvas"><Search className="size-5 shrink-0 text-ink" aria-hidden /><span className="truncate">Order, customer or mobile</span></Link><Link to="/scan" aria-label="Scan a label" className="grid h-full w-14 shrink-0 place-items-center rounded-r-full border-l text-brand-600 active:bg-canvas"><ScanLine className="size-5.5" aria-hidden /></Link></div></div>
        <div className="relative flex h-40 items-center px-5"><span className="absolute top-1/2 -right-8 size-60 -translate-y-1/2 bg-[radial-gradient(closest-side,rgb(255_255_255/0.28),transparent)]" aria-hidden />
          {loaded && <><Art of={!work.length ? 'done' : production && !store ? 'wash' : 'floor'} className="absolute right-5 size-28 drop-shadow-lg" />
            <div className="relative max-w-[60%]"><p className="text-[22px] leading-[1.15] font-bold tracking-tight text-balance">{late.length ? `${late.length} late` : work.length ? `${plural(work.length, 'thing')} to do` : 'Nothing is waiting'}</p><p className="mt-1.5 line-clamp-2 text-[13px] leading-snug opacity-90">{first ? <>First: {first.action}, <span className="whitespace-nowrap">{first.ref}</span></> : 'New work shows up here by itself.'}</p>{first && <Link to={workLink(first)} className={clsx('mt-3 inline-block rounded-full px-4 py-2 text-[13px] font-semibold', light ? 'bg-brand-950 text-white' : 'bg-white text-brand-950')}>Start with this</Link>}</div></>}
        </div>
      </header>
      <div className="space-y-7 px-5 pt-5 pb-6">
        {me && !me.locationId && <Notice tone="amber">Your account has no location yet, so some work cannot be saved. Ask your manager to assign one.</Notice>}
        {me && <Tiles label="Start" list={tiles} />}
        {!loaded ? <Loading error={error} retry={reload} /> : work.length > 0 && <section><h2 className="mb-3 text-xl font-bold tracking-tight">To do</h2>
          {late.length > 0 && late.length < work.length && <div className="mb-3"><Tabs label="Show" options={[{ value: 'all', label: `All ${work.length}` }, { value: 'late', label: `Late ${late.length}` }]} value={show} onValue={setShow} /></div>}
          <ul className="space-y-3">{shown.map((w) => <Task key={w.id} w={w} />)}</ul>
          {rows.length > shown.length && <Button look="plain" className="mt-3 w-full" onClick={() => setMore(true)}>Show all {rows.length}</Button>}
        </section>}
      </div>
    </div>
  )
}
const STAGE_ART: Record<string, ArtName> = { 'Hub inward': 'bags', 'Spoke return': 'bags', Inspection: 'inspect', 'Quotation approval': 'payments', 'Ready for dispatch': 'handover', Delivery: 'pack', Production: 'wash', QC: 'quality', Packing: 'pack' }
function Task({ w }: { w: Work }) {
  const late = w.state === 'Overdue'
  return (
    <li><Link to={workLink(w)} className={clsx('flex items-center gap-3.5 rounded-2xl bg-white p-3.5 shadow-card transition active:scale-[0.99]', late && 'ring-1 ring-amber-400')}>
      <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-b from-[#e9eff7] to-[#f8fafd]"><Art of={STAGE_ART[w.stage] ?? 'floor'} className="size-10" /></span>
      <span className="min-w-0 flex-1"><span className="flex items-start justify-between gap-3"><span className="font-bold">{w.action}</span>{late ? <Badge tone="red">Late</Badge> : w.state === 'Approaching limit' && <Badge tone="amber">Soon late</Badge>}</span>
        <span className="block text-sm text-ink-soft">{w.reason}</span>
        <span className="tnum mt-1 flex flex-wrap justify-between gap-x-3 text-[13px] text-ink-mute"><span>{w.ref}</span>{w.dueAt && <span>{late ? 'Was due' : 'Due'} {dayTime(w.dueAt)}</span>}</span></span>
      <ChevronRight className="size-5 shrink-0 text-ink-mute" aria-hidden />
    </Link></li>
  )
}
