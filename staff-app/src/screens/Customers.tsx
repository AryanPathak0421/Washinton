import { MapPin, Pencil, Phone, Plus, ShoppingBag, UserPlus, Users } from 'lucide-react'
import { AddressMap, type Point } from '@shared/maps'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, Choice, Confirm, Empty, Fact, Input, Loading, Notice, Page, Row, Rows, Search, Select, Sheet, TextArea, Tick, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, usePlaces, useSettled } from '@/lib/data'
import { inr, tel } from '@/lib/format'
import { fullMobile, mobileError, tenDigits } from '@/lib/rules'
import type { Address, Customer, List, Order } from '@/lib/types'
import { OrderRow } from './Orders'

const Flag = ({ c }: { c: Customer }) => (c.status === 'Active' ? c.type === 'B2B' ? <Badge tone="grey">Business</Badge> : null : <Badge tone={c.status === 'Blacklisted' ? 'red' : 'amber'}>{c.status}</Badge>)
/** Finds a customer by name, number or code. Also used inside the new order. */
export function CustomerSearch({ onPick, addTo }: { onPick: (c: Customer) => void; addTo: string }) {
  const [text, setText] = useState(''), q = useSettled(text), { data, error, reload } = useApi<List<Customer>>(`/customers?limit=30&q=${encodeURIComponent(q)}`), can = useCan(), digits = tenDigits(q)
  const add = `${addTo}${/^[+\d\s-]{6,}$/.test(q) ? `${addTo.includes('?') ? '&' : '?'}mobile=${digits}` : ''}`
  return (
    <>
      <Search label="Name or mobile number" value={text} onValue={setText} />
      {!data ? <Loading error={error} retry={reload} /> : data.rows.length ? <Rows>{data.rows.map((c) => <Row key={c.id} title={c.name} note={<span className="tnum">{c.mobile}</span>} end={<Flag c={c} />} onClick={() => onPick(c)} />)}</Rows> : <Empty icon={Users} title="No customer found" action={can('Customers', 'create') && <Button icon={UserPlus} to={add}>Add a new customer</Button>}>{q && `Nobody matches “${q}”.`}</Empty>}
    </>
  )
}
export function Customers({ tab }: { tab: boolean }) {
  const navigate = useNavigate(), can = useCan()
  return <Page title="Customers" back={tab ? undefined : '/more'} action={can('Customers', 'create') && <Button look="quiet" icon={UserPlus} to="/customers/new" className="-mr-3 px-3">Add</Button>}><CustomerSearch onPick={(c) => navigate(`/customers/${c.id}`)} addTo="/customers/new" /></Page>
}

export function CustomerScreen() {
  const { id } = useParams(), { data: c, error, reload } = useApi<Customer>(`/customers/${id}`), can = useCan(), { cities } = usePlaces(), { data: orders } = useApi<List<Order>>(can('Orders') ? `/orders?customerId=${id}&limit=20` : null), [edit, setEdit] = useState<Address | 'new' | null>(null), [topUp, setTopUp] = useState(false)
  if (!c) return <Page title="Customer" back="/customers"><Loading error={error} retry={reload} /></Page>
  return (
    <Page title={c.name} back="/customers" action={<Flag c={c} />} foot={can('Orders', 'create') && <><Button look="plain" icon={Phone} href={tel(c.mobile)}>Call</Button><Button icon={ShoppingBag} to={`/walk-in?customer=${c.id}`}>New order</Button></>}>
      {c.flagReason && <Notice tone={c.status === 'Blacklisted' ? 'red' : 'amber'}>{c.status}: {c.flagReason}</Notice>}
      <Card title="Details" action={can('Customers', 'edit') && <Button look="quiet" icon={Pencil} to={`/customers/${c.id}/edit`} className="-my-2 -mr-3 min-h-10 px-3">Change</Button>}><dl className="space-y-2">
        <Fact label="Mobile">{c.mobile}</Fact>{c.altMobile && <Fact label="Other mobile">{c.altMobile}</Fact>}{c.email && <Fact label="Email">{c.email}</Fact>}{c.b2b && <Fact label="Contact person">{c.b2b.contactPerson}</Fact>}{c.b2b?.gstin && <Fact label="GSTIN">{c.b2b.gstin}</Fact>}
        <Fact label="WhatsApp messages">{c.whatsappConsent ? 'Agreed' : 'Not agreed'}</Fact><Fact label="Customer number">{c.code}</Fact>
      </dl></Card>
      {c.type === 'Retail' && can('Billing') && <Card><div className="flex items-center justify-between gap-3"><div><p className="text-ink-mute">Prepaid balance</p><p className="tnum text-2xl font-bold">{inr(c.prepaidBalance)}</p></div>{can('Billing', 'create') && <Button look="plain" onClick={() => setTopUp(true)}>Add money</Button>}</div></Card>}
      <section><div className="mb-2 flex items-center justify-between"><h2 className="font-bold">Addresses</h2>{can('Customers', 'edit') && <Button look="quiet" icon={Plus} className="-mr-3 min-h-10 px-3" onClick={() => setEdit('new')}>Add</Button>}</div>
        {c.addresses.length ? <Rows>{c.addresses.map((a) => <Row key={a.id} icon={MapPin} title={<>{a.label}{a.isDefault && <span className="ml-2 align-middle"><Badge tone="blue">Main</Badge></span>}</>} note={`${a.line}, ${a.locality} ${a.pin}${cities.some((x) => x.id === a.cityId) ? '' : ' (another city)'}`} onClick={can('Customers', 'edit') ? () => setEdit(a) : undefined} />)}</Rows> : <p className="text-ink-soft">None yet. Only home delivery needs one.</p>}</section>
      {!!orders?.rows.length && <section><h2 className="mb-2 font-bold">Orders</h2><Rows>{orders.rows.map((o) => <OrderRow key={o.id} o={o} />)}</Rows></section>}
      {edit && <AddressSheet customerId={c.id} a={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      {topUp && <TopUp c={c} onClose={() => setTopUp(false)} />}
    </Page>
  )
}
function TopUp({ c, onClose }: { c: Customer; onClose: () => void }) {
  const [value, setValue] = useState(''), [method, setMethod] = useState('Cash'), [ref, setRef] = useState(''), [requestId] = useState(() => crypto.randomUUID()), { attempt, busy } = useFeedback(), ok = /^\d+(\.\d{1,2})?$/.test(value) && Number(value) > 0 && (method === 'Cash' || !!ref.trim())
  return (
    <Sheet title="Add prepaid money" onClose={onClose}><div className="space-y-5">
      <Input label="Amount" prefix="₹" inputMode="decimal" value={value} onValue={setValue} />
      <Choice label="Paid by" className="flex-wrap" options={['Cash', 'UPI', 'Card'].map((m) => ({ value: m, label: m }))} value={method} onValue={setMethod} />
      {method !== 'Cash' && <Input label="Transaction reference" value={ref} onValue={setRef} />}
      <Button className="w-full" busy={busy} disabled={!ok} onClick={async () => { if (await attempt(() => save('POST', `/customers/${c.id}/top-ups`, { amount: Number(value), method, ref: ref.trim(), requestId }), 'Added to the balance.')) onClose() }}>I have received {ok ? inr(Number(value)) : 'it'}</Button>
    </div></Sheet>
  )
}
const LABELS = ['Home', 'Office', 'Gym', 'Other']
export function AddressSheet({ customerId, a, onClose, onSaved }: { customerId: string; a?: Address; onClose: () => void; onSaved?: (id: string) => void }) {
  const { cities, here } = usePlaces(), [v, setV] = useState({ label: a?.label ?? 'Home', line: a?.line ?? '', locality: a?.locality ?? '', pin: a?.pin ?? '', cityId: a?.cityId ?? here?.cityId ?? '', isDefault: a?.isDefault ?? false }), [point, setPoint] = useState<Point | null>(null), [checked, setChecked] = useState(false), [remove, setRemove] = useState(false), { attempt, say, busy } = useFeedback()
  const set = (p: Partial<typeof v>) => setV((o) => ({ ...o, ...p })), pinOk = /^[1-9]\d{5}$/.test(v.pin), bad = !v.line.trim() || !v.locality.trim() || !pinOk || !v.cityId, city = cities.find((c) => c.id === v.cityId)
  const send = async (e: FormEvent) => {
    e.preventDefault(); setChecked(true); if (bad) return
    let id = a?.id ?? ''
    if (await attempt(async () => { const c = await save<Customer>(a ? 'PUT' : 'POST', `/customers/${customerId}/addresses${a ? `/${a.id}` : ''}`, { ...v, ...point }); id ||= c.addresses.find((x) => x.line === v.line.trim() && x.pin === v.pin)?.id ?? '' }, 'Address saved.')) { onSaved?.(id); onClose() }
  }
  if (remove) return <Confirm title="Remove this address?" yes="Remove" danger onClose={() => setRemove(false)} run={async () => { const ok = await attempt(() => save('DELETE', `/customers/${customerId}/addresses/${a!.id}`), 'Address removed.'); if (ok) onClose(); return ok }}>{a!.line}, {a!.locality}</Confirm>
  return (
    <Sheet title={a ? 'Change address' : 'New address'} onClose={onClose}><form noValidate onSubmit={send} className="space-y-5">
      <Choice label="Kind" className="flex-wrap" options={LABELS.map((l) => ({ value: l, label: l }))} value={v.label} onValue={(label) => set({ label })} />
      <AddressMap v={v} old={a} point={point} onPoint={setPoint} onWritten={set} say={(t) => say(t, true)} input="mt-1.5 h-12 w-full rounded-xl border border-line-strong bg-white px-3.5 text-base font-normal focus:border-brand-500 focus:outline-2 focus:outline-offset-0 focus:outline-brand-200" button="min-h-12 rounded-xl border border-line-strong bg-white px-4 font-semibold active:bg-canvas disabled:opacity-50" />
      <TextArea label="House, street and landmark" rows={2} maxLength={300} value={v.line} onValue={(line) => set({ line })} error={checked && !v.line.trim() ? 'Enter the address.' : ''} />
      <Input label="Area" value={v.locality} maxLength={120} onValue={(locality) => set({ locality })} error={checked && !v.locality.trim() ? 'Enter the area.' : ''} />
      <Input label="PIN code" inputMode="numeric" value={v.pin} onValue={(p) => set({ pin: p.replace(/\D/g, '').slice(0, 6) })} error={checked && !pinOk ? 'Enter a 6-digit PIN code.' : ''} help={pinOk && city && !city.pins.includes(v.pin) ? `We do not pick up or deliver at this PIN in ${city.name}. The address can still be saved.` : undefined} />
      {cities.length > 1 && <Select label="City" value={v.cityId} onValue={(cityId) => set({ cityId })} options={cities.map((c) => ({ value: c.id, label: c.name }))} />}
      <Tick label="Main address" checked={v.isDefault} onValue={(isDefault) => set({ isDefault })} />
      <Button type="submit" className="w-full" busy={busy}>Save address</Button>
      {a && !a.isDefault && <Button look="danger" className="w-full" onClick={() => setRemove(true)}>Remove address</Button>}
    </form></Sheet>
  )
}

/** New, or changed. `?for=walk-in` goes back to the order that was being written. */
export function CustomerForm() {
  const { id } = useParams(), { data: c, error, reload } = useApi<Customer>(id ? `/customers/${id}` : null)
  return id && !c ? <Page title="Change customer" back={`/customers/${id}`}><Loading error={error} retry={reload} /></Page> : <Form key={c?.id} c={c} />
}
function Form({ c }: { c?: Customer }) {
  const [q] = useSearchParams(), walkIn = q.get('for') === 'walk-in', navigate = useNavigate(), { attempt, busy } = useFeedback(), [checked, setChecked] = useState(false), [touched, setTouched] = useState(false)
  const [v, setV] = useState({ type: c?.type ?? 'Retail', name: c?.name ?? '', mobile: tenDigits(c?.mobile ?? q.get('mobile') ?? ''), altMobile: tenDigits(c?.altMobile ?? ''), email: c?.email ?? '', whatsappConsent: c?.whatsappConsent ?? false, contactPerson: c?.b2b?.contactPerson ?? '', gstin: c?.b2b?.gstin ?? '' })
  const set = (p: Partial<typeof v>) => setV((o) => ({ ...o, ...p })), business = v.type === 'B2B'
  const wrong = { name: v.name.trim() ? '' : business ? 'Enter the business name.' : 'Enter the name.', mobile: mobileError(v.mobile), altMobile: v.altMobile ? mobileError(v.altMobile) : '', email: !v.email.trim() || /^\S+@\S+\.\S+$/.test(v.email.trim()) ? '' : 'Enter a full email address, or leave it empty.', contactPerson: business && !v.contactPerson.trim() ? 'Enter the contact person.' : '' }
  useEffect(() => { if (checked) document.querySelector<HTMLElement>('[aria-invalid=true]')?.focus() }, [checked])
  const send = async (e: FormEvent) => {
    e.preventDefault(); setChecked(false); setTimeout(() => setChecked(true)); if (Object.values(wrong).some(Boolean)) return
    let saved = ''
    const body = { name: v.name.trim(), type: v.type, mobile: fullMobile(v.mobile), altMobile: v.altMobile && fullMobile(v.altMobile), email: v.email.trim(), source: c?.source ?? 'Store Panel', whatsappConsent: v.whatsappConsent, ...(business && { b2b: { contactPerson: v.contactPerson.trim(), gstin: v.gstin.trim() } }) }
    if (await attempt(async () => { saved = (await save<Customer>(c ? 'PUT' : 'POST', `/customers${c ? `/${c.id}` : ''}`, body)).id }, c ? 'Saved.' : 'Customer added.')) navigate(walkIn ? `/walk-in?customer=${saved}` : `/customers/${saved}`, { replace: true })
  }
  const show = (k: keyof typeof wrong) => (checked ? wrong[k] : '')
  return (
    <Page title={c ? 'Change customer' : 'New customer'} back={c ? `/customers/${c.id}` : walkIn ? '/walk-in' : '/customers'}>
      <form noValidate onSubmit={send} className="space-y-5">
        {!c && <Choice label="Kind of customer" options={[{ value: 'Retail', label: 'Person' }, { value: 'B2B', label: 'Business' }]} value={v.type} onValue={(type) => set({ type: type as Customer['type'] })} />}
        <Input label="Mobile number" prefix="+91" type="tel" inputMode="tel" value={v.mobile} onValue={(m) => set({ mobile: tenDigits(m) })} onBlur={() => { if (v.mobile) setTouched(true) }} error={checked || touched ? wrong.mobile : ''} />
        <Input label={business ? 'Business name' : 'Full name'} maxLength={120} autoCapitalize="words" value={v.name} onValue={(name) => set({ name })} error={show('name')} />
        {business && <><Input label="Contact person" maxLength={120} autoCapitalize="words" value={v.contactPerson} onValue={(contactPerson) => set({ contactPerson })} error={show('contactPerson')} /><Input label="GSTIN (optional)" maxLength={15} autoCapitalize="characters" value={v.gstin} onValue={(g) => set({ gstin: g.toUpperCase().replace(/\s/g, '') })} /></>}
        <Input label="Another mobile (optional)" prefix="+91" type="tel" inputMode="tel" value={v.altMobile} onValue={(m) => set({ altMobile: tenDigits(m) })} error={show('altMobile')} />
        <Input label="Email (optional)" type="email" inputMode="email" autoCapitalize="none" value={v.email} onValue={(email) => set({ email })} error={show('email')} />
        <Tick label="Wants messages on WhatsApp" note="Ask first. Quotations and order updates go there." checked={v.whatsappConsent} onValue={(whatsappConsent) => set({ whatsappConsent })} />
        <Button type="submit" className="w-full" busy={busy}>{c ? 'Save' : walkIn ? 'Add and continue the order' : 'Add customer'}</Button>
      </form>
    </Page>
  )
}
