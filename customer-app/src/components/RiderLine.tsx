import { Bike, MapPin } from 'lucide-react'
import { ago } from '@/lib/format'
import type { Rider } from '@/lib/types'
export function RiderLine({ rider, text }: { rider: Rider; text: string }) {
  const p = rider.position
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-950"><Bike className="size-6 shrink-0" aria-hidden /><div className="min-w-0 flex-1"><p className="font-bold">{rider.name} {text}</p>{p && <p className="text-sm">Seen {ago(p.at)}</p>}</div>
      {p && <a href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 font-semibold text-white"><MapPin className="size-4.5" aria-hidden />Map</a>}</div>
  )
}
