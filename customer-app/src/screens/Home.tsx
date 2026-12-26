import { Bell, ChevronRight, MapPin, ReceiptIndianRupee } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { orderAction, OrderTag, PickupTag, ServiceMark } from '@/components/tag'
import { Card, Loading, Numbered } from '@/components/ui'
import { useApi } from '@/lib/api'
import { inr } from '@/lib/format'
import type { About, Invoice, List, Me, Notification, Order, Pickup } from '@/lib/types'

const hello = () => { const h = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit' })); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
export function Home() {
  const { data: me } = useApi<Me>('/customer/me'), { data: about } = useApi<About>('/customer/about')
  const orders = useApi<List<Order>>('/customer/orders?open=true', 60), pickups = useApi<List<Pickup>>('/customer/pickups?open=true', 60), { data: bills } = useApi<List<Invoice>>('/customer/invoices?open=true'), { data: news } = useApi<List<Notification>>('/customer/notifications?limit=50', 60)
  useEffect(() => { document.title = 'Washinton' }, [])
  // What waits for the customer comes first.
  const open = (orders.data?.rows ?? []).toSorted((a, b) => Number(!!orderAction(b)) - Number(!!orderAction(a))), coming = pickups.data?.rows ?? [], urgent = open.filter(orderAction), rest = open.filter((o) => !orderAction(o)), shown = Math.max(1, 4 - coming.length)
  const unread = news?.rows.filter((n) => !n.read).length ?? 0, due = bills?.rows ?? [], ready = orders.data && pickups.data, home = me?.addresses.find((a) => a.isDefault), active = open.length + coming.length
  return (
    <>
      <header className="safe-top rounded-b-[2rem] bg-brand-900 text-white"><div className="px-5 pt-4 pb-24">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><p className="text-brand-200">{hello()}</p><h1 className="truncate text-[28px] leading-tight font-bold tracking-tight">{me?.name.split(' ')[0] ?? '\u00a0'}</h1></div>
          <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className="relative grid size-11 shrink-0 place-items-center rounded-full bg-white/10 active:bg-white/20"><Bell className="size-5.5" aria-hidden />{unread > 0 && <span className="tnum absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-mint-400 px-1 text-xs font-bold text-brand-950 ring-2 ring-brand-900">{Math.min(unread, 99)}</span>}</Link>
        </div>
        {me && <Link to={home ? '/account/addresses' : '/account/addresses/new'} className="-mb-2 flex min-h-11 max-w-full items-center gap-1.5 text-sm text-brand-100"><MapPin className="size-4 shrink-0 text-mint-400" aria-hidden /><span className="truncate">{home ? `${home.label}: ${home.line}, ${home.locality}` : 'Add your address'}</span><ChevronRight className="size-4 shrink-0" aria-hidden /></Link>}
      </div></header>
      <div className="-mt-20 space-y-7 px-5 pb-5">
        <section className="rounded-3xl bg-white p-4 shadow-card"><h2 className="px-1 text-lg font-bold">What should we clean?</h2><p className="mb-3 px-1 text-sm text-ink-soft">We pick up. You approve the price first.</p>
          <div className="grid grid-cols-3 gap-1">{about ? about.services.map((s) => <Link key={s} to={`/book?service=${encodeURIComponent(s)}`} className="flex flex-col items-center gap-2 rounded-2xl px-1 py-2.5 text-center text-sm leading-tight font-semibold active:bg-canvas"><ServiceMark of={s} className="!size-14" />{s}</Link>) : Array.from({ length: 6 }, (_, i) => <span key={i} className="anim-shimmer m-1 h-22 rounded-2xl bg-line" />)}</div>
        </section>
        {due.length > 0 && <Link to={due.length === 1 ? `/bills/${due[0]!.id}` : '/bills'} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-card active:scale-[0.99]"><span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-900"><ReceiptIndianRupee className="size-6" aria-hidden /></span><span className="min-w-0 flex-1"><span className="tnum block text-[17px] font-bold">{inr(due.reduce((n, v) => n + v.due, 0))} to pay</span><span className="block text-sm text-ink-mute">{due.length === 1 ? `Bill ${due[0]!.code}` : `${due.length} bills`}</span></span><span className="rounded-full bg-brand-600 px-4 py-2 text-sm font-semibold text-white">See</span></Link>}
        {!ready ? <Loading error={orders.error ?? pickups.error} retry={() => { void orders.reload(); void pickups.reload() }} rows={1} /> : active > 0 ? (
          <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-lg font-bold">In progress</h2>{rest.length > shown && <Link to="/orders" className="-my-2 flex min-h-11 items-center font-semibold text-brand-600">See all {active}</Link>}</div>{urgent.map((o) => <OrderTag key={o.id} o={o} steps />)}{coming.map((p) => <PickupTag key={p.id} p={p} />)}{rest.slice(0, shown).map((o) => <OrderTag key={o.id} o={o} steps />)}</section>
        ) : <Card title="How it works"><Numbered list={['Choose a day and time. Our rider comes to your door.', 'We check your clothes and send you the price.', 'You approve it, we clean, and bring everything back.']} /></Card>}
      </div>
    </>
  )
}
