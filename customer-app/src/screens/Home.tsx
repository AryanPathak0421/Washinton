import { Bell, ChevronRight, KeyRound, MapPin, ReceiptIndianRupee, ReceiptText, type LucideIcon } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { OrderTag, PickupTag } from '@/components/tag'
import { Loading } from '@/components/ui'
import { useApi } from '@/lib/api'
import { inr } from '@/lib/format'
import type { About, Invoice, List, Me, Notification, Order, Pickup } from '@/lib/types'
import { serviceHint, serviceIcon } from '@/lib/words'

const hello = () => { const h = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit' })); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
/** Something only the customer can do. */
const Todo = ({ icon: Icon, to, title, children }: { icon: LucideIcon; to: string; title: string; children: ReactNode }) => (
  <Link to={to} className="flex items-center gap-3 rounded-2xl bg-amber-100 p-4 text-amber-950 active:bg-amber-200"><Icon className="size-6 shrink-0" aria-hidden /><span className="min-w-0 flex-1"><span className="block font-bold">{title}</span><span className="block text-sm">{children}</span></span><ChevronRight className="size-5 shrink-0" aria-hidden /></Link>
)
export function Home() {
  const { data: me } = useApi<Me>('/customer/me'), { data: about } = useApi<About>('/customer/about')
  const orders = useApi<List<Order>>('/customer/orders?open=true', 60), pickups = useApi<List<Pickup>>('/customer/pickups?open=true', 60), { data: bills } = useApi<List<Invoice>>('/customer/invoices?open=true'), { data: news } = useApi<List<Notification>>('/customer/notifications?limit=50', 60)
  useEffect(() => { document.title = 'Washinton' }, [])
  const open = orders.data?.rows ?? [], coming = pickups.data?.rows ?? [], unread = news?.rows.filter((n) => !n.read).length ?? 0, due = bills?.rows ?? [], ready = orders.data && pickups.data, home = me?.addresses.find((a) => a.isDefault)
  return (
    <>
      <header className="safe-top bg-brand-900 text-white"><div className="px-5 pt-4 pb-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><p className="text-brand-200">{hello()}</p><h1 className="truncate text-2xl font-bold tracking-tight">{me?.name.split(' ')[0] ?? '\u00a0'}</h1></div>
          <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className="relative grid size-11 shrink-0 place-items-center rounded-full bg-white/10 active:bg-white/20"><Bell className="size-5.5" aria-hidden />{unread > 0 && <span className="absolute top-2 right-2.5 size-2.5 rounded-full bg-amber-400 ring-2 ring-brand-900" />}</Link>
        </div>
        {me && <Link to={home ? '/account/addresses' : '/account/addresses/new'} className="mt-3 inline-flex max-w-full items-center gap-1.5 text-sm text-brand-100"><MapPin className="size-4 shrink-0" aria-hidden /><span className="truncate">{home ? `${home.label}: ${home.line}, ${home.locality}` : 'Add your address'}</span><ChevronRight className="size-4 shrink-0" aria-hidden /></Link>}
      </div></header>
      <div className="space-y-6 px-5 py-5">
        {(open.some((o) => o.needsApproval || o.status === 'Out for Delivery') || due.length > 0) && <div className="space-y-3">
          {open.filter((o) => o.status === 'Out for Delivery').map((o) => <Todo key={o.id} icon={KeyRound} to={`/orders/${o.id}`} title="Your order is on the way">See the delivery OTP for {o.code}</Todo>)}
          {open.filter((o) => o.needsApproval).map((o) => <Todo key={o.id} icon={ReceiptText} to={`/orders/${o.id}`} title="Approve your quotation">We start on {o.code} after your yes</Todo>)}
          {due.length > 0 && <Todo icon={ReceiptIndianRupee} to={due.length === 1 ? `/bills/${due[0]!.id}` : '/bills'} title={`${inr(due.reduce((n, v) => n + v.due, 0))} to pay`}>{due.length === 1 ? `Bill ${due[0]!.code}` : `${due.length} bills`}</Todo>}
        </div>}
        {!ready ? <Loading error={orders.error ?? pickups.error} retry={() => { void orders.reload(); void pickups.reload() }} rows={1} /> : open.length + coming.length > 0 && (
          <section className="space-y-3"><h2 className="text-lg font-bold">In progress</h2>{coming.map((p) => <PickupTag key={p.id} p={p} />)}{open.slice(0, 5).map((o) => <OrderTag key={o.id} o={o} steps />)}{open.length > 5 && <Link to="/orders" className="block py-2 text-center font-semibold text-brand-600">See all {open.length} orders</Link>}</section>
        )}
        <section><h2 className="text-lg font-bold">{open.length + coming.length ? 'Book another pickup' : 'What do you need cleaned?'}</h2><p className="mb-3 text-ink-soft">We collect from your door and tell you the price before we start.</p>
          <div className="grid grid-cols-2 gap-3">{(about?.services ?? []).map((s) => { const Icon = serviceIcon(s); return <Link key={s} to={`/book?service=${encodeURIComponent(s)}`} className="rounded-2xl bg-white p-4 ring-1 ring-line active:ring-brand-500"><Icon className="size-6 text-brand-600" aria-hidden /><span className="mt-2.5 block font-bold">{s}</span><span className="block text-sm leading-snug text-ink-mute">{serviceHint(s)}</span></Link> })}</div>
        </section>
      </div>
    </>
  )
}
