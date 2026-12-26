import { LocateFixed, MapPin, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Badge, Button, Choice, Empty, Input, Loading, Notice, Page, Row, Rows, Sheet, Tick, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import type { About, Address, Me } from '@/lib/types'

export function Addresses() {
  const { data: me, error, reload } = useApi<Me>('/customer/me')
  return (
    <Page title="My addresses" back="/account" foot={<Button icon={Plus} to="/account/addresses/new">Add an address</Button>}>
      {!me ? <Loading error={error} retry={reload} /> : !me.addresses.length ? <Empty icon={MapPin} title="No address yet">Add one, so we know where to collect your clothes.</Empty> : <Rows>{me.addresses.map((a) => <Row key={a.id} icon={MapPin} title={<>{a.label} {a.isDefault && <Badge tone="grey">Default</Badge>}</>} note={`${a.line}, ${a.locality} ${a.pin}`} to={`/account/addresses/${a.id}`} />)}</Rows>}
    </Page>
  )
}
export function AddressForm() {
  const { id } = useParams(), { data: me, error, reload } = useApi<Me>('/customer/me'), { data: about } = useApi<About>('/customer/about'), old = me?.addresses.find((a) => a.id === id)
  if (!me || !about) return <Page title="Address" back="/account/addresses"><Loading error={error} retry={reload} /></Page>
  if (id && !old) return <Page title="Address" back="/account/addresses"><Empty icon={MapPin} title="This address was removed" action={<Link to="/account/addresses" className="font-semibold text-brand-600">See my addresses</Link>} /></Page>
  return <Form key={id ?? 'new'} old={old} about={about} first={!me.addresses.length} />
}
const LABELS: Address['label'][] = ['Home', 'Office', 'Gym', 'Other']
function Form({ old, about, first }: { old?: Address; about: About; first: boolean }) {
  const [v, setV] = useState({ label: old?.label ?? 'Home', line: old?.line ?? '', locality: old?.locality ?? '', pin: old?.pin ?? '', isDefault: old?.isDefault ?? first }), [point, setPoint] = useState<{ lat: number; lng: number } | null>(null), [finding, setFinding] = useState(false), [remove, setRemove] = useState(false)
  const { attempt, say, busy } = useFeedback(), navigate = useNavigate(), set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }))
  const full = /^\d{6}$/.test(v.pin), city = about.cities.find((c) => c.pins.includes(v.pin)), leave = () => ((window.history.state as { idx?: number } | null)?.idx ? navigate(-1) : navigate('/account/addresses', { replace: true }))
  const locate = () => {
    if (!navigator.geolocation) return say('This phone cannot share its location.', true)
    setFinding(true)
    navigator.geolocation.getCurrentPosition((p) => { setFinding(false); setPoint({ lat: p.coords.latitude, lng: p.coords.longitude }) }, () => { setFinding(false); say('We could not get your location. The written address is enough.', true) }, { enableHighAccuracy: true, timeout: 15_000 })
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { ...v, line: v.line.trim(), locality: v.locality.trim(), cityId: city!.id, ...point }
    if (await attempt(() => save(old ? 'PUT' : 'POST', `/customer/addresses${old ? `/${old.id}` : ''}`, body), 'Address saved.')) leave()
  }
  return (
    <Page title={old ? 'Edit address' : 'Add an address'} back="/account/addresses">
      <form onSubmit={submit} className="space-y-5">
        <Choice label="Kind of address" className="flex-wrap" options={LABELS.map((l) => ({ value: l, label: l }))} value={v.label} onValue={(label) => set({ label })} />
        <Input label="PIN code" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={v.pin} onValue={(x) => set({ pin: x.replace(/\D/g, '') })} help={city ? `We serve ${city.name}.` : undefined} error={full && !city ? `We do not serve this PIN code yet. We are in ${about.cities.map((c) => c.name).join(', ')}.` : undefined} />
        <Input label="House, building and street" autoComplete="street-address" maxLength={300} value={v.line} onValue={(line) => set({ line })} />
        <Input label="Area or locality" autoComplete="address-level3" maxLength={120} value={v.locality} onValue={(locality) => set({ locality })} />
        {point || (old?.lat != null && old.line === v.line.trim() && old.pin === v.pin) ? <Notice tone="green" action={<button type="button" onClick={locate} className="font-semibold underline">Use where I am now</button>}>The rider can find the exact place on the map.</Notice> : <Button look="plain" icon={LocateFixed} className="w-full" busy={finding} onClick={locate}>{finding ? 'Finding you…' : 'I am here now, save the map location'}</Button>}
        {!(old?.isDefault || first) && <Tick checked={v.isDefault} onValue={(isDefault) => set({ isDefault })} label="Make this my default address" />}
        <Button type="submit" className="w-full" busy={busy} disabled={!city || !v.line.trim() || !v.locality.trim()}>Save address</Button>
        {old?.isDefault && <p className="text-center text-sm text-ink-mute">This is your default address. To remove it, make another one the default first.</p>}
        {old && !old.isDefault && <Button look="quiet" className="w-full !text-red-700" onClick={() => setRemove(true)}>Remove this address</Button>}
      </form>
      {remove && <Sheet title={`Remove ${old!.label}?`} onClose={() => setRemove(false)}><p className="mb-5 text-ink-soft">{old!.line}, {old!.locality}. Your past orders stay as they are.</p><div className="flex gap-3 *:flex-1"><Button look="plain" onClick={() => setRemove(false)}>Keep it</Button><Button look="danger" busy={busy} onClick={async () => { if (await attempt(() => save('DELETE', `/customer/addresses/${old!.id}`), 'Address removed.')) leave(); else setRemove(false) }}>Remove</Button></div></Sheet>}
    </Page>
  )
}
