import { Pencil, Phone, Plus, UserPlus, Users } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Badge, Button, Card, Confirm, Empty, Fact, Input, Loading, Notice, Page, Row, Rows, Search, Select, Sheet, Tabs, TextArea, Tick, useFeedback, type Tone } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, usePlaces, useSettled } from '@/lib/data'
import { ago, dayTime, tel } from '@/lib/format'
import { fromLocal, fullMobile, mobileError, SERVICES, SOURCES, tenDigits, toLocal } from '@/lib/rules'
import type { Enquiry, List } from '@/lib/types'

const TONE: Record<Enquiry['status'], Tone> = { New: 'blue', 'Follow-up': 'amber', Converted: 'green', Closed: 'grey' }
const TEXT: Record<Enquiry['status'], string> = { New: 'New', 'Follow-up': 'Call again', Converted: 'Customer now', Closed: 'Closed' }
const isOpen = (e: Enquiry) => e.status === 'New' || e.status === 'Follow-up', late = (e: Enquiry) => !!e.nextFollowUpAt && Date.parse(e.nextFollowUpAt) < Date.now()
/** People who asked but have not ordered yet. Those who wait for a call come first. */
export function Enquiries() {
  const [text, setText] = useState(''), q = useSettled(text), [show, setShow] = useState<'open' | 'Converted' | 'Closed'>('open'), can = useCan(), url = (status: string) => `/enquiries?limit=200&q=${encodeURIComponent(q)}${status && `&status=${status}`}`
  const open = !q && show === 'open', a = useApi<List<Enquiry>>(url(q ? '' : open ? 'New' : show), 60), b = useApi<List<Enquiry>>(open ? url('Follow-up') : null, 60), rows = a.data && (!open || b.data) ? [...(open ? (b.data?.rows.toSorted((x, y) => (x.nextFollowUpAt ?? '').localeCompare(y.nextFollowUpAt ?? '')) ?? []) : []), ...a.data.rows] : undefined
  const sorted = open && rows ? [...rows.filter(late), ...rows.filter((e) => e.status === 'New'), ...rows.filter((e) => e.status !== 'New' && !late(e))] : rows
  return (
    <Page title="Enquiries" back="/more" foot={can('Enquiries', 'create') && <Button icon={Plus} to="/enquiries/new">Add enquiry</Button>}>
      <Search label="Name or mobile number" value={text} onValue={setText} />
      {!q && <Tabs label="Show" options={[{ value: 'open', label: 'To call' }, { value: 'Converted', label: 'Customers now' }, { value: 'Closed', label: 'Closed' }]} value={show} onValue={setShow} />}
      {!sorted ? <Loading error={a.error ?? b.error} retry={() => { void a.reload(); void b.reload() }} /> : sorted.length ? <Rows>{sorted.map((e) => <Row key={e.id} to={`/enquiries/${e.id}`} title={e.name} note={<><span className="block">{e.services.join(', ')}</span>{isOpen(e) && <span className={late(e) ? 'block font-semibold text-red-700' : 'block'}>{e.nextFollowUpAt ? `${late(e) ? 'Was to call' : 'Call'} ${dayTime(e.nextFollowUpAt)}` : e.status === 'New' ? `Asked ${ago(e.createdAt)}` : 'No time set'}</span>}</>} end={<Badge tone={TONE[e.status]}>{TEXT[e.status]}</Badge>} />)}</Rows> : <Empty icon={Users} title={q ? 'No enquiry found' : 'No enquiries here'}>{open ? 'Add everyone who asks about our services but does not order yet.' : undefined}</Empty>}
    </Page>
  )
}
export function EnquiryScreen() {
  const { id } = useParams(), { data: e, error, reload } = useApi<Enquiry>(`/enquiries/${id}`), can = useCan(), { cities } = usePlaces(), navigate = useNavigate(), { attempt } = useFeedback(), [sheet, setSheet] = useState<'call' | 'customer' | null>(null)
  if (!e) return <Page title="Enquiry" back="/enquiries"><Loading error={error} retry={reload} /></Page>
  const edit = can('Enquiries', 'edit') && e.status !== 'Converted'
  return (
    <Page title={e.name} back="/enquiries" action={<Badge tone={TONE[e.status]}>{TEXT[e.status]}</Badge>} foot={edit ? <><Button look="plain" icon={Phone} href={tel(e.mobile)}>Call</Button><Button onClick={() => setSheet('call')}>Note a call</Button></> : e.customerId && can('Customers') && <Button to={`/customers/${e.customerId}`}>Open the customer</Button>}>
      {isOpen(e) && e.nextFollowUpAt && <Notice tone={late(e) ? 'red' : 'amber'}>{late(e) ? 'The call was due' : 'Next call'} {dayTime(e.nextFollowUpAt)}.</Notice>}
      <Card title="Details" action={edit && <Button look="quiet" icon={Pencil} to={`/enquiries/${e.id}/edit`} className="-my-2 -mr-3 min-h-10 px-3">Change</Button>}><dl className="space-y-2">
        <Fact label="Mobile">{e.mobile}</Fact>{e.email && <Fact label="Email">{e.email}</Fact>}<Fact label="Asked about">{e.services.join(', ')}</Fact><Fact label="Area">{e.locality} {e.pin}</Fact>{cities.length > 1 && <Fact label="City">{cities.find((c) => c.id === e.cityId)?.name}</Fact>}<Fact label="Came by">{e.source}</Fact><Fact label="Asked">{dayTime(e.createdAt)}</Fact>
      </dl>{e.notes && <p className="mt-3 border-t pt-3 break-words">{e.notes}</p>}</Card>
      {edit && <Notice>If they ask for a price, give only a rough estimate and say that it is one. Never share the price list.</Notice>}
      {edit && <Button look="plain" icon={UserPlus} className="w-full" onClick={() => setSheet('customer')}>Make them a customer</Button>}
      <Card title="Calls">{e.followUps.length ? <ol className="space-y-3">{e.followUps.map((f, i) => <li key={i}><p className="break-words font-medium">{f.note}</p><p className="text-sm text-ink-mute">{ago(f.at)}, {f.by}{f.nextAt && `. Next call ${dayTime(f.nextAt)}`}</p></li>)}</ol> : <p className="text-ink-mute">Nobody has called yet.</p>}</Card>
      {sheet === 'call' && <Call e={e} onClose={() => setSheet(null)} />}
      {sheet === 'customer' && <Confirm title={`Make ${e.name} a customer?`} yes="Yes, add" onClose={() => setSheet(null)} run={() => attempt(async () => { const r = await save<Enquiry>('POST', `/enquiries/${e.id}/convert`); navigate(`/customers/${r.customerId}`, { replace: true }) }, 'They are a customer now. Complete the address before a delivery.')}>This makes no order yet. A customer with the same mobile number is used if there is one.</Confirm>}
    </Page>
  )
}
function Call({ e, onClose }: { e: Enquiry; onClose: () => void }) {
  const [note, setNote] = useState(''), [close, setClose] = useState(false), [at, setAt] = useState(toLocal(Date.now() + 86_400_000)), { attempt, busy } = useFeedback(), past = !close && !!at && Date.parse(fromLocal(at)) < Date.now()
  return (
    <Sheet title="Note a call" onClose={onClose}><div className="space-y-5">
      <TextArea label="What was said" rows={3} maxLength={1000} value={note} onValue={setNote} />
      <Tick label="Not interested any more" note="Closes the enquiry" checked={close} onValue={setClose} />
      {!close && <Input label="Call again" type="datetime-local" min={toLocal(Date.now())} value={at} onValue={setAt} error={past ? 'Choose a time in the future.' : ''} />}
      <Button className="w-full" busy={busy} disabled={!note.trim() || (!close && (!at || past))} onClick={async () => { if (await attempt(() => save('POST', `/enquiries/${e.id}/follow-ups`, { note: note.trim(), nextAt: close ? null : fromLocal(at), close }), close ? 'Enquiry closed.' : 'Call noted.')) onClose() }}>Save</Button>
    </div></Sheet>
  )
}

export function EnquiryForm() {
  const { id } = useParams(), { data: e, error, reload } = useApi<Enquiry>(id ? `/enquiries/${id}` : null), { loaded } = usePlaces()
  return (id && !e) || !loaded ? <Page title="Enquiry" back={id ? `/enquiries/${id}` : '/enquiries'}><Loading error={error} retry={reload} /></Page> : <Form key={e?.id} e={e} />
}
function Form({ e }: { e?: Enquiry }) {
  const { cities, here } = usePlaces(), navigate = useNavigate(), { attempt, busy } = useFeedback(), [checked, setChecked] = useState(false), [touched, setTouched] = useState(false)
  const [v, setV] = useState({ name: e?.name ?? '', mobile: tenDigits(e?.mobile ?? ''), email: e?.email ?? '', source: e?.source ?? 'Walk-in', cityId: e?.cityId ?? here?.cityId ?? (cities.length === 1 ? cities[0]!.id : ''), locality: e?.locality ?? '', pin: e?.pin ?? '', services: e?.services ?? [], notes: e?.notes ?? '' })
  const set = (p: Partial<typeof v>) => setV((o) => ({ ...o, ...p })), city = cities.find((c) => c.id === v.cityId), pinOk = /^[1-9]\d{5}$/.test(v.pin)
  const wrong = { name: v.name.trim() ? '' : 'Enter the name.', mobile: mobileError(v.mobile), email: !v.email.trim() || /^\S+@\S+\.\S+$/.test(v.email.trim()) ? '' : 'Enter a full email address, or leave it empty.', city: v.cityId ? '' : 'Choose the city.', locality: v.locality.trim() ? '' : 'Enter the area.', pin: pinOk ? '' : 'Enter a 6-digit PIN code.', services: v.services.length ? '' : 'Choose at least one service.' }
  useEffect(() => { if (checked) document.querySelector<HTMLElement>('[aria-invalid=true]')?.focus() }, [checked])
  const send = async (f: FormEvent) => {
    f.preventDefault(); setChecked(false); setTimeout(() => setChecked(true)); if (Object.values(wrong).some(Boolean)) return
    let id = ''
    if (await attempt(async () => { id = (await save<Enquiry>(e ? 'PUT' : 'POST', `/enquiries${e ? `/${e.id}` : ''}`, { ...v, name: v.name.trim(), mobile: fullMobile(v.mobile), email: v.email.trim(), locality: v.locality.trim(), notes: v.notes.trim() })).id }, e ? 'Saved.' : 'Enquiry added.')) navigate(`/enquiries/${id}`, { replace: true })
  }
  const show = (k: keyof typeof wrong) => (checked ? wrong[k] : '')
  return (
    <Page title={e ? 'Change enquiry' : 'New enquiry'} back={e ? `/enquiries/${e.id}` : '/enquiries'}>
      <form noValidate onSubmit={send} className="space-y-5">
        <Input label="Full name" maxLength={120} autoCapitalize="words" value={v.name} onValue={(name) => set({ name })} error={show('name')} />
        <Input label="Mobile number" prefix="+91" type="tel" inputMode="tel" value={v.mobile} onValue={(m) => set({ mobile: tenDigits(m) })} onBlur={() => { if (v.mobile) setTouched(true) }} error={checked || touched ? wrong.mobile : ''} />
        <fieldset><legend className="mb-2 text-sm font-semibold">Asked about</legend><div className="grid grid-cols-2 gap-2 md:grid-cols-3">{SERVICES.map((s) => { const on = v.services.includes(s); return <button key={s} type="button" role="checkbox" aria-checked={on} onClick={() => set({ services: on ? v.services.filter((x) => x !== s) : [...v.services, s] })} className={`min-h-12 rounded-xl border px-3 font-medium ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line-strong bg-white'}`}>{s}</button> })}</div>{show('services') && <p role="alert" className="mt-1.5 text-sm text-red-700">{wrong.services}</p>}</fieldset>
        {cities.length > 1 && <Select label="City" value={v.cityId} onValue={(cityId) => set({ cityId })} options={cities.map((c) => ({ value: c.id, label: c.name }))} error={show('city')} />}
        <Input label="Area" maxLength={120} value={v.locality} onValue={(locality) => set({ locality })} error={show('locality')} />
        <Input label="PIN code" inputMode="numeric" value={v.pin} onValue={(p) => set({ pin: p.replace(/\D/g, '').slice(0, 6) })} error={show('pin')} help={pinOk && city && !city.pins.includes(v.pin) ? `We do not pick up or deliver at this PIN in ${city.name}. They can come to a store.` : undefined} />
        <Select label="How they reached us" value={v.source} onValue={(s) => set({ source: (s || 'Walk-in') as Enquiry['source'] })} options={SOURCES} />
        <Input label="Email (optional)" type="email" inputMode="email" autoCapitalize="none" value={v.email} onValue={(email) => set({ email })} error={show('email')} />
        <TextArea label="Note (optional)" rows={2} maxLength={2000} value={v.notes} onValue={(notes) => set({ notes })} />
        <Button type="submit" className="w-full" busy={busy}>{e ? 'Save' : 'Add enquiry'}</Button>
      </form>
    </Page>
  )
}
