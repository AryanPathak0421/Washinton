/** Pickups, deliveries and transfers as one list of stops. */
import type { Tone } from '@/components/ui'
import type { Spot } from '@shared/maps'
import { useApi } from './api'
import type { Address, Delivery, List, Me, PanelData, Pickup, Place, Rider, Transfer } from './types'

export type Kind = 'pickup' | 'delivery' | 'transfer'
/** `active` means the rider has started it, or carries something for it. `waiting` means someone else has to act. */
export interface Task { key: string; kind: Kind; to: string; code: string; at: string; title: string; place: string; text: string; tone: Tone; active: boolean; waiting?: boolean; /** The place to go to now, for the map. */ spot?: Spot }

export const useMe = () => useApi<Me>('/auth/me')
export function useRider() {
  const { data: me } = useMe(), { data, error, reload } = useApi<Rider[]>(me ? '/riders' : null, 60)
  return { rider: data?.find((r) => r.id === me?.id), loaded: !!data, error, reload }
}
export function usePlaces() {
  const { data } = useApi<PanelData>('/panel/data'), list = data?.data.locations ?? []
  return { place: (id: string): Place | undefined => list.find((l) => l.id === id), support: data?.data.company[0]?.supportPhone }
}
const area = (a: Address) => `${a.line}, ${a.locality}`
export const spotOf = (a: Address): Spot => ({ lat: a.lat, lng: a.lng, text: `${area(a)} ${a.pin}` }), spotAt = (p?: Place): Spot | undefined => p && { text: `${p.address}, ${p.locality} ${p.pin}` }
export function pickupTask(p: Pickup, hub?: Place): Task {
  const base = { key: p.id, kind: 'pickup' as const, to: `/pickups/${p.id}`, code: p.code, at: p.scheduledAt, title: p.customer.name, place: area(p.address), active: false, spot: p.status === 'Picked up' ? spotAt(hub) : spotOf(p.address) }
  switch (p.status) {
    case 'Assigned': case 'Requested': return { ...base, text: 'Pickup', tone: 'blue' }
    case 'On the way': return { ...base, text: 'Pickup, on the way', tone: 'green', active: true }
    case 'Picked up': return p.bag?.received != null && p.bag.received !== p.bag.bags ? { ...base, text: 'Bag count does not match', tone: 'red', active: true, title: hub?.name ?? 'Hub', place: `${p.customer.name}’s bags` } : { ...base, text: 'Take to the Hub', tone: 'amber', active: true, title: hub?.name ?? 'Hub', place: `${p.customer.name}’s bags` }
    case 'Handed over at Hub': return { ...base, text: 'Picked up', tone: 'green' }
    case 'Failed attempt': return { ...base, text: 'Not collected', tone: 'red' }
    case 'Cancelled': return { ...base, text: 'Cancelled', tone: 'grey' }
  }
}
export function deliveryTask(d: Delivery): Task {
  const base = { key: d.id, kind: 'delivery' as const, to: `/deliveries/${d.id}`, code: d.orderCode, at: d.deliveredAt ?? d.scheduledAt ?? d.attempts.at(-1)?.at ?? new Date().toISOString(), title: d.customer.name, place: area(d.address), active: false, spot: spotOf(d.address) }
  switch (d.status) {
    case 'Scheduled': case 'To schedule': return { ...base, text: 'Delivery', tone: 'blue' }
    case 'Out for delivery': return { ...base, text: 'Delivery, on the way', tone: 'green', active: true }
    case 'Delivered': return { ...base, text: 'Delivered', tone: 'green' }
    case 'Failed attempt': return { ...base, text: 'Not delivered', tone: 'red' }
    case 'Cancelled': return { ...base, text: 'Cancelled', tone: 'grey' }
  }
}
export function transferTask(t: Transfer, from?: Place, to?: Place): Task {
  const base = { key: t.id, kind: 'transfer' as const, to: `/transfers/${t.id}`, code: t.code, at: t.receivedAt ?? t.scheduledAt, title: `${from?.name ?? 'Store'} to ${to?.name ?? 'store'}`, place: `${t.expectedBags} ${t.expectedBags === 1 ? 'bag' : 'bags'}`, active: false, spot: spotAt(t.status === 'Scheduled' ? from : to) }
  switch (t.status) {
    case 'Scheduled': return { ...base, text: 'Transfer', tone: 'blue' }
    case 'In transit': return { ...base, text: 'Transfer, on the way', tone: 'green', active: true }
    case 'Arrived': return { ...base, text: 'Waiting for their count', tone: 'amber', active: true, waiting: true }
    case 'Count mismatch': return { ...base, text: 'Bag count does not match', tone: 'red', active: true }
    case 'Completed': return { ...base, text: 'Handed over', tone: 'green' }
    case 'Cancelled': return { ...base, text: 'Cancelled', tone: 'grey' }
  }
}
/** Failed ones wait for the office to give them a new time, so they are not open work for the rider. */
export function useTasks(open: boolean) {
  const { data: me } = useMe(), { place } = usePlaces(), q = me ? `?open=${open}&limit=${open ? 200 : 60}` : null, every = open ? 30 : undefined
  const p = useApi<List<Pickup>>(q && `/pickups${q}`, every), d = useApi<List<Delivery>>(q && `/deliveries${q}`, every), t = useApi<List<Transfer>>(q && `/transfers${q}`, every)
  // Someone who is also a manager gets the work of everyone from the API.
  const mine = <T extends { riderId: string | null }>(l?: List<T>) => (l?.rows ?? []).filter((x) => x.riderId === me?.id)
  const all = [...mine(p.data).map((x) => ({ task: pickupTask(x, place(x.hubId)), failed: x.status === 'Failed attempt' })), ...mine(d.data).map((x) => ({ task: deliveryTask(x), failed: x.status === 'Failed attempt' })), ...mine(t.data).map((x) => ({ task: transferTask(x, place(x.fromId), place(x.toId)), failed: false }))]
  return { tasks: all.filter((x) => !x.failed).map((x) => x.task), failed: all.filter((x) => x.failed).map((x) => x.task), loaded: !!p.data && !!d.data && !!t.data, error: p.error ?? d.error ?? t.error, reload: () => { void p.reload(); void d.reload(); void t.reload() } }
}
