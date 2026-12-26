/** Who is signed in, what they may do, and which city or location they are looking at. */
import { useSyncExternalStore } from 'react'
import type { Dataset, Employee, PermissionAction, PermissionModule, RoleName } from '@/types'
import { call, callText, token, whenSignedOut } from './api'
import { db, replaceAll } from './store'

export interface Me { id: string; name: string; email: string; roles: RoleName[]; cityId: string | null; locationId: string | null; permissions: Partial<Record<PermissionModule, PermissionAction[]>>; mustChangePassword: boolean }
export type SessionStatus = 'loading' | 'signed-out' | 'change-password' | 'ready' | 'error'
export interface SessionState { status: SessionStatus; error: string; employeeId: string; cityId: string; locationId: string; permissions: Me['permissions']; whatsappConnected: boolean; onlinePayments: boolean }
export type LoginStep = { status: 'signed-in' } | { status: 'mfa'; challenge: string } | { status: 'mfa-setup'; challenge: string; secret: string; otpauthUrl: string }
const ALL = 'all'
const nobody: SessionState = { status: 'signed-out', error: '', employeeId: '', cityId: ALL, locationId: ALL, permissions: {}, whatsappConnected: false, onlinePayments: false }
let session: SessionState = { ...nobody, status: token.get() ? 'loading' : 'signed-out' }
const listeners = new Set<() => void>()
const set = (next: SessionState) => { session = next; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

let last = '', loadedAt = 0, started = 0, applied = 0
/** Asks the server for everything this person may see. An older answer never replaces a newer one. */
export async function load() {
  const turn = ++started, used = token.get()
  const text = await callText('/panel/data')
  if (turn < applied || used !== token.get()) return
  applied = turn; loadedAt = Date.now()
  if (text === last && session.status === 'ready') return
  last = text
  const { me, data, whatsappConnected, onlinePayments } = JSON.parse(text) as { me: Me; data: Dataset; whatsappConnected: boolean; onlinePayments: boolean }
  replaceAll(data)
  // Keep the chosen city and location, unless this is a new sign-in or the person was moved.
  const same = session.status === 'ready' && session.employeeId === me.id && (!me.cityId || me.cityId === session.cityId) && (!me.locationId || me.locationId === session.locationId)
  set({ status: 'ready', error: '', employeeId: me.id, cityId: same ? session.cityId : me.cityId ?? ALL, locationId: same ? session.locationId : me.locationId ?? ALL, permissions: me.permissions, whatsappConnected, onlinePayments })
}
const forget = () => { token.set(null); last = ''; set(nobody); replaceAll(null) }
whenSignedOut(forget)

export const sessionStore = {
  get: () => session,
  setCity: (cityId: string) => set({ ...session, cityId, locationId: ALL }),
  setLocation: (locationId: string) => set({ ...session, locationId }),
  /** Opens the panel with the saved token. */
  async enter() {
    if (!token.get()) return
    if (session.status !== 'ready') set({ ...session, status: 'loading', error: '' })
    try {
      const me = await call<Me>('GET', '/auth/me')
      if (me.mustChangePassword) return set({ ...nobody, status: 'change-password', employeeId: me.id })
      await load()
    } catch (e) { if (token.get()) set({ ...nobody, status: 'error', error: (e as Error).message }) }
  },
  signIn: (email: string, password: string) => accept(call('POST', '/auth/login', { email, password })),
  verify: (challenge: string, code: string) => accept(call('POST', '/auth/mfa', { challenge, code })),
  async changePassword(currentPassword: string, newPassword: string) {
    await call('POST', '/auth/change-password', { currentPassword, newPassword })
    await sessionStore.enter()
  },
  async signOut() { await call('POST', '/auth/logout').catch(() => {}); forget() },
}
async function accept(answer: Promise<unknown>): Promise<LoginStep> {
  const r = (await answer) as LoginStep & { token?: string }
  if (r.status === 'signed-in' && r.token) { token.set(r.token); await sessionStore.enter() }
  return r
}
/** Loads once a minute while the page is open, and when the person comes back to it. */
export function keepFresh() {
  const again = () => { if (session.status === 'ready' && document.visibilityState === 'visible') load().catch(() => {}) }
  const back = () => { if (Date.now() - loadedAt > 15_000) again() }
  const timer = setInterval(again, 60_000)
  // Signing in or out in another tab changes this one too.
  const other = (e: StorageEvent) => { if (e.key === null || e.key === 'washinton.token') { last = ''; if (token.get()) { set({ ...nobody, status: 'loading' }); void sessionStore.enter() } else forget() } }
  document.addEventListener('visibilitychange', back); window.addEventListener('focus', back); window.addEventListener('storage', other)
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back); window.removeEventListener('storage', other) }
}

export const useSession = () => useSyncExternalStore(subscribe, sessionStore.get)
export const currentEmployee = () => db.get('employees', session.employeeId)!
export const hasPermission = (module: PermissionModule, action: PermissionAction) => !!session.permissions[module]?.includes(action)
export const isOwner = (e: Employee = currentEmployee()) => e.roles.includes('Owner / Director')
