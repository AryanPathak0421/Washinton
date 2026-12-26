import { MapView, hasMaps, usePoints, type Pin, type Spot } from '@shared/maps'
import { Card } from '@/components/ui/primitives'
import type { Address, Employee, Location } from '@/types'
import { ago, minutesSince } from '@/utils/format'

export interface Trip { id: string; title: string; to: Address | undefined; rider: Employee | undefined; onOpen?: () => void }
const spotOf = (a: Address): Spot => ({ lat: a.lat, lng: a.lng, text: [a.line, a.locality, a.pin].filter(Boolean).join(', ') })
/** Stops, their riders and the Hubs on one map. The first 40 stops are shown. */
export function LiveMap({ trips, places = [], bare }: { trips: Trip[]; places?: Location[]; /** Inside a card that already has a title. */ bare?: boolean }) {
  const list = trips.filter((t) => t.to && (t.to.line || t.to.lat != null)).slice(0, 40), found = usePoints(Object.fromEntries([...list.map((t) => [t.id, spotOf(t.to!)] as const), ...(list.length ? places : []).map((l) => [l.id, { text: `${l.address}, ${l.locality} ${l.pin}` }] as const)]))
  const riders = [...new Map(trips.flatMap((t) => (t.rider?.rider?.position ? [[t.rider.id, t.rider] as const] : []))).values()]
  const pins: Pin[] = [
    ...places.flatMap((l) => (found[l.id] ? [{ id: l.id, at: found[l.id]!.at, kind: 'hub' as const, title: l.name }] : [])),
    ...list.flatMap((t) => (found[t.id] ? [{ id: t.id, at: found[t.id]!.at, kind: 'home' as const, title: `${t.title}${found[t.id]!.exact ? '' : ' (found from the written address)'}`, onClick: t.onOpen }] : [])),
    ...riders.map((r) => { const p = r.rider!.position!; return { id: r.id, at: { lat: p.lat, lng: p.lng }, kind: minutesSince(p.at) > 10 ? 'old' as const : 'rider' as const, title: `${r.name}, seen ${ago(p.at)}` } }),
  ]
  if (!hasMaps || !pins.length) return null
  const map = <MapView pins={pins} label="Map of stops and riders" className={bare ? 'mt-4 h-64 rounded-lg' : 'h-96 rounded-lg'} />
  return bare ? map : <Card title="On the map" description="Riders are green. Grey means no position for ten minutes. Open a stop by its pin.">{map}</Card>
}
