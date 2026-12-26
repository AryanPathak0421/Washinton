import clsx from 'clsx'
import { ClipboardList, House, Layers, Menu, ScanLine, Users, WifiOff, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useSearchParams } from 'react-router-dom'
import { FeedbackProvider, Loading } from '@/components/ui'
import { useOnline, useSignedIn } from '@/lib/api'
import { isProduction, isStore, target, useMe } from '@/lib/data'
import { checkPush } from '@/lib/push'
import type { Me } from '@/lib/types'
import { Install, More, Password } from '@/screens/Account'
import { BatchScreen, Batches, NewBatch } from '@/screens/Batches'
import { Bill, Bills } from '@/screens/Bills'
import { Cash } from '@/screens/Cash'
import { CustomerForm, CustomerScreen, Customers } from '@/screens/Customers'
import { Enquiries, EnquiryForm, EnquiryScreen } from '@/screens/Enquiries'
import { Expenses } from '@/screens/Expenses'
import { Floor, StageScreen } from '@/screens/Floor'
import { GarmentScreen } from '@/screens/Garment'
import { HandOver, HandOverList } from '@/screens/HandOver'
import { Home } from '@/screens/Home'
import { InspectGarment, InspectOrder, InspectList } from '@/screens/Inspect'
import { Labels } from '@/screens/Labels'
import { Notifications } from '@/screens/Notifications'
import { OrderScreen, Orders } from '@/screens/Orders'
import { PackList, PackOrder } from '@/screens/Packing'
import { Quality } from '@/screens/Quality'
import { QuotationScreen } from '@/screens/Quotation'
import { NewRefund, Refunds } from '@/screens/Refunds'
import { Scan } from '@/screens/Scan'
import { FirstPassword, OtherRole, SignIn } from '@/screens/SignIn'
import { StockScreen } from '@/screens/Stock'
import { NewTransfer, PickupScreen, TransferScreen, Transfers } from '@/screens/Transfers'
import { WalkIn } from '@/screens/WalkIn'

type Tab = [string, string, LucideIcon]
/** The fourth place goes to what the team opens most: the floor for production, customers for the store. */
const tabsOf = (me: Me): Tab[] => [['/', 'Home', House], ['/orders', 'Orders', ClipboardList], ['/scan', 'Scan', ScanLine], isProduction(me) ? ['/floor', 'Floor', Layers] : ['/customers', 'Customers', Users], ['/more', 'More', Menu]]
const TabBar = ({ tabs }: { tabs: Tab[] }) => (
  <nav aria-label="Main" className="safe-bottom frame fixed inset-x-0 bottom-0 z-20 mx-auto rounded-t-3xl bg-white/90 shadow-[0_-8px_24px_-12px_rgb(12_32_62/0.25)] backdrop-blur-xl print:hidden"><div className="flex">{tabs.map(([to, label, Icon]) => <NavLink key={to} to={to} end className={({ isActive }) => clsx('flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold', to === '/scan' ? 'text-brand-900' : isActive ? 'text-brand-600' : 'text-ink-mute')}>{({ isActive }) => <>{to === '/scan' ? <span className="-mt-6 mb-0.5 grid size-14 place-items-center rounded-full bg-mint-400 ring-4 ring-white"><Icon className="size-6" aria-hidden /></span> : <span className={clsx('grid h-7.5 w-14 place-items-center rounded-full transition-colors', isActive && 'bg-brand-100')}><Icon className="size-5.5" aria-hidden /></span>}{label}</>}</NavLink>)}</div></nav>
)
function Signed() {
  const { data: me, error, reload } = useMe()
  if (!me) return <div className="p-5"><Loading error={error} retry={reload} /></div>
  return me.mustChangePassword ? <FirstPassword /> : isStore(me) || isProduction(me) ? <Working me={me} /> : <OtherRole me={me} />
}
/** Where a tapped message leads. */
const Open = () => { const [q] = useSearchParams(); return <Navigate to={target(q.get('link') ?? '')} replace /> }
function Working({ me }: { me: Me }) {
  const { pathname } = useLocation(), tabs = tabsOf(me), onTab = pathname !== '/scan' && tabs.some(([to]) => to === pathname)
  useEffect(() => { void checkPush() }, [])
  return (
    <div className={onTab ? 'pb-20' : ''}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/open" element={<Open />} />
        <Route path="/scan" element={<Scan />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:id" element={<OrderScreen />} />
        <Route path="/orders/:id/quotation" element={<QuotationScreen />} />
        <Route path="/orders/:id/labels" element={<Labels />} />
        <Route path="/orders/:id/handover" element={<HandOver />} />
        <Route path="/walk-in" element={<WalkIn />} />
        <Route path="/customers" element={<Customers tab={!isProduction(me)} />} />
        <Route path="/customers/new" element={<CustomerForm />} />
        <Route path="/customers/:id" element={<CustomerScreen />} />
        <Route path="/customers/:id/edit" element={<CustomerForm />} />
        <Route path="/handover" element={<HandOverList />} />
        <Route path="/transfers" element={<Transfers />} />
        <Route path="/transfers/new" element={<NewTransfer />} />
        <Route path="/transfers/:id" element={<TransferScreen />} />
        <Route path="/pickups/:id" element={<PickupScreen />} />
        <Route path="/bills" element={<Bills />} />
        <Route path="/bills/:id" element={<Bill />} />
        <Route path="/cash" element={<Cash />} />
        <Route path="/enquiries" element={<Enquiries />} />
        <Route path="/enquiries/new" element={<EnquiryForm />} />
        <Route path="/enquiries/:id" element={<EnquiryScreen />} />
        <Route path="/enquiries/:id/edit" element={<EnquiryForm />} />
        <Route path="/expenses" element={<Expenses />} />
        <Route path="/refunds" element={<Refunds />} />
        <Route path="/refunds/new" element={<NewRefund />} />
        <Route path="/inspect" element={<InspectList />} />
        <Route path="/inspect/:id" element={<InspectOrder />} />
        <Route path="/garments/:id" element={<GarmentScreen />} />
        <Route path="/garments/:id/inspect" element={<InspectGarment />} />
        <Route path="/floor" element={<Floor tab={isProduction(me)} />} />
        <Route path="/floor/:key" element={<StageScreen />} />
        <Route path="/batches" element={<Batches />} />
        <Route path="/batches/new" element={<NewBatch />} />
        <Route path="/batches/:id" element={<BatchScreen />} />
        <Route path="/quality" element={<Quality />} />
        <Route path="/packing" element={<PackList />} />
        <Route path="/packing/:id" element={<PackOrder />} />
        <Route path="/stock" element={<StockScreen />} />
        <Route path="/more" element={<More />} />
        <Route path="/account/password" element={<Password />} />
        <Route path="/account/install" element={<Install />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {onTab && <TabBar tabs={tabs} />}
    </div>
  )
}
function Screens() {
  const signedIn = useSignedIn(), online = useOnline(), { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div className="frame mx-auto min-h-dvh bg-canvas sm:shadow-xl">
      {!online && <p role="status" className="flex items-center justify-center gap-2 bg-ink px-4 py-2 text-sm font-medium text-white"><WifiOff className="size-4" aria-hidden />You are offline. Changes cannot be saved now.</p>}
      {signedIn ? <Signed /> : <SignIn />}
    </div>
  )
}
export const App = () => <BrowserRouter basename={import.meta.env.BASE_URL}><FeedbackProvider><Screens /></FeedbackProvider></BrowserRouter>
