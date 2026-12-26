import { MapView, howFar, usePoints, useWay, type Pin } from '@shared/maps'
import { Bike, MapPin } from 'lucide-react'
import { ago } from '@/lib/format'
import type { Rider, ShortAddress } from '@/lib/types'
/** Who is coming, how far they are and where. */
export function RiderLine({ rider, text, to }: { rider: Rider; text: string; to: ShortAddress | null }) {
  const p = rider.position, home = usePoints(p && to ? { home: { lat: to.lat, lng: to.lng, text: `${to.line}, ${to.locality} ${to.pin}` } } : {}).home, way = useWay(p, home?.at)
  const pins: Pin[] = p ? [...(home ? [{ id: 'home', at: home.at, kind: 'home' as const, title: to!.label }] : []), { id: 'rider', at: { lat: p.lat, lng: p.lng }, kind: 'rider', title: rider.name }] : []
  return (
    <section className="overflow-hidden rounded-2xl bg-emerald-50 text-emerald-950">
      <div className="flex items-center gap-3 p-4"><Bike className="size-6 shrink-0" aria-hidden /><div className="min-w-0 flex-1"><p className="font-bold">{rider.name} {text}</p>{p && <p className="text-sm">{way && <><b className="tnum">{way.km < 0.1 ? 'Almost at your door' : `About ${howFar(way)} away`}</b> · </>}Seen {ago(p.at)}</p>}</div>
        {p && <a href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 font-semibold text-white"><MapPin className="size-4.5" aria-hidden />Map</a>}</div>
      <MapView pins={pins} path={way?.path} label="Map of the rider and your address" className="h-60" />
    </section>
  )
}
