import { Bell, Check, ChevronDown, LogOut, MapPin, Menu as MenuIcon, PanelLeft, Settings, UserRound } from 'lucide-react'
import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Menu, MenuItem } from '@/components/ui/overlay'
import { Avatar, Button, EmptyState, IconButton, Select, Spinner } from '@/components/ui/primitives'
import { useCan, useCollection, useCurrentEmployee, useMyNotifications, useScope } from '@/hooks/useData'
import { ALL_ITEMS } from '@/routes/navigation'
import { useRoute } from '@/routes/useRoute'
import { markAllRead, markRead } from '@/services/platform.service'
import { sessionStore } from '@/services/session'
import { ago } from '@/utils/format'
import { ErrorBoundary } from './ErrorBoundary'
import { GlobalSearch } from './GlobalSearch'
import { Sidebar } from './Sidebar'

function ScopeSelectors({ stacked }: { stacked?: boolean }) {
  const { cityId, locationId } = useScope()
  const employee = useCurrentEmployee()
  const cities = useCollection('cities'), locations = useCollection('locations')
  const cls = stacked ? '' : '!w-40 xl:!w-44'
  return (
    <>
      <Select aria-label="City" className={cls} value={cityId} disabled={!!employee.cityId} onChange={(e) => sessionStore.setCity(e.target.value)} options={[{ value: 'all', label: 'All cities' }, ...cities.map((c) => ({ value: c.id, label: c.name }))]} />
      <Select aria-label="Location" className={cls} value={locationId} disabled={cityId === 'all' || !!employee.locationId} onChange={(e) => sessionStore.setLocation(e.target.value)} options={[{ value: 'all', label: cityId === 'all' ? 'All locations' : 'Hub and Spokes' }, ...locations.filter((l) => l.cityId === cityId).map((l) => ({ value: l.id, label: l.name }))]} />
    </>
  )
}
function Notifications() {
  const list = useMyNotifications()
  const unread = list.filter((n) => !n.read).length
  const navigate = useNavigate()
  return (
    <Menu label="Notifications" width="w-88" trigger={({ open, toggle }) => <div className="relative"><IconButton icon={Bell} label={`Notifications, ${unread} unread`} aria-expanded={open} onClick={toggle} />{unread > 0 && <span className="tnum pointer-events-none absolute top-1 right-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] leading-4 font-semibold text-white">{unread}</span>}</div>}>
      {(close) => (
        <>
          <div className="flex items-center justify-between px-2.5 py-1.5"><p className="font-semibold">Notifications</p>{unread > 0 && <button type="button" className="text-[13px] font-medium text-brand-700 hover:underline" onClick={() => markAllRead(list.map((n) => n.id))}>Mark all read</button>}</div>
          <div className="scroll-slim max-h-96 overflow-y-auto">
            {!list.length && <p className="px-2.5 py-8 text-center text-ink-mute">No notifications</p>}
            {list.slice(0, 6).map((n) => <MenuItem key={n.id} onClick={() => { markRead(n.id); navigate(n.link); close() }}><span className={`mt-1.5 size-2 shrink-0 self-start rounded-full ${n.read ? 'bg-line-strong' : 'bg-brand-600'}`} /><span className="min-w-0"><span className="block font-medium">{n.title}</span><span className="block text-[13px] text-ink-mute">{n.body}</span><span className="text-xs text-ink-mute">{ago(n.at)}</span></span></MenuItem>)}
          </div>
          <div className="mt-1 border-t pt-1.5"><Button variant="ghost" className="w-full" onClick={() => { navigate('/notifications'); close() }}>Open notification centre</Button></div>
        </>
      )}
    </Menu>
  )
}
function Profile() {
  const me = useCurrentEmployee()
  const navigate = useNavigate()
  const employees = useCollection('employees')
  const personas = ['e1', 'e2', 'e5', 'e8', 'e10', 'e11'].map((id) => employees.find((e) => e.id === id)!)
  return (
    <Menu label="Account" width="w-72" trigger={({ open, toggle }) => (
      <button type="button" aria-expanded={open} aria-label="Account menu" onClick={toggle} className="flex min-h-10 items-center gap-2 rounded-lg p-1 hover:bg-brand-50"><Avatar name={me.name} /><span className="text-left leading-tight max-xl:hidden"><span className="block max-w-32 truncate text-[13px] font-medium">{me.name}</span><span className="block text-xs text-ink-mute">{me.roles[0]}</span></span><ChevronDown className="size-4 text-ink-mute max-xl:hidden" aria-hidden /></button>
    )}>
      {(close) => (
        <>
          <div className="px-2.5 py-2"><p className="font-semibold">{me.name}</p><p className="text-[13px] text-ink-mute">{me.email}</p></div>
          <MenuItem onClick={() => { navigate('/account'); close() }}><UserRound className="size-4" aria-hidden />My profile</MenuItem>
          <MenuItem onClick={() => { navigate('/account?tab=settings'); close() }}><Settings className="size-4" aria-hidden />Account settings</MenuItem>
          <div className="my-1.5 border-t" />
          <p className="px-2.5 pt-1 pb-1 text-xs text-ink-mute">Preview the demo as another role</p>
          {personas.map((p) => <MenuItem key={p.id} selected={p.id === me.id} onClick={() => { sessionStore.actAs(p); navigate('/'); close() }}><span className="flex-1">{p.roles[0]}</span>{p.id === me.id && <Check className="size-4" aria-hidden />}</MenuItem>)}
          <div className="my-1.5 border-t" />
          <MenuItem onClick={() => { navigate('/login'); close() }}><LogOut className="size-4" aria-hidden />Sign out</MenuItem>
        </>
      )}
    </Menu>
  )
}

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const { pathname } = useLocation()
  const { item } = useRoute()
  const can = useCan()
  const main = useRef<HTMLElement>(null)
  const home = ALL_ITEMS.find((i) => !i.path.includes(':') && can(i.module))?.path ?? '/account'
  useEffect(() => { main.current?.scrollTo(0, 0) }, [pathname])
  useEffect(() => {
    if (!drawer) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false)
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [drawer])
  return (
    <div className="flex h-dvh overflow-hidden">
      <a href="#main" className="sr-only z-50 rounded-lg bg-brand-800 px-4 py-2 text-white focus:not-sr-only focus:absolute focus:top-2 focus:left-2">Skip to content</a>
      <div className="max-lg:hidden"><Sidebar collapsed={collapsed} onExpand={() => setCollapsed(false)} /></div>
      {drawer && <div className="fixed inset-0 z-50 bg-brand-950/35 lg:hidden" onMouseDown={(e) => e.target === e.currentTarget && setDrawer(false)}><div className="h-full w-fit shadow-pop"><Sidebar onNavigate={() => setDrawer(false)} onClose={() => setDrawer(false)} /></div></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-15 shrink-0 items-center gap-1.5 border-b bg-white px-2.5 sm:gap-2.5 sm:px-4">
          <IconButton icon={MenuIcon} label="Open menu" className="lg:hidden" onClick={() => setDrawer(true)} />
          <IconButton icon={PanelLeft} label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="max-lg:hidden" onClick={() => setCollapsed(!collapsed)} />
          <span className="text-[15px] font-bold tracking-tight text-brand-900 sm:hidden">Washinton</span>
          <div className="flex flex-1 justify-end md:justify-start"><GlobalSearch /></div>
          <div className="flex items-center gap-2 max-lg:hidden"><ScopeSelectors /></div>
          <div className="lg:hidden"><Menu label="Choose city and location" trigger={({ open, toggle }) => <IconButton icon={MapPin} label="City and location" aria-expanded={open} onClick={toggle} />}>{() => <div className="space-y-2 p-1.5"><p className="text-[13px] font-medium text-ink-soft">City and location</p><ScopeSelectors stacked /></div>}</Menu></div>
          <Notifications />
          <Profile />
        </header>
        <main id="main" ref={main} className="scroll-slim min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div className="mx-auto max-w-[1480px] px-3.5 py-5 sm:px-6 sm:py-6">
            <Suspense fallback={<Spinner />}>
              {item?.path === '/' && !can('Dashboard') ? <Navigate to={home} replace /> : item && !can(item.module) ? <div className="rounded-xl border bg-white"><EmptyState title={`Your role cannot open ${item.label.toLowerCase()}`} action={<Button to={home}>Go to my start page</Button>}>Access follows the permission matrix. Ask the Owner if you need this screen.</EmptyState></div> : <ErrorBoundary key={pathname}><Outlet /></ErrorBoundary>}
            </Suspense>
            <p className="mt-8 text-center text-xs text-ink-mute lg:hidden">Demonstration data. <Link to="/reports/exports" className="sr-only">Exports</Link></p>
          </div>
        </main>
      </div>
    </div>
  )
}
