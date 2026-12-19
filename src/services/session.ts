/** Who is using the demo, and which city/location they are looking at. No real authentication. */
import { useSyncExternalStore } from 'react'
import type { AuditLog, Employee, PermissionAction, PermissionModule } from '@/types'
import { db, newId, nowIso } from './store'

export interface SessionState { employeeId: string; cityId: string; locationId: string }
const ALL = 'all'
let session: SessionState = { employeeId: 'e1', cityId: ALL, locationId: ALL }
const listeners = new Set<() => void>()
const set = (next: SessionState) => { session = next; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export const sessionStore = {
  get: () => session,
  setCity: (cityId: string) => set({ ...session, cityId, locationId: ALL }),
  setLocation: (locationId: string) => set({ ...session, locationId }),
  /** Switch demo persona. Scope is reset to what that employee is assigned to. */
  actAs: (employee: Employee) => set({ employeeId: employee.id, cityId: employee.cityId ?? ALL, locationId: employee.locationId ?? ALL }),
}
export const useSession = () => useSyncExternalStore(subscribe, sessionStore.get)

export const currentEmployee = () => db.get('employees', session.employeeId)!

export function hasPermission(employee: Employee, module: PermissionModule, action: PermissionAction) {
  return db.all('rolePolicies').some((p) => employee.roles.includes(p.role) && p.permissions[module].includes(action))
}
export const isOwner = (e: Employee = currentEmployee()) => e.roles.includes('Owner / Director')

export function audit(area: AuditLog['area'], action: string, entity: string, opts: Partial<Pick<AuditLog, 'reason' | 'before' | 'after' | 'cityId'>> = {}) {
  db.insert('auditLogs', { id: newId(), at: nowIso(), actor: currentEmployee().name, area, action, entity, reason: '', before: '', after: '', cityId: null, ...opts })
}
