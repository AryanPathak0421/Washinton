import clsx from 'clsx'
import { CalendarClock, Check, MapPin, Plus, Shirt } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Slots, isOpen, useSlots } from '@/components/Slots'
import { Button, Card, Empty, Loading, Notice, Numbered, Page, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { tel, when } from '@/lib/format'
import type { About, Me, Pickup } from '@/lib/types'
import { ServiceMark } from '@/components/tag'
import { serviceHint } from '@/lib/words'

const STEPS = ['Services', 'Where and when', 'Check and book'], DRAFT = 'washinton.booking'
interface Draft { services: string[]; addressId: string | null; at: string | null }
/** Kept while the customer leaves to add an address. Gone when the app closes. */
const readDraft = (): Partial<Draft> => { try { return JSON.parse(sessionStorage.getItem(DRAFT) ?? '{}') as Partial<Draft> } catch { return {} } }

export function Book() {
  const [search, setSearch] = useSearchParams(), { data: about, error, reload } = useApi<About>('/customer/about'), { data: me } = useApi<Me>('/customer/me'), { attempt, busy } = useFeedback(), navigate = useNavigate()
  const step = Math.min(2, Math.max(0, Number(search.get('step') ?? 0) || 0)), [d, setD] = useState<Draft>(() => { const s = search.get('service'), kept: Partial<Draft> = s ? { services: [s] } : readDraft(); return { services: kept.services ?? [], addressId: kept.addressId ?? null, at: kept.at ?? null } })
  const requestId = useRef(crypto.randomUUID()), set = (p: Partial<Draft>) => { requestId.current = crypto.randomUUID(); setD((x) => ({ ...x, ...p })) }
  useEffect(() => { sessionStorage.setItem(DRAFT, JSON.stringify(d)) }, [d])
  useEffect(() => { window.scrollTo(0, 0) }, [step])
  const covered = (id: string) => { const a = me?.addresses.find((x) => x.id === id); return !!a && !!about?.cities.some((c) => c.id === a.cityId && c.pins.includes(a.pin)) }
  const address = me?.addresses.find((a) => a.id === d.addressId && covered(a.id)) ?? me?.addresses.find((a) => covered(a.id)), { data: days } = useSlots(address?.id ?? null)
  if (!about || !me) return <Page title="Book a pickup" back="/"><Loading error={error} retry={reload} /></Page>
  if (!me.canBook) return <Page title="Book a pickup" back="/"><Empty icon={Shirt} title="Booking is paused" action={about.support && <Button href={tel(about.support.phone)}>Call us</Button>}>Please talk to our team before booking the next pickup.</Empty></Page>
  const time = isOpen(days, d.at) ? d.at : null, services = d.services.filter((s) => about.services.includes(s))
  const ok = [services.length > 0, !!address && time !== null, true][step], goTo = (n: number) => setSearch({ step: String(n) })
  // A link straight to a later step still needs the earlier answers.
  const at = step > 0 && !services.length ? 0 : step > 1 && (!address || time === null) ? 1 : step
  const book = () => attempt(async () => {
    const r = await save<{ pickup: Pickup; warning: string | null }>('POST', '/customer/pickups', { addressId: address!.id, services, scheduledAt: time, requestId: requestId.current })
    sessionStorage.removeItem(DRAFT)
    navigate(`/booked/${r.pickup.id}`, { replace: true, state: { warning: r.warning } })
  })
  return (
    <Page title="Book a pickup" back="/" foot={at < 2 ? <Button disabled={!ok} onClick={() => goTo(at + 1)}>{at === 0 && services.length > 1 ? `Continue with ${services.length} services` : 'Continue'}</Button> : <Button look="fresh" busy={busy} onClick={book}>{busy ? 'Booking…' : 'Book pickup'}</Button>}>
      <div><div className="flex gap-1.5" aria-hidden>{STEPS.map((s, i) => <span key={s} className={clsx('h-1.5 flex-1 rounded-full', i <= at ? 'bg-brand-600' : 'bg-line-strong')} />)}</div><p className="mt-2 text-sm text-ink-mute">Step {at + 1} of 3: {STEPS[at]}</p></div>
      {at === 0 && <fieldset><legend className="text-2xl font-bold tracking-tight">What should we clean?</legend><p className="mt-0.5 mb-4 text-ink-soft">Choose one or more.</p><div className="grid grid-cols-2 gap-3">{about.services.map((s) => { const on = services.includes(s); return (
        <label key={s} className={clsx('relative flex cursor-pointer flex-col rounded-2xl bg-white p-4 shadow-card transition has-focus-visible:outline-2 has-focus-visible:outline-brand-500', on && 'ring-2 ring-brand-600')}><input type="checkbox" checked={on} onChange={() => set({ services: on ? services.filter((x) => x !== s) : [...services, s] })} className="sr-only" /><ServiceMark of={s} /><span className="mt-3"><span className="block font-bold">{s}</span><span className="block text-sm leading-snug text-ink-mute">{serviceHint(s)}</span></span><span className={clsx('absolute top-4 right-4 grid size-6 place-items-center rounded-full', on ? 'bg-brand-600 text-white' : 'border-2 border-line-strong')}>{on && <Check className="size-4" strokeWidth={3} aria-hidden />}</span></label>
      ) })}</div></fieldset>}
      {at === 1 && <>
        <section><h2 className="mb-3 text-xl font-bold tracking-tight">Where should we come?</h2><div role="radiogroup" aria-label="Pickup address" className="space-y-2.5">{me.addresses.map((a) => { const c = covered(a.id), on = a.id === address?.id; return (
          <button key={a.id} type="button" role="radio" aria-checked={on} disabled={!c} onClick={() => set({ addressId: a.id })} className={clsx('flex w-full items-start gap-3 rounded-2xl bg-white p-4 text-left shadow-card disabled:opacity-60', on && 'ring-2 ring-brand-600')}><MapPin className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden /><span className="min-w-0 flex-1"><span className="block font-bold">{a.label}</span><span className="block text-sm text-ink-soft">{a.line}, {a.locality} {a.pin}</span>{!c && <span className="block text-sm font-semibold text-amber-800">We do not serve this PIN code yet</span>}</span>{on && <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-600 text-white"><Check className="size-4" strokeWidth={3} aria-hidden /></span>}</button>
        ) })}<Link to="/account/addresses/new" className="flex min-h-13 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong font-semibold text-brand-600"><Plus className="size-5" aria-hidden />Add an address</Link></div></section>
        <section><h2 className="mb-3 text-xl font-bold tracking-tight">When?</h2>{address ? <Slots key={address.id} addressId={address.id} value={time} onValue={(at) => set({ at })} /> : <p className="text-ink-mute">Add an address that we serve to see the times.</p>}</section>
      </>}
      {at === 2 && address && <>
        <h2 className="text-2xl font-bold tracking-tight">Is this right?</h2>
        <Card><ul className="space-y-4">{([[Shirt, 'Services', services.join(', '), 0], [MapPin, address.label, `${address.line}, ${address.locality} ${address.pin}`, 1], [CalendarClock, 'Pickup time', when(time!), 1]] as const).map(([Icon, label, value, to]) => <li key={label} className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600"><Icon className="size-5" aria-hidden /></span><div className="min-w-0 flex-1"><p className="text-sm text-ink-mute">{label}</p><p className="font-semibold">{value}</p></div><button type="button" onClick={() => goTo(to)} aria-label={`Change ${label.toLowerCase()}`} className="-m-2 min-h-11 p-2 text-sm font-semibold text-brand-600">Change</button></li>)}</ul></Card>
        <Notice>You pay nothing now. We check your clothes, send you the price, and start only after you approve it.</Notice>
      </>}
    </Page>
  )
}
export function Booked() {
  const { id } = useParams(), { data: p } = useApi<Pickup>(`/customer/pickups/${id}`), warning = (useLocation().state as { warning?: string | null } | null)?.warning
  return (
    <Page title="Pickup booked" hero={<div className="flex flex-col items-center pt-4 pb-2 text-center"><span className="mb-4 grid size-20 place-items-center rounded-full bg-mint-400 text-brand-950"><Check className="size-10" strokeWidth={3} aria-hidden /></span><p className="text-brand-200">Our rider comes</p><p className="tnum text-[26px] leading-tight font-bold tracking-tight text-balance">{p ? when(p.scheduledAt) : '\u00a0'}</p>{p && <p className="mt-1 text-brand-100">Pickup {p.code}</p>}</div>} foot={<><Button look="plain" to="/">Home</Button><Button to={`/pickups/${id}`}>See pickup</Button></>}>
      {warning && <Notice tone="amber">{warning} We will call you if the time has to change.</Notice>}
      <Card title="What happens next"><Numbered list={['Keep your clothes in a bag. We tell you when a rider is assigned.', 'We check each item and send you the price.', 'You approve it, and we start cleaning.']} /></Card>
    </Page>
  )
}
