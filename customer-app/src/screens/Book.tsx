import clsx from 'clsx'
import { CalendarClock, Check, MapPin, PackageCheck, Plus, Shirt } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Slots, isOpen, useSlots } from '@/components/Slots'
import { Button, Card, Empty, Loading, Notice, Page, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { tel, when } from '@/lib/format'
import type { About, Me, Pickup } from '@/lib/types'
import { serviceHint, serviceIcon } from '@/lib/words'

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
    <Page title="Book a pickup" back="/" foot={at < 2 ? <Button disabled={!ok} onClick={() => goTo(at + 1)}>{at === 0 && services.length ? `Continue with ${services.length}` : 'Continue'}</Button> : <Button busy={busy} onClick={book}>{busy ? 'Booking…' : 'Book pickup'}</Button>}>
      <div><div className="flex gap-1.5" aria-hidden>{STEPS.map((s, i) => <span key={s} className={clsx('h-1.5 flex-1 rounded-full', i <= at ? 'bg-brand-600' : 'bg-line-strong')} />)}</div><p className="mt-2 text-sm text-ink-mute">Step {at + 1} of 3: {STEPS[at]}</p></div>
      {at === 0 && <fieldset><legend className="mb-3 text-xl font-bold">What should we clean?</legend><div className="space-y-2.5">{about.services.map((s) => { const Icon = serviceIcon(s), on = services.includes(s); return (
        <label key={s} className={clsx('flex cursor-pointer items-center gap-3 rounded-2xl bg-white p-4 has-focus-visible:outline-2 has-focus-visible:outline-brand-500', on ? 'ring-2 ring-brand-600' : 'ring-1 ring-line')}><input type="checkbox" checked={on} onChange={() => set({ services: on ? services.filter((x) => x !== s) : [...services, s] })} className="sr-only" /><Icon className="size-6 shrink-0 text-brand-600" aria-hidden /><span className="flex-1"><span className="block font-bold">{s}</span><span className="block text-sm text-ink-mute">{serviceHint(s)}</span></span><span className={clsx('grid size-6 place-items-center rounded-full', on ? 'bg-brand-600 text-white' : 'border-2 border-line-strong')}>{on && <Check className="size-4" strokeWidth={3} aria-hidden />}</span></label>
      ) })}</div></fieldset>}
      {at === 1 && <>
        <section><h2 className="mb-3 text-xl font-bold">Where?</h2><div role="radiogroup" aria-label="Pickup address" className="space-y-2.5">{me.addresses.map((a) => { const c = covered(a.id), on = a.id === address?.id; return (
          <button key={a.id} type="button" role="radio" aria-checked={on} disabled={!c} onClick={() => set({ addressId: a.id })} className={clsx('flex w-full items-start gap-3 rounded-2xl bg-white p-4 text-left disabled:opacity-60', on ? 'ring-2 ring-brand-600' : 'ring-1 ring-line')}><MapPin className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden /><span><span className="block font-bold">{a.label}</span><span className="block text-sm text-ink-soft">{a.line}, {a.locality} {a.pin}</span>{!c && <span className="block text-sm font-semibold text-amber-800">We do not serve this PIN code yet</span>}</span></button>
        ) })}<Link to="/account/addresses/new" className="flex min-h-13 items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong font-semibold text-brand-600"><Plus className="size-5" aria-hidden />Add an address</Link></div></section>
        <section><h2 className="mb-3 text-xl font-bold">When?</h2>{address ? <Slots key={address.id} addressId={address.id} value={time} onValue={(at) => set({ at })} /> : <p className="text-ink-mute">Add an address that we serve to see the times.</p>}</section>
      </>}
      {at === 2 && address && <>
        <h2 className="text-xl font-bold">Is this right?</h2>
        <Card><ul className="space-y-4">{([[Shirt, 'Services', services.join(', '), 0], [MapPin, address.label, `${address.line}, ${address.locality} ${address.pin}`, 1], [CalendarClock, 'Pickup time', when(time!), 1]] as const).map(([Icon, label, value, to]) => <li key={label} className="flex items-start gap-3"><Icon className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden /><div className="flex-1"><p className="text-sm text-ink-mute">{label}</p><p className="font-semibold">{value}</p></div><button type="button" onClick={() => goTo(to)} aria-label={`Change ${label.toLowerCase()}`} className="-m-2 min-h-11 p-2 text-sm font-semibold text-brand-600">Change</button></li>)}</ul></Card>
        <Notice>You pay nothing now. We check your clothes, send you the price, and start only after you approve it.</Notice>
      </>}
    </Page>
  )
}
export function Booked() {
  const { id } = useParams(), { data: p } = useApi<Pickup>(`/customer/pickups/${id}`), warning = (useLocation().state as { warning?: string | null } | null)?.warning
  return (
    <Page title="Pickup booked" foot={<><Button look="plain" to="/">Home</Button><Button to={`/pickups/${id}`}>See pickup</Button></>}>
      <Empty icon={PackageCheck} title={p ? when(p.scheduledAt) : 'Booked'}>{p && <>Pickup {p.code}. Keep your clothes in a bag. We tell you when a rider is assigned.</>}</Empty>
      {warning && <Notice tone="amber">{warning} We will call you if the time has to change.</Notice>}
    </Page>
  )
}
