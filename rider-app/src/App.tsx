import clsx from 'clsx'
import { CircleCheckBig, Route as RouteIcon, UserRound, WifiOff, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect } from 'react'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { FeedbackProvider, Loading } from '@/components/ui'
import { useOnline, useSignedIn } from '@/lib/api'
import { checkPush } from '@/lib/push'
import { useSharing } from '@/lib/position'
import { useMe, useRider, useTasks } from '@/lib/tasks'
import { Account, Install, Password } from '@/screens/Account'
import { DeliveryScreen } from '@/screens/Delivery'
import { Done } from '@/screens/Done'
import { Notifications } from '@/screens/Notifications'
import { PickupScreen } from '@/screens/Pickup'
import { FirstPassword, NotARider, SignIn } from '@/screens/SignIn'
import { Tasks } from '@/screens/Tasks'
import { TransferScreen } from '@/screens/Transfer'

const TABS: [string, string, LucideIcon][] = [['/', 'Stops', RouteIcon], ['/done', 'Done', CircleCheckBig], ['/account', 'Account', UserRound]]
const Tabs = () => (
  <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md rounded-t-3xl bg-white/90 shadow-[0_-8px_24px_-12px_rgb(12_32_62/0.25)] backdrop-blur-xl"><div className="flex">{TABS.map(([to, label, Icon]) => <NavLink key={to} to={to} end className={({ isActive }) => clsx('flex min-h-16 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold', isActive ? 'text-brand-600' : 'text-ink-mute')}>{({ isActive }) => <><span className={clsx('grid h-7.5 w-14 place-items-center rounded-full transition-colors', isActive && 'bg-brand-100')}><Icon className="size-5.5" aria-hidden /></span>{label}</>}</NavLink>)}</div></nav>
)
function Signed() {
  const { data: me, error, reload } = useMe()
  if (!me) return <div className="p-5"><Loading error={error} retry={reload} /></div>
  return me.mustChangePassword ? <FirstPassword /> : me.roles.includes('Rider') ? <Working /> : <NotARider name={me.name} />
}
function Working() {
  const { pathname } = useLocation(), { rider, reload } = useRider(), { tasks } = useTasks(true), tabs = TABS.some(([to]) => to === pathname)
  const refused = useCallback(() => void reload(), [reload]), sharing = useSharing(!!rider?.onDuty, tasks.some((t) => t.active) ? 30 : 120, refused)
  useEffect(() => { void checkPush() }, [])
  return (
    <div className={tabs ? 'pb-20' : ''}>
      <Routes>
        <Route path="/" element={<Tasks sharing={sharing} />} />
        <Route path="/pickups/:id" element={<PickupScreen />} />
        <Route path="/deliveries/:id" element={<DeliveryScreen />} />
        <Route path="/transfers/:id" element={<TransferScreen />} />
        <Route path="/done" element={<Done />} />
        <Route path="/account" element={<Account />} />
        <Route path="/account/password" element={<Password />} />
        <Route path="/account/install" element={<Install />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {tabs && <Tabs />}
    </div>
  )
}
function Screens() {
  const signedIn = useSignedIn(), online = useOnline(), { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div className="mx-auto min-h-dvh max-w-md bg-canvas sm:shadow-xl">
      {!online && <p role="status" className="flex items-center justify-center gap-2 bg-ink px-4 py-2 text-sm font-medium text-white"><WifiOff className="size-4" aria-hidden />You are offline. Changes cannot be saved now.</p>}
      {signedIn ? <Signed /> : <SignIn />}
    </div>
  )
}
export const App = () => <BrowserRouter basename={import.meta.env.BASE_URL}><FeedbackProvider><Screens /></FeedbackProvider></BrowserRouter>
