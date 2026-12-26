import { Minus, Plus } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Card, Choice, Input, Loading, Notice, Page, Select, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useMe, usePlaces } from '@/lib/data'
import { fromLocal, newId, SERVICES, toLocal, whole } from '@/lib/rules'
import type { Customer, Order } from '@/lib/types'
import { AddressSheet, CustomerSearch } from './Customers'

/** A customer at the counter: who, what, how much, and how it goes back. */
export function WalkIn() {
  const [q, setQ] = useSearchParams(), id = q.get('customer'), { data: c, error, reload } = useApi<Customer>(id ? `/customers/${id}` : null)
  if (!id) return <Page title="New order" back="/"><p className="text-ink-soft">Who is it for?</p><CustomerSearch onPick={(x) => setQ({ customer: x.id })} addTo="/customers/new?for=walk-in" /></Page>
  if (!c) return <Page title="New order" back="/"><Loading error={error} retry={reload} /></Page>
  return <Form key={c.id} c={c} change={() => setQ({}, { replace: true })} />
}
export function Count({ label, value, onValue, max }: { label: string; value: string; onValue: (v: string) => void; max: number }) {
  const n = whole(value) ?? 0, step = (d: number) => onValue(String(Math.min(max, Math.max(1, n + d))))
  return <div className="flex items-end gap-2"><button type="button" aria-label={`One less: ${label}`} disabled={n <= 1} onClick={() => step(-1)} className="grid size-12 shrink-0 place-items-center rounded-xl border bg-white disabled:opacity-40"><Minus className="size-5" aria-hidden /></button><div className="min-w-0 flex-1"><Input label={label} inputMode="numeric" className="h-12 w-full rounded-xl border border-line-strong bg-white text-center text-lg font-bold" value={value} onValue={(v) => onValue(v.replace(/\D/g, '').slice(0, 3))} /></div><button type="button" aria-label={`One more: ${label}`} disabled={n >= max} onClick={() => step(1)} className="grid size-12 shrink-0 place-items-center rounded-xl border bg-white disabled:opacity-40"><Plus className="size-5" aria-hidden /></button></div>
}
function Form({ c, change }: { c: Customer; change: () => void }) {
  const { data: me } = useMe(), { here, locations, name } = usePlaces(), navigate = useNavigate(), { attempt, busy } = useFeedback(), [checked, setChecked] = useState(false), [address, setAddress] = useState(false), [requestId] = useState(newId)
  const [place, setPlace] = useState(''), [services, setServices] = useState<string[]>([]), [garments, setGarments] = useState(''), [bags, setBags] = useState('1'), [kg, setKg] = useState(''), [to, setTo] = useState('here'), [due, setDue] = useState('')
  const at = here ?? locations.find((l) => l.id === place), homes = c.addresses.filter((a) => a.cityId === at?.cityId), weight = Number(kg)
  useEffect(() => { if (checked) document.querySelector<HTMLElement>('[role=alert]')?.scrollIntoView({ block: 'center' }) }, [checked])
  const wrong = !at ? 'Choose the store.' : !services.length ? 'Choose at least one service.' : !(whole(garments) ?? 0) || whole(garments)! > 500 ? 'Count the garments, 1 to 500.' : !(whole(bags) ?? 0) || whole(bags)! > 100 ? 'Count the bags, 1 to 100.' : !(weight >= 0.01 && weight <= 2000) ? 'Weigh the bags and enter the weight.' : due && Date.parse(fromLocal(due)) < Date.now() ? 'Choose a ready time in the future.' : ''
  const send = async (e: FormEvent) => {
    e.preventDefault(); setChecked(true); if (wrong) return
    let id = ''
    if (await attempt(async () => { id = (await save<Order>('POST', '/orders/walk-in', { customerId: c.id, locationId: at!.id, services, garmentCount: whole(garments), bagCount: whole(bags), weightKg: weight, deliveryAddressId: to === 'here' ? null : to, dueAt: due ? fromLocal(due) : null, requestId })).id }, 'Order made.')) navigate(`/orders/${id}`, { replace: true })
  }
  return (
    <Page title="New order" back="/">
      <form noValidate onSubmit={send} className="space-y-5">
        <Card><div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate text-lg font-bold">{c.name}</p><p className="tnum text-ink-soft">{c.mobile}</p></div><Button look="quiet" className="-mr-3 min-h-10 px-3" onClick={change}>Change</Button></div></Card>
        {c.status !== 'Active' && <Notice tone={c.status === 'Blacklisted' ? 'red' : 'amber'}>{c.status}: {c.flagReason} Ask your manager before taking the order.</Notice>}
        {me && !me.locationId && <Select label="Store" value={place} onValue={setPlace} options={locations.filter((l) => l.status === 'Active').map((l) => ({ value: l.id, label: l.name }))} />}
        <fieldset><legend className="mb-2 text-sm font-semibold">Services</legend><div className="grid grid-cols-2 gap-2 md:grid-cols-3">{SERVICES.map((s) => { const on = services.includes(s); return <button key={s} type="button" role="checkbox" aria-checked={on} onClick={() => setServices(on ? services.filter((x) => x !== s) : [...services, s])} className={`min-h-12 rounded-xl border px-3 font-medium ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-strong bg-white'}`}>{s}</button> })}</div></fieldset>
        <Count label="Garments" value={garments} onValue={setGarments} max={500} />
        <Count label="Bags" value={bags} onValue={setBags} max={100} />
        <Input label="Total weight in kg" inputMode="decimal" placeholder="3.5" value={kg} onValue={(v) => setKg(v.replace(',', '.').replace(/[^\d.]/g, ''))} />
        <div><p className="mb-2 text-sm font-semibold">How does it go back?</p>
          <Choice label="How does it go back?" className="flex-col *:min-h-13 *:py-2 *:text-left" options={[{ value: 'here', label: `Customer collects at ${at ? name(at.id) : 'this store'}` }, ...homes.map((a) => ({ value: a.id, label: `Deliver to ${a.label.toLowerCase()}: ${a.line}, ${a.locality}` }))]} value={to} onValue={setTo} />
          <Button look="quiet" icon={Plus} className="mt-1 w-full" onClick={() => setAddress(true)}>Deliver to a new address</Button></div>
        <Input label="Ready by (optional)" type="datetime-local" min={toLocal(Date.now())} value={due} onValue={setDue} help="Only if you promised the customer a time." />
        {checked && wrong && <Notice tone="red">{wrong}</Notice>}
        <Button type="submit" className="w-full" busy={busy}>Make the order</Button>
      </form>
      {address && <AddressSheet customerId={c.id} onClose={() => setAddress(false)} onSaved={(a) => { if (a) setTo(a) }} />}
    </Page>
  )
}
