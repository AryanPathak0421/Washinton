import clsx from 'clsx'
import { House, Plus, ReceiptIndianRupee, Shirt, UserRound, WifiOff, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { FeedbackProvider } from '@/components/ui'
import { useOnline, useSignedIn } from '@/lib/api'
import { checkPush } from '@/lib/push'
import { Account, Credit, Help, Install, Prepaid, Profile } from '@/screens/Account'
import { AddressForm, Addresses } from '@/screens/Addresses'
import { Book, Booked } from '@/screens/Book'
import { Bill, Bills } from '@/screens/Bills'
import { ComplaintScreen, Complaints, NewComplaint } from '@/screens/Complaints'
import { Home } from '@/screens/Home'
import { Notifications } from '@/screens/Notifications'
import { OrderScreen } from '@/screens/Order'
import { Orders } from '@/screens/Orders'
import { PickupScreen } from '@/screens/Pickup'
import { SignIn } from '@/screens/SignIn'

const TABS: [string, string, LucideIcon][] = [['/', 'Home', House], ['/orders', 'Orders', Shirt], ['/bills', 'Bills', ReceiptIndianRupee], ['/account', 'Account', UserRound]]
function Tabs() {
  const tab = ([to, label, Icon]: (typeof TABS)[number]) => <NavLink key={to} to={to} end className={({ isActive }) => clsx('flex min-h-15 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold', isActive ? 'text-brand-600' : 'text-ink-mute')}><Icon className="size-5.5" aria-hidden />{label}</NavLink>
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md border-t bg-white"><div className="flex items-stretch px-2">
      {TABS.slice(0, 2).map(tab)}
      <NavLink to="/book" className="flex flex-1 flex-col items-center justify-end pb-2 text-xs font-semibold text-brand-600"><span className="-mt-5 mb-0.5 grid size-13 place-items-center rounded-full bg-brand-600 text-white ring-4 ring-white active:bg-brand-700"><Plus className="size-6" strokeWidth={2.5} aria-hidden /></span>Book</NavLink>
      {TABS.slice(2).map(tab)}
    </div></nav>
  )
}
function Screens() {
  const signedIn = useSignedIn(), online = useOnline(), { pathname } = useLocation(), tabs = signedIn && TABS.some(([to]) => to === pathname)
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  useEffect(() => { if (signedIn) void checkPush() }, [signedIn])
  return (
    <div className="mx-auto min-h-dvh max-w-md bg-canvas sm:shadow-xl">
      {!online && <p role="status" className="flex items-center justify-center gap-2 bg-ink px-4 py-2 text-sm font-medium text-white"><WifiOff className="size-4" aria-hidden />You are offline. What you see may be out of date.</p>}
      {/* After signing in, the customer lands on the screen they had asked for. */}
      {!signedIn ? <SignIn /> : (
        <div className={tabs ? 'pb-20' : ''}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/book" element={<Book />} />
            <Route path="/booked/:id" element={<Booked />} />
            <Route path="/pickups/:id" element={<PickupScreen />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/orders/:id" element={<OrderScreen />} />
            <Route path="/bills" element={<Bills />} />
            <Route path="/bills/:id" element={<Bill />} />
            <Route path="/account" element={<Account />} />
            <Route path="/account/profile" element={<Profile />} />
            <Route path="/account/addresses" element={<Addresses />} />
            <Route path="/account/addresses/new" element={<AddressForm />} />
            <Route path="/account/addresses/:id" element={<AddressForm />} />
            <Route path="/account/prepaid" element={<Prepaid />} />
            <Route path="/account/credit" element={<Credit />} />
            <Route path="/account/install" element={<Install />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/help" element={<Help />} />
            <Route path="/complaints" element={<Complaints />} />
            <Route path="/complaints/new" element={<NewComplaint />} />
            <Route path="/complaints/:id" element={<ComplaintScreen />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          {tabs && <Tabs />}
        </div>
      )}
    </div>
  )
}
export const App = () => <BrowserRouter basename={import.meta.env.BASE_URL}><FeedbackProvider><Screens /></FeedbackProvider></BrowserRouter>
