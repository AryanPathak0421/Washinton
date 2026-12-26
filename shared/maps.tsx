/**
 * Google Maps for the panel and the three apps. The key is VITE_GOOGLE_MAPS_KEY.
 * Without a key, without a network, or when Google refuses the key, every part here shows nothing, and the page keeps its written address and its link.
 * Google bills by use, so a map loads only on a page that shows one, and a route is asked for again only after the rider has moved.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'

export interface Point { lat: number; lng: number }
/** Somewhere to go: an exact point if the customer set one, and the written address. */
export interface Spot { lat?: number | null; lng?: number | null; text: string }
export type PinKind = 'home' | 'hub' | 'rider' | 'old' | 'stop'
export interface Pin { id: string; at: Point; kind: PinKind; title: string; label?: string; onClick?: () => void }

const KEY: string = import.meta.env.VITE_GOOGLE_MAPS_KEY ?? ''
export const hasMaps = !!KEY
declare global { interface Window { gm_authFailure?: () => void; washintonMaps?: () => void } }

/* ---------- Loading, once for the page ---------- */
type State = 'off' | 'loading' | 'ready' | 'failed'
let state: State = KEY ? 'loading' : 'off', started = false
const listeners = new Set<() => void>(), become = (s: State) => { state = s; for (const l of [...listeners]) l() }
function start() {
  if (started || !KEY) return
  started = true
  window.washintonMaps = () => become('ready')
  window.gm_authFailure = () => become('failed')
  const s = document.createElement('script')
  s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY)}&v=weekly&loading=async&region=IN&language=en&callback=washintonMaps`
  s.async = true
  // Tried again on the next page that needs a map.
  s.onerror = () => { s.remove(); started = false; become('failed') }
  document.head.append(s)
}
export function useMaps(wanted = true): State {
  const [now, setNow] = useState(state)
  useEffect(() => {
    if (!wanted) return
    const l = () => setNow(state)
    listeners.add(l); if (!started && state === 'failed') state = 'loading'
    start(); l()
    return () => { listeners.delete(l) }
  }, [wanted])
  return now
}

/* ---------- Places ---------- */
export const metres = (a: Point, b: Point) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6_371_000 }
const known = new Map<string, Promise<Point | null>>()
/** The point of a written address. Kept only while the page is open. */
function find(text: string) {
  let p = known.get(text)
  if (!p) { p = new google.maps.Geocoder().geocode({ address: text, region: 'in' }).then((r) => r.results[0]?.geometry.location.toJSON() ?? null, () => { known.delete(text); return null }); known.set(text, p) }
  return p
}
/** Points for a few places. `exact` is false when Google had to find it from the written address. */
export function usePoints(spots: Record<string, Spot>) {
  const ready = useMaps(Object.keys(spots).length > 0) === 'ready', key = JSON.stringify(spots), [found, setFound] = useState<Record<string, { at: Point; exact: boolean }>>({})
  useEffect(() => {
    if (!ready) return
    let over = false
    void Promise.all(Object.entries(JSON.parse(key) as Record<string, Spot>).map(async ([id, s]) => { const exact = s.lat != null && s.lng != null, at = exact ? { lat: s.lat!, lng: s.lng! } : s.text ? await find(s.text) : null; return at ? [[id, { at, exact }] as const] : [] })).then((l) => { if (!over) setFound(Object.fromEntries(l.flat())) })
    return () => { over = true }
  }, [ready, key])
  return found
}
export interface Written { line: string; locality: string; pin: string }
type Part = { long: string; types: string[] }
const written = (parts: Part[], name = ''): Written => {
  const get = (...types: string[]) => types.map((t) => parts.find((p) => p.types.includes(t))?.long).find(Boolean) ?? ''
  return { line: [...new Set([name || get('premise'), get('route')].filter((x) => x && !/^unnamed/i.test(x)))].join(', '), locality: get('sublocality_level_1', 'sublocality', 'neighborhood', 'locality'), pin: get('postal_code') }
}
/** The area and PIN code around a point. */
export async function addressAt(at: Point): Promise<Written | null> {
  try { const r = await new google.maps.Geocoder().geocode({ location: at }), best = r.results.find((x) => x.address_components.some((c) => c.types.includes('postal_code'))) ?? r.results[0]; return best ? written(best.address_components.map((c) => ({ long: c.long_name, types: c.types }))) : null } catch { return null }
}

/* ---------- Search ---------- */
/** Searches every place in India, those in Kerala first. */
export function PlaceSearch({ label, className, input, onPick }: { label: string; className?: string; input: string; onPick: (at: Point, w: Written) => void }) {
  const ready = useMaps() === 'ready', [text, setText] = useState(''), [list, setList] = useState<google.maps.places.PlacePrediction[]>([]), [open, setOpen] = useState(false), session = useRef<google.maps.places.AutocompleteSessionToken | null>(null), ask = useRef(0)
  useEffect(() => {
    const q = text.trim(), n = ++ask.current
    if (!ready || !open || q.length < 3) { setList([]); return }
    const t = setTimeout(async () => {
      try {
        const { AutocompleteSuggestion, AutocompleteSessionToken } = await google.maps.importLibrary('places') as google.maps.PlacesLibrary
        const r = await AutocompleteSuggestion.fetchAutocompleteSuggestions({ input: q, sessionToken: session.current ??= new AutocompleteSessionToken(), includedRegionCodes: ['in'], locationBias: { west: 74.8, south: 8.1, east: 77.5, north: 12.9 } })
        if (n === ask.current) setList(r.suggestions.flatMap((s) => s.placePrediction ?? []).slice(0, 5))
      } catch { if (n === ask.current) setList([]) }
    }, 300)
    return () => clearTimeout(t)
  }, [text, ready, open])
  const pick = async (p: google.maps.places.PlacePrediction) => {
    setOpen(false); setText(p.mainText?.text ?? p.text.text)
    try {
      const place = p.toPlace(); await place.fetchFields({ fields: ['location', 'addressComponents', 'displayName'] }); session.current = null
      if (place.location) onPick(place.location.toJSON(), written((place.addressComponents ?? []).map((c) => ({ long: c.longText ?? '', types: c.types })), p.types.includes('geocode') ? '' : place.displayName ?? ''))
    } catch { /* The address can still be typed. */ }
  }
  if (!ready) return null
  return (
    <div className={className}>
      <label className="block text-sm font-semibold">{label}<input type="search" value={text} autoComplete="off" placeholder="Building, street or area" onChange={(e) => { setText(e.target.value); setOpen(true) }} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter') { e.preventDefault(); if (open && list[0]) void pick(list[0]) } }} className={input} /></label>
      {open && list.length > 0 && <ul className="mt-2 overflow-hidden rounded-2xl bg-white shadow-card">{list.map((p) => <li key={p.placeId} className="border-b border-line last:border-0"><button type="button" onClick={() => void pick(p)} className="block min-h-12 w-full px-4 py-2.5 text-left active:bg-canvas"><span className="block font-semibold">{p.mainText?.text ?? p.text.text}</span><span className="block text-sm text-ink-mute">{p.secondaryText?.text}</span></button></li>)}<li className="px-4 py-1.5 text-right text-xs text-ink-mute" translate="no">Google Maps</li></ul>}
    </div>
  )
}

/* ---------- Maps ---------- */
const COLOUR: Record<PinKind, string> = { home: '#1f5fae', hub: '#12305a', rider: '#0b8a5f', old: '#7b8798', stop: '#1f5fae' }
const GLYPH: Partial<Record<PinKind, string>> = {
  home: '<path d="m12.5 19.5 7.5-6.5 7.5 6.5M15 18v8h10v-8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  hub: '<path d="M13 18v8h14v-8M12 14h16l1 4H11z" fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/>',
}
const bike = '<circle cx="14" cy="25" r="3.5"/><circle cx="27" cy="25" r="3.5"/><path d="M14 25h7l3-9h-3m3 0 3 9M12 19h6l3 6"/>'
const icon = (p: Pin): google.maps.Icon => {
  const c = COLOUR[p.kind], moving = p.kind === 'rider' || p.kind === 'old'
  const svg = moving ? `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="${c}" stroke="#fff" stroke-width="3"/><g fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${bike}</g></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="48" viewBox="0 0 40 48"><path d="M20 46C9 34 4 27 4 19a16 16 0 0 1 32 0c0 8-5 15-16 27z" fill="${c}" stroke="#fff" stroke-width="2.5"/>${GLYPH[p.kind] ?? ''}</svg>`
  return { url: `data:image/svg+xml,${encodeURIComponent(svg)}`, anchor: new google.maps.Point(20, moving ? 20 : 46), labelOrigin: new google.maps.Point(20, 20) }
}
const OPTIONS: google.maps.MapOptions = { disableDefaultUI: true, zoomControl: true, clickableIcons: false, maxZoom: 19 }
const Box = ({ className, children }: { className: string; children: ReactNode }) => <div className={`relative overflow-hidden bg-line ${className}`}>{children}</div>
/** A map that always shows all of its pins. It moves by itself only when a pin is added or leaves the view. */
export function MapView({ pins, path, label, className = 'h-56', whole }: { pins: Pin[]; path?: Point[]; label: string; className?: string; /** The map is the page: one finger moves it. */ whole?: boolean }) {
  const ready = useMaps() === 'ready', box = useRef<HTMLDivElement>(null), map = useRef<google.maps.Map | null>(null), marks = useRef(new Map<string, google.maps.Marker>()), line = useRef<google.maps.Polyline | null>(null), shown = useRef(''), latest = useRef(pins)
  latest.current = pins
  const key = JSON.stringify(pins), way = path?.length ? JSON.stringify(path) : ''
  useEffect(() => {
    if (!ready || !box.current || !latest.current.length) return
    const m = map.current ??= new google.maps.Map(box.current, { ...OPTIONS, center: latest.current[0]!.at, zoom: 15, gestureHandling: whole ? 'greedy' : 'cooperative' }), ids = new Set(latest.current.map((p) => p.id))
    for (const [id, x] of marks.current) if (!ids.has(id)) { x.setMap(null); marks.current.delete(id) }
    for (const p of latest.current) {
      let x = marks.current.get(p.id)
      if (!x) { x = new google.maps.Marker({ map: m }); x.addListener('click', () => latest.current.find((q) => q.id === p.id)?.onClick?.()); marks.current.set(p.id, x) }
      x.setOptions({ position: p.at, title: p.title, icon: icon(p), clickable: !!p.onClick, zIndex: p.kind === 'rider' ? 2 : 1, label: p.label ? { text: p.label, color: '#fff', fontSize: '14px', fontWeight: '700' } : null })
    }
    line.current?.setMap(null); line.current = way ? new google.maps.Polyline({ map: m, path: JSON.parse(way) as Point[], strokeColor: '#1f5fae', strokeOpacity: 0.85, strokeWeight: 5 }) : null
    const set = [...ids].sort().join(), view = m.getBounds()
    if (set !== shown.current || (view && latest.current.some((p) => !view.contains(p.at)))) {
      shown.current = set
      if (latest.current.length === 1) { m.setCenter(latest.current[0]!.at); m.setZoom(15) } else { const b = new google.maps.LatLngBounds(); for (const p of latest.current) b.extend(p.at); m.fitBounds(b, { top: 56, bottom: 28, left: 36, right: 60 }) }
    }
  }, [ready, key, way, whole])
  if (!ready || !pins.length) return null
  return <Box className={className}><div ref={box} role="application" aria-label={label} className="size-full" /></Box>
}
/** The customer moves the map under a fixed pin, which is easier for a thumb than dragging the pin. */
export function PinPicker({ at, onMove, label, className = 'h-56 rounded-2xl' }: { at: Point; onMove: (at: Point) => void; label: string; className?: string }) {
  const ready = useMaps() === 'ready', box = useRef<HTMLDivElement>(null), map = useRef<google.maps.Map | null>(null), moved = useRef(onMove), last = useRef(at)
  moved.current = onMove
  useEffect(() => {
    if (!ready || !box.current) return
    if (!map.current) {
      const m = map.current = new google.maps.Map(box.current, { ...OPTIONS, center: at, zoom: 17, gestureHandling: 'greedy' })
      last.current = at
      m.addListener('idle', () => { const c = m.getCenter()?.toJSON(); if (c && metres(c, last.current) > 2) { last.current = c; moved.current(c) } })
    } else if (metres(at, last.current) > 2) { last.current = at; map.current.setCenter(at); map.current.setZoom(17) }
  }, [ready, at])
  if (!ready) return null
  return <Box className={className}><div ref={box} role="application" aria-label={label} className="size-full" /><svg viewBox="0 0 40 48" className="pointer-events-none absolute top-1/2 left-1/2 h-12 w-10 -translate-x-1/2 -translate-y-full drop-shadow-md" aria-hidden><path d="M20 46C9 34 4 27 4 19a16 16 0 0 1 32 0c0 8-5 15-16 27z" fill="#1f5fae" stroke="#fff" strokeWidth="2.5" /><circle cx="20" cy="19" r="5.5" fill="#fff" /></svg></Box>
}

/* ---------- Routes ---------- */
export interface Way { path: Point[]; minutes: number; km: number }
/** The road between two points. Asked for again after 300 metres, and at most once in a minute. */
export function useWay(from: Point | null | undefined, to: Point | null | undefined): Way | null {
  const ready = useMaps(!!from && !!to) === 'ready', [way, setWay] = useState<Way | null>(null), [again, setAgain] = useState(0), last = useRef<{ from: Point; to: string; at: number } | null>(null), goal = to ? `${to.lat},${to.lng}` : ''
  useEffect(() => {
    if (!ready || !from || !to) { if (!goal || !from) { setWay(null); last.current = null }; return }
    const l = last.current
    if (l?.to === goal) {
      if (metres(l.from, from) < 300) return
      // Too soon. Without this timer, a rider who then stands still would keep the old distance.
      const wait = l.at + 60_000 - Date.now()
      if (wait > 0) { const t = setTimeout(() => setAgain((n) => n + 1), wait + 50); return () => clearTimeout(t) }
    }
    const mine = last.current = { from, to: goal, at: Date.now() }
    if (l && l.to !== goal) setWay(null)
    void (async () => {
      try {
        const { Route } = await google.maps.importLibrary('routes') as google.maps.RoutesLibrary
        const r = (await Route.computeRoutes({ origin: from, destination: to, travelMode: 'DRIVING', fields: ['path', 'durationMillis', 'distanceMeters'] })).routes?.[0]
        if (r && last.current === mine) setWay({ path: (r.path ?? []).map((p) => ({ lat: p.lat, lng: p.lng })), minutes: Math.max(1, Math.round((r.durationMillis ?? 0) / 60_000)), km: (r.distanceMeters ?? 0) / 1000 })
      } catch { /* The map still shows both ends. */ }
    })()
  }, [ready, from?.lat, from?.lng, goal, again])
  return way
}
export const howFar = (w: Way) => `${w.minutes < 60 ? `${w.minutes} min` : `${Math.floor(w.minutes / 60)} h ${w.minutes % 60} min`}, ${w.km < 10 ? w.km.toFixed(1) : Math.round(w.km)} km`

/* ---------- The place of an address, in a form ---------- */
/** Search, "I am here" and a map to set the exact place. It fills empty fields, and never writes over what someone typed unless they pick a search result. */
export function AddressMap({ v, old, point, onPoint, onWritten, say, here, input, button }: { v: Written; old?: Written & { lat: number | null; lng: number | null }; point: Point | null; onPoint: (at: Point) => void; onWritten: (w: Partial<Written>) => void; say: (text: string) => void; /** The person filling the form is at the address. */ here?: boolean; input: string; button: string }) {
  const ready = useMaps() === 'ready', [finding, setFinding] = useState<'here' | 'map' | null>(null), [pinThere, setPinThere] = useState(''), filled = useRef<Partial<Written>>({}), turn = useRef(0), now = useRef(v)
  now.current = v
  // A new street or PIN code without a new point makes the old point wrong. The server drops it too.
  const kept = old?.lat != null && old.lng != null && old.line === v.line.trim() && old.pin === v.pin ? { lat: old.lat, lng: old.lng } : null, at = point ?? kept
  const fill = (w: Written, picked?: boolean) => {
    const patch: Partial<Written> = {}
    for (const k of ['line', 'locality', 'pin'] as const) if (w[k] && (k !== 'line' || picked) && (!now.current[k].trim() || now.current[k] === filled.current[k] || (picked && k !== 'line'))) patch[k] = w[k]
    // The name of an earlier search result does not belong to this one.
    if (picked && !w.line && filled.current.line && now.current.line === filled.current.line) patch.line = ''
    filled.current = { ...filled.current, ...patch }; setPinThere(w.pin); onWritten(patch)
  }
  const place = async (p: Point) => { const n = ++turn.current; onPoint(p); if (!ready) return; const w = await addressAt(p); if (w && n === turn.current) fill(w) }
  const locate = () => {
    if (!navigator.geolocation) return say('This phone cannot share its location.')
    setFinding('here')
    navigator.geolocation.getCurrentPosition((p) => { setFinding(null); void place({ lat: p.coords.latitude, lng: p.coords.longitude }) }, () => { setFinding(null); say('We could not get your location. The written address is enough.') }, { enableHighAccuracy: true, timeout: 15_000 })
  }
  const show = async () => {
    setFinding('map')
    const p = await find([v.line, v.locality, v.pin].map((x) => x.trim()).filter(Boolean).join(', ')) ?? (v.pin ? await find(`${v.pin}, India`) : null)
    setFinding(null)
    if (p) onPoint(p); else say('Google Maps does not know this address. Search for a place nearby.')
  }
  return (
    <div className="space-y-3">
      <PlaceSearch label="Search on Google Maps" input={input} onPick={(p, w) => { turn.current++; onPoint(p); fill(w, true) }} />
      {at && (ready ? <><PinPicker at={at} onMove={(p) => void place(p)} label="Map of the address" /><p className="text-sm text-ink-soft">Move the map until the pin is on the entrance.</p></> : <p className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-950">The rider can find the exact place on the map.</p>)}
      {at && point && pinThere && /^\d{6}$/.test(v.pin) && pinThere !== v.pin && <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-950">The pin on the map is in {pinThere}, but the PIN code here is {v.pin}. Check which one is right.</p>}
      {(here || (ready && !at)) && <div className="flex flex-wrap gap-3 *:flex-1">
        {here && <button type="button" disabled={!!finding} onClick={locate} className={button}>{finding === 'here' ? 'Finding you…' : 'I am here now'}</button>}
        {ready && !at && <button type="button" disabled={!!finding || (!v.line.trim() && !v.pin)} onClick={() => void show()} className={button}>{finding === 'map' ? 'Looking…' : 'Set it on the map'}</button>}
      </div>}
    </div>
  )
}
