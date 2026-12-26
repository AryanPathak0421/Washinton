/** What most screens need: who is signed in, what they may do, and the names of places. */
import { useEffect, useState } from 'react'
import { useApi } from './api'
import type { List, Me, Place, Places, Work } from './types'

export const useMe = () => useApi<Me>('/auth/me')
export const isStore = (me?: Me) => !!me?.roles.includes('Store Employee')
export const isProduction = (me?: Me) => !!me?.roles.includes('Production Employee')
export const isManager = (me?: Me) => !!me?.roles.some((r) => r === 'City Manager' || r === 'Owner / Director')
export type Can = (module: string, action?: 'view' | 'create' | 'edit' | 'approve') => boolean
export function useCan(): Can { const { data: me } = useMe(); return (module, action = 'view') => !!me?.permissions[module]?.includes(action) }
export function usePlaces() {
  const { data } = useApi<Places>('/staff/places'), { data: me } = useMe(), locations = data?.locations ?? [], place = (id?: string | null): Place | undefined => locations.find((l) => l.id === id)
  return { loaded: !!data, place, name: (id?: string | null) => place(id)?.name ?? 'another place', here: place(me?.locationId), locations, cities: data?.cities ?? [], support: data?.supportPhone }
}
/** Riders of this city who can be given a trip. A Spoke has none of its own. */
export function useRiders() { const { data } = useApi<Places>('/staff/places'), { data: me } = useMe(); return (data?.riders ?? []).filter((r) => !me?.cityId || r.cityId === me.cityId) }

const STORE = ['Hub inward', 'Inspection', 'Quotation approval', 'Ready for dispatch', 'Spoke return'], PRODUCTION = ['Inspection', 'Production', 'QC', 'Packing']
/** Open work that this person can move forward. Pickups and calls to customers belong to Customer Care, deliveries to the rider. */
export function useWork() {
  const { data: me } = useMe(), { data, error, reload } = useApi<List<Work>>(me ? '/work-items?limit=200' : null, 60)
  const mine = (w: Work) => (!me?.locationId || w.locationId === me.locationId || w.id.startsWith('transfer-')) && ((isStore(me) && (STORE.includes(w.stage) || w.action === 'Reschedule' && w.stage === 'Delivery')) || (isProduction(me) && (PRODUCTION.includes(w.stage) || w.action === 'Issue QR labels')))
  return { work: (data?.rows ?? []).filter(mine), all: data?.rows ?? [], loaded: !!data, error, reload }
}
export const workLink = (w: Work) => (w.id.startsWith('transfer-') ? `/transfers/${w.id.slice(9)}` : w.orderId ? `/orders/${w.orderId}` : w.link)
/** Links in messages are written for the panel. Those without a screen here open the start page. */
export function target(link: string) {
  if (/^\/(orders|pickups)\/[\w-]+$/.test(link)) return link
  return ({ '/production/handover': '/transfers', '/production/reprocessing': '/quality?show=failed', '/inventory/stock': '/stock', '/inventory/transfers': '/stock?show=requests', '/finance/expenses': '/expenses', '/finance/refunds': '/refunds', '/enquiries': '/enquiries', '/enquiries/follow-ups': '/enquiries' } as Record<string, string>)[link] ?? '/'
}
/** Waits until the typing stops. */
export function useSettled(value: string, ms = 300) {
  const [settled, set] = useState(value)
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t) }, [value, ms])
  return settled.trim()
}
