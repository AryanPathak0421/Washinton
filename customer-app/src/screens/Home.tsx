import { Bell, ChevronDown, ReceiptIndianRupee, Search, UserRound } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Spotlight, Top } from '@/components/Banners'
import { ServiceArt } from '@/components/ServiceArt'
import { useSlots } from '@/components/Slots'
import { orderAction, OrderTag, PickupTag } from '@/components/tag'
import { Card, Loading, Numbered } from '@/components/ui'
import { useApi } from '@/lib/api'
import { dayIn, inr, time } from '@/lib/format'
import type { About, Invoice, List, Me, Notification, Order, Pickup } from '@/lib/types'

const round = 'relative grid size-10 shrink-0 place-items-center rounded-full bg-white text-brand-950 shadow-card active:bg-canvas'
const hello = () => { const h = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit' })); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
export function Home() {
  const { data: me } = useApi<Me>('/customer/me'), { data: about } = useApi<About>('/customer/about')
  const orders = useApi<List<Order>>('/customer/orders?open=true', 60), pickups = useApi<List<Pickup>>('/customer/pickups?open=true', 60), { data: bills } = useApi<List<Invoice>>('/customer/invoices?open=true'), { data: news } = useApi<List<Notification>>('/customer/notifications?limit=50', 60)
  useEffect(() => { document.title = 'Washinton' }, [])
  // What waits for the customer comes first.
  const open = (orders.data?.rows ?? []).toSorted((a, b) => Number(!!orderAction(b)) - Number(!!orderAction(a))), coming = pickups.data?.rows ?? [], urgent = open.filter(orderAction), rest = open.filter((o) => !orderAction(o)), shown = Math.max(1, 4 - coming.length)
  const unread = news?.rows.filter((n) => !n.read).length ?? 0, due = bills?.rows ?? [], ready = orders.data && pickups.data, home = me?.addresses.find((a) => a.isDefault), active = open.length + coming.length
  const slot = useSlots(home?.id ?? null).data?.flatMap((d) => d.slots).find((x) => x.open)
  return (
    <div className="-mb-24 min-h-dvh bg-white pb-24 [--hole:white]">
      <Top>
        <header className="flex items-center gap-2.5 px-5 pt-3">
          <div className="min-w-0 flex-1"><h1 className="truncate text-xl leading-tight font-bold tracking-tight">{slot ? `Next slot ${dayIn(slot.at).split(',')[0]}, ${time(slot.at)}` : me ? `${hello()}, ${me.name.split(' ')[0]}` : '\u00a0'}</h1>
            {me && <Link to={home ? '/account/addresses' : '/account/addresses/new'} className="-mb-2 flex min-h-9 max-w-full items-center gap-1 text-[13px]"><span className="truncate">{home ? <><b className="font-semibold">{home.label}</b> · {home.line}, {home.locality}</> : 'Add your address'}</span><ChevronDown className="size-4 shrink-0" aria-hidden /></Link>}</div>
          <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className={round}><Bell className="size-5" aria-hidden />{unread > 0 && <span className="tnum absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white ring-2 ring-white">{Math.min(unread, 99)}</span>}</Link>
          <Link to="/account" aria-label="Your account" className={round}><UserRound className="size-5" aria-hidden /></Link>
        </header>
        <div className="px-5 pt-4 pb-3"><Link to="/search" className="flex h-12 items-center gap-3 rounded-full bg-white px-4 text-ink-mute shadow-card active:bg-canvas"><Search className="size-5 text-ink" aria-hidden />Search for a service</Link></div>
      </Top>
      <div className="space-y-8 px-5 pt-5 pb-6">
        <section aria-label="Services" className="grid grid-cols-3 gap-x-3 gap-y-5">{about ? about.services.map((s) => <Link key={s} to={`/book?service=${encodeURIComponent(s)}`} className="group text-center text-[13px] leading-tight font-medium"><span className="mb-2 grid h-22 place-items-center rounded-2xl bg-gradient-to-b from-[#e9eff7] to-[#f8fafd] group-active:from-line"><ServiceArt of={s} className="size-15" /></span>{s}</Link>) : Array.from({ length: 6 }, (_, i) => <span key={i} className="anim-shimmer h-28 rounded-2xl bg-line" />)}</section>
        {due.length > 0 && <Link to={due.length === 1 ? `/bills/${due[0]!.id}` : '/bills'} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-card active:scale-[0.99]"><span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-900"><ReceiptIndianRupee className="size-6" aria-hidden /></span><span className="min-w-0 flex-1"><span className="tnum block text-[17px] font-bold">{inr(due.reduce((n, v) => n + v.due, 0))} to pay</span><span className="block text-sm text-ink-mute">{due.length === 1 ? `Bill ${due[0]!.code}` : `${due.length} bills`}</span></span><span className="rounded-full bg-brand-600 px-4 py-2 text-sm font-semibold text-white">See</span></Link>}
        {!ready ? <Loading error={orders.error ?? pickups.error} retry={() => { void orders.reload(); void pickups.reload() }} rows={1} /> : active > 0 ? (
          <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-xl font-bold tracking-tight">In progress</h2>{rest.length > shown && <Link to="/orders" className="-my-2 flex min-h-11 items-center font-semibold text-brand-600">See all {active}</Link>}</div>{urgent.map((o) => <OrderTag key={o.id} o={o} steps />)}{coming.map((p) => <PickupTag key={p.id} p={p} />)}{rest.slice(0, shown).map((o) => <OrderTag key={o.id} o={o} steps />)}</section>
        ) : <Card title="How it works"><Numbered list={['Choose a day and time. Our rider comes to your door.', 'We check your clothes and send you the price.', 'You approve it, we clean, and bring everything back.']} /></Card>}
        <Spotlight />
      </div>
    </div>
  )
}
