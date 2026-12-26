import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { call } from '@/services/api'
import { load, useSession } from '@/services/session'
import { db, isSaving, subscribe } from '@/services/store'
import { PRODUCTION_STAGES, type CollectionKey, type Collections, type CustomStage, type Holiday, type PermissionAction, type PermissionModule } from '@/types'

export function useCollection<K extends CollectionKey>(key: K): Collections[K][] {
  return useSyncExternalStore(subscribe, () => db.all(key))
}
export function useRecord<K extends CollectionKey>(key: K, id: string | null | undefined): Collections[K] | undefined {
  const rows = useCollection(key)
  return useMemo(() => (rows as { id: string }[]).find((r) => r.id === id) as Collections[K] | undefined, [rows, id])
}

/** True while a change is on its way to the server. */
export const useSaving = () => useSyncExternalStore(subscribe, isSaving)

export function useCurrentEmployee() {
  const { employeeId } = useSession()
  return useRecord('employees', employeeId)!
}
/** Where counter cash goes. Only people without a fixed location have to choose, so the list is empty for the others. */
export function useCashPlaces() {
  const me = useCurrentEmployee(), rows = useScoped('locations')
  return me.locationId ? [] : rows.filter((l) => l.status === 'Active').map((l) => ({ value: l.id, label: l.name }))
}
/** City Managers and the Owner. */
export const useIsManager = () => useCurrentEmployee().roles.some((r) => r === 'Owner / Director' || r === 'City Manager')
export function useCan() {
  const { permissions } = useSession()
  return useCallback((module: PermissionModule, action: PermissionAction = 'view') => !!permissions[module]?.includes(action), [permissions])
}

/** The city / location chosen in the top bar, with a matcher for any record shape. */
export function useScope() {
  const { cityId, locationId } = useSession()
  const locations = useCollection('locations')
  const cities = useCollection('cities')
  return useMemo(() => {
    const location = locations.find((l) => l.id === locationId)
    const city = cities.find((c) => c.id === cityId)
    const inScope = (row: object) => {
      const r = row as { cityId?: string | null; locationId?: string | null; hubId?: string; receivingLocationId?: string; destinationId?: string; fromId?: string; toId?: string; spokeId?: string | null }
      if (cityId !== 'all' && r.cityId !== undefined && r.cityId !== cityId) return false
      if (!location) return true
      // Spokes never see Hub-only records such as machines, batches or garments on the floor.
      const places = [r.locationId, r.receivingLocationId, r.destinationId, r.fromId, r.toId, r.spokeId, location.type === 'Hub' ? r.hubId : undefined]
      const tied = r.hubId !== undefined || places.some((p) => p !== undefined)
      return !tied || places.includes(location.id)
    }
    return { cityId, locationId, city, location, inScope, label: location?.name ?? city?.name ?? 'All cities' }
  }, [cityId, locationId, locations, cities])
}
export function useScoped<K extends CollectionKey>(key: K): Collections[K][] {
  const rows = useCollection(key)
  const { inScope } = useScope()
  return useMemo(() => rows.filter((r) => inScope(r)), [rows, inScope])
}

export const isRiderOnly = (e: { roles: string[] }) => e.roles.length === 1 && e.roles[0] === 'Rider'
/** Staff alerts for the signed-in person. */
export function useMyNotifications() {
  const rows = useCollection('notifications')
  return useMemo(() => rows.filter((n) => n.mine), [rows])
}

/** id → record lookup for joining display names in tables. */
export function useLookup<K extends CollectionKey>(key: K) {
  const rows = useCollection(key)
  return useMemo(() => {
    const map = new Map((rows as { id: string }[]).map((r) => [r.id, r as Collections[K]]))
    return (id: string | null | undefined) => (id ? map.get(id) : undefined)
  }, [rows])
}
/** Addresses still in use. Removed ones stay only for the names on older records. */
export function useAddresses() {
  const rows = useCollection('addresses')
  return useMemo(() => rows.filter((a) => !a.removed), [rows])
}
/** Name for any place a record can point at: Hub, Spoke, Central Stores or a customer address. */
export function usePlaceName() {
  const location = useLookup('locations')
  const address = useLookup('addresses')
  return useCallback((id: string | null | undefined) => {
    if (id === 'central') return 'Central Stores'
    const a = address(id)
    return location(id)?.name ?? (a ? `${a.label}, ${a.locality}` : '—')
  }, [location, address])
}

export interface StageColumn { name: string; custom?: CustomStage }
/** Production stages in order, with the custom sections of the Hubs in view placed after the stage they follow. */
export function useStages(): StageColumn[] {
  const sections = useCollection('customStages'), location = useLookup('locations'), { cityId } = useScope()
  return useMemo(() => {
    const visible = sections.filter((s) => cityId === 'all' || !s.hubId || location(s.hubId)?.cityId === cityId).reverse()
    return PRODUCTION_STAGES.flatMap((name): StageColumn[] => [{ name }, ...visible.filter((s) => s.after === name).map((custom) => ({ name: custom.name, custom }))])
  }, [sections, location, cityId])
}
/** Working hours for a city, Hub or Spoke. The nearest own hours win: location, then city, then company. */
export function useWorkingHours() {
  const company = useCollection('workingDays'), own = useLookup('placeHours'), location = useLookup('locations')
  return useCallback((placeId: string | null | undefined) => own(placeId)?.days ?? own(location(placeId)?.cityId)?.days ?? company, [company, own, location])
}
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
/** Whether a holiday or closure covers a Hub or Spoke, directly or through its city. */
export function useHolidayCovers() {
  const location = useLookup('locations')
  return useCallback((h: Holiday, locationId: string | null | undefined) => !h.placeId || h.placeId === locationId || h.placeId === location(locationId)?.cityId, [location])
}
/** Explains why a local date-time (YYYY-MM-DDTHH:mm) does not suit a location: holiday, closed day or outside its hours. */
export function useScheduleWarning() {
  const holidays = useCollection('holidays'), covers = useHolidayCovers(), hoursOf = useWorkingHours()
  return (locationId: string | undefined, at: string | undefined) => {
    if (!at || !locationId) return undefined
    const day = at.slice(0, 10), t = at.slice(11, 16)
    const holiday = holidays.find((h) => h.date === day && covers(h, locationId)), w = hoursOf(locationId).find((x) => x.day === weekdayOf(day))
    return holiday ? `Closed for ${holiday.name}. Choose another day.` : w?.closed ? `Closed on ${w.day}s.` : w && (t < w.open || t > w.close) ? `Outside working hours (${w.open} to ${w.close}).` : undefined
  }
}

/** The time, once a minute. The data itself is loaded again at the same pace. */
export function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return { now, refresh: () => { setNow(Date.now()); void load().catch(() => {}) } }
}

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    useCallback((cb) => { const m = window.matchMedia(query); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }, [query]),
    () => window.matchMedia(query).matches,
  )
}
/** Data for one screen that is not part of the panel's shared data. */
export function useServer<T>(path: string) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState('')
  const reload = useCallback(() => call<T>('GET', path).then((v) => { setData(v); setError('') }, (e: Error) => setError(e.message)), [path])
  useEffect(() => { void reload() }, [reload])
  return { data, error, load: reload }
}
