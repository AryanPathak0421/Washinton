import { MapPin, Navigation } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Address, Employee } from '@/types'
import { ago, minutesSince } from '@/utils/format'

const point = (p: { lat: number; lng: number }) => `${p.lat},${p.lng}`
const Out = ({ href, icon: Icon, children }: { href: string; icon: typeof MapPin; children: ReactNode }) => <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-700 hover:underline"><Icon className="size-3.5" aria-hidden />{children}</a>
/** Opens Google Maps, to the exact point if the customer set one, otherwise to the written address. */
export function Directions({ to }: { to: Address | undefined }) {
  if (!to || (!to.line && to.lat == null)) return null
  const place = to.lat != null && to.lng != null ? point({ lat: to.lat, lng: to.lng }) : `${to.line}, ${to.locality} ${to.pin}`
  return <Out icon={Navigation} href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`}>Directions</Out>
}
/** The last position sent by the rider's phone. After ten minutes it is shown as old. */
export function RiderPosition({ rider }: { rider: Employee | undefined }) {
  const p = rider?.rider?.position
  if (!p) return <span className="text-[13px] text-ink-mute">Rider position not shared yet</span>
  return <span className="inline-flex flex-wrap items-center gap-x-2 text-[13px]"><Out icon={MapPin} href={`https://www.google.com/maps/search/?api=1&query=${point(p)}`}>Rider on the map</Out><span className={minutesSince(p.at) > 10 ? 'text-amber-800' : 'text-ink-mute'}>{ago(p.at)}</span></span>
}
