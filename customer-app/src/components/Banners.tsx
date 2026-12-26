import clsx from 'clsx'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ServiceArt } from './ServiceArt'
import { API, useApi } from '@/lib/api'
import type { Banner } from '@/lib/types'

const NAVY = '#12305a', COLOURS: Record<Banner['colour'], string> = { Blue: '#1f5fae', Mint: '#45d9a0', Amber: '#fcd34d', Violet: '#6d28d9' }
/** What the top says as long as staff have not added a banner of their own. */
const OURS: Banner = { id: 'ours', title: 'Fresh clothes, door to door', body: 'We pick up. You approve the price first.', button: 'Book a pickup', colour: 'Blue', place: 'Top', tint: null, image: null, showText: true, opens: 'book' }
const colourOf = (b: Banner) => (b.id === OURS.id ? NAVY : b.image ? b.tint ?? NAVY : COLOURS[b.colour])
/** Dark words on a light colour, white words on a dark one: whichever is easier to read. */
function isLight(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2
}
/** Staff choose a screen by name; `book:Dry Clean` also picks the service. */
const target = (opens: string) => (opens.startsWith('book:') ? `/book?service=${encodeURIComponent(opens.slice(5))}` : ({ book: '/book', orders: '/orders', bills: '/bills', prepaid: '/account/prepaid', help: '/help' } as Record<string, string>)[opens])

function One({ b, className, hidden }: { b: Banner; className: string; hidden?: boolean }) {
  const [broken, setBroken] = useState(false), image = b.image && !broken, words = !image || b.showText, to = target(b.opens), colour = colourOf(b), light = isLight(colour)
  const cls = clsx('relative flex shrink-0 snap-center flex-col justify-center overflow-hidden px-5', light ? 'text-brand-950' : 'text-white', className), style: CSSProperties = { background: colour }, inside = (
    <>
      {image ? <img src={`${API}/customer/banners/${b.image}`} alt={words ? '' : [b.title, b.body].filter(Boolean).join('. ')} onError={() => setBroken(true)} className="absolute inset-0 size-full object-cover" /> : <><span className="absolute top-1/2 -right-8 size-60 -translate-y-1/2 bg-[radial-gradient(closest-side,rgb(255_255_255/0.28),transparent)]" aria-hidden /><ServiceArt of={b.opens.replace('book:', '')} className="absolute top-1/2 right-4 size-28 -translate-y-1/2 drop-shadow-lg" /></>}
      {image && words && <span className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${colour} 8%, ${colour}d9 42%, ${colour}00 78%)` }} aria-hidden />}
      {/* The picture runs into the head of the screen without an edge. */}
      {image && b.place === 'Top' && <span className="absolute inset-x-0 top-0 h-12" style={{ background: `linear-gradient(${colour}, ${colour}00)` }} aria-hidden />}
      {words && <span className="relative block max-w-[62%]"><span className="block text-[22px] leading-[1.15] font-bold tracking-tight text-balance break-words">{b.title}</span>{b.body && <span className="mt-1.5 block text-[13px] leading-snug break-words opacity-90">{b.body}</span>}{b.button && to && <span className={clsx('mt-3 inline-block rounded-full px-4 py-2 text-[13px] font-semibold', light ? 'bg-brand-950 text-white' : 'bg-white text-brand-950')}>{b.button}</span>}</span>}
    </>
  )
  return to ? <Link to={to} className={cls} style={style} tabIndex={hidden ? -1 : undefined}>{inside}</Link> : <div className={cls} style={style}>{inside}</div>
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const useBanners = () => { const { data, error } = useApi<Banner[]>('/customer/banners'); return { ready: !!data || !!error, all: data ?? [] } }

/** The head of the first screen. It takes the colour of the banner that is showing, and moves on by itself until the customer touches it. */
export function Top({ children }: { children: ReactNode }) {
  const { ready, all } = useBanners(), top = all.filter((b) => b.place === 'Top'), list = top.length ? top : ready ? [OURS] : [], n = list.length
  // Only a change of banner fades. The first colour is there at once.
  const box = useRef<HTMLDivElement>(null), moved = useRef(false), [seen, setSeen] = useState(0), [touched, setTouched] = useState(false), at = Math.min(seen, Math.max(0, n - 1)), colour = list[at] ? colourOf(list[at]) : NAVY, light = isLight(colour)
  const go = (i: number) => { const b = box.current; b?.scrollTo({ left: i * b.clientWidth, behavior: calm() ? 'auto' : 'smooth' }) }
  useEffect(() => {
    if (n < 2 || touched || calm()) return
    const t = setTimeout(() => go((at + 1) % n), 6000)
    return () => clearTimeout(t)
  }, [at, n, touched])
  // The phone's own status bar follows too.
  useEffect(() => { const m = document.querySelector<HTMLMetaElement>('meta[name=theme-color]'); if (m) m.content = colour; return () => { if (m) m.content = NAVY } }, [colour])
  return (
    <div className={clsx('safe-top overflow-hidden rounded-b-[1.75rem]', moved.current && 'transition-colors duration-500', light ? 'text-brand-950' : 'text-white')} style={{ backgroundColor: colour }}>
      {children}
      <section aria-label="Offers and news" className="relative h-48">
        <div ref={box} onPointerDown={() => setTouched(true)} onFocus={() => setTouched(true)} onScroll={(e) => { moved.current = true; setSeen(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth)) }} className="scroll-none flex h-full snap-x snap-mandatory overflow-x-auto">{list.map((b, i) => <One key={b.id} b={b} hidden={i !== at} className="h-full w-full pb-4" />)}</div>
        {n > 1 && <div className="absolute right-4 bottom-1 flex">{list.map((b, i) => <button key={b.id} type="button" aria-label={`Show ${b.title}`} aria-current={i === at} onClick={() => { setTouched(true); go(i) }} className="grid h-8 place-items-center px-0.5"><span className={clsx('block h-1 rounded-full shadow-[0_0_2px_rgb(0_0_0/0.35)] transition-all', i === at ? 'w-6 bg-white' : 'w-3 bg-white/55')} /></button>)}</div>}
      </section>
    </div>
  )
}
export function Spotlight() {
  const list = useBanners().all.filter((b) => b.place === 'Spotlight')
  if (!list.length) return null
  return <section aria-labelledby="spotlight"><h2 id="spotlight" className="mb-3 text-xl font-bold tracking-tight">In the spotlight</h2><div className="scroll-none -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-1">{list.map((b) => <One key={b.id} b={b} className={clsx('h-48 rounded-3xl', list.length > 1 ? 'w-[88%]' : 'w-full')} />)}</div></section>
}
