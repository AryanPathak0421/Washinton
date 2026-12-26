import { MapPin, Navigation, Phone } from 'lucide-react'
import { Art } from './Art'
import { Button, Card } from './ui'
import { tel } from '@/lib/format'
import type { Task } from '@/lib/tasks'
import type { Address, Place } from '@/lib/types'

/** The top of a stop: what it is, how it stands and when. */
export const StopTop = ({ t, at }: { t: Task; at?: string }) => <div className="flex items-center gap-4"><span className="grid size-18 shrink-0 place-items-center rounded-3xl bg-white/12"><Art of={t.kind} className="size-13" /></span><div className="min-w-0"><p className="text-xl leading-tight font-bold tracking-tight">{t.text}</p>{at && <p className="tnum mt-1 text-brand-100">{at}</p>}</div></div>
/** Where to go, with directions and a call under the thumb. */
export function Where({ label, name, address, phone, point }: { label: string; name: string; address: string; phone?: string; point?: Pick<Address, 'lat' | 'lng'> }) {
  const to = point?.lat != null ? `${point.lat},${point.lng}` : address
  return (
    <Card>
      <p className="text-sm text-ink-mute">{label}</p><p className="text-xl font-bold">{name}</p>
      <p className="mt-1 flex items-start gap-2 text-ink-soft"><MapPin className="mt-0.5 size-4.5 shrink-0 text-brand-600" aria-hidden />{address}</p>
      <div className="mt-4 flex gap-3 *:flex-1"><Button look="plain" icon={Navigation} href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`}>Directions</Button>{phone && <Button look="plain" icon={Phone} href={tel(phone)}>Call</Button>}</div>
    </Card>
  )
}
export const addressLine = (a: Pick<Address, 'line' | 'locality' | 'pin'>) => `${a.line}, ${a.locality} ${a.pin}`
export const PlaceCard = ({ label, place }: { label: string; place?: Place }) => (place ? <Where label={label} name={place.name} address={`${place.address}, ${place.locality} ${place.pin}`} phone={place.phone} /> : null)
