import { Camera, ClipboardCheck, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Photos, shrink } from '@/components/Photo'
import { Badge, Button, Choice, Empty, Input, Loading, Notice, Page, Row, Rows, Select, Sheet, TextArea, useFeedback } from '@/components/ui'
import { call, refresh, save, useApi } from '@/lib/api'
import { useCan, useMe } from '@/lib/data'
import { ago, plural } from '@/lib/format'
import { CARE, COLOURS, CONDITIONS, GARMENTS, SERVICES, what, whole } from '@/lib/rules'
import type { Garment, GarmentFull, List, Order } from '@/lib/types'
import { OrderRow } from './Orders'
import { Count } from './WalkIn'

export function InspectList() {
  const { data: me } = useMe(), { data, error, reload } = useApi<List<Order>>('/orders?stage=Inspection&limit=200', 60), list = data?.rows.filter((o) => !me?.locationId || o.hubId === me.locationId).toReversed()
  return <Page title="Inspection" back="/">{!list ? <Loading error={error} retry={reload} /> : list.length ? <Rows>{list.map((o) => <OrderRow key={o.id} o={o} to={`/inspect/${o.id}`} note={`${plural(o.garmentCount, 'garment')}, since ${ago(o.createdAt)}`} />)}</Rows> : <Empty icon={ClipboardCheck} title="Nothing to inspect">Orders come here when the Hub has received their bags.</Empty>}</Page>
}
export function InspectOrder() {
  const { id } = useParams(), { data: o, error, reload } = useApi<Order>(`/orders/${id}`), { data: list } = useApi<Garment[]>(`/orders/${id}/garments`), can = useCan(), [recount, setRecount] = useState(false)
  if (!o || !list) return <Page title="Inspection" back="/inspect"><Loading error={error} retry={reload} /></Page>
  const live = list.filter((g) => g.stage !== 'Held'), done = live.filter((g) => g.inspected).length, next = live.find((g) => !g.inspected), open = o.stage === 'Inspection'
  return (
    <Page title={o.code} back="/inspect" foot={open && (next ? can('Garments', 'edit') && <Button to={`/garments/${next.id}/inspect`}>Inspect garment {next.number}</Button> : can('Quotations', 'create') ? <Button to={`/orders/${o.id}/quotation`}>Make quotation</Button> : <Button look="plain" to="/inspect">Next order</Button>)}>
      <div><p className="text-lg font-bold">{o.customer.name}</p><p className="text-ink-soft">{o.services.join(', ')}, {o.weightKg} kg in {plural(o.bagCount, 'bag')}</p></div>
      <div><div role="progressbar" aria-label="Inspected" aria-valuenow={done} aria-valuemax={live.length} className="h-3 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${live.length ? (done / live.length) * 100 : 0}%` }} /></div><p className="tnum mt-1.5 text-sm text-ink-soft">{done} of {live.length} inspected</p></div>
      {open && !next && !can('Quotations', 'create') && <Notice tone="green">All done. The store makes the quotation now.</Notice>}
      <Rows>{list.map((g) => <Row key={g.id} title={what(g)} note={g.stage === 'Held' ? `On hold: ${g.holdReason}` : g.inspected ? `${g.service}. ${g.condition}` : g.service} to={g.stage === 'Held' || !open || !can('Garments', 'edit') ? `/garments/${g.id}` : `/garments/${g.id}/inspect`} end={<Badge tone={g.stage === 'Held' ? 'red' : g.inspected ? 'green' : 'grey'}>{g.stage === 'Held' ? 'On hold' : g.inspected ? 'Done' : 'To do'}</Badge>} />)}</Rows>
      {open && can('Garments', 'edit') && <Button look="quiet" className="w-full" onClick={() => setRecount(true)}>There are more or fewer garments</Button>}
      {recount && <Recount o={o} now={list.length} onClose={() => setRecount(false)} />}
    </Page>
  )
}
function Recount({ o, now, onClose }: { o: Order; now: number; onClose: () => void }) {
  const [n, setN] = useState(String(now)), { attempt, busy } = useFeedback()
  return <Sheet title="Correct the count" onClose={onClose}><div className="space-y-5"><Count label="Garments in this order" value={n} onValue={setN} max={500} /><p className="text-sm text-ink-mute">A quotation that was already made has to be made again.</p><Button className="w-full" busy={busy} disabled={!whole(n) || whole(n) === now} onClick={async () => { if (await attempt(() => save('PUT', `/orders/${o.id}/garment-count`, { garmentCount: whole(n) }), 'Count corrected.')) onClose() }}>Save</Button></div></Sheet>
}

export function InspectGarment() {
  const { id } = useParams(), { data: g, error, reload } = useApi<GarmentFull>(`/garments/${id}`), { data: o } = useApi<Order>(g ? `/orders/${g.orderId}` : null)
  if (!g || !o) return <Page title="Inspect" back="/inspect"><Loading error={error} retry={reload} /></Page>
  return <Form key={g.id} g={g} o={o} />
}
/** A photo that was sent already is not sent twice when the rest failed. */
const sent = new WeakSet<Blob>()
function Form({ g, o }: { g: GarmentFull; o: Order }) {
  const navigate = useNavigate(), { attempt, busy } = useFeedback(), [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([]), [checked, setChecked] = useState(false)
  const [v, setV] = useState({ type: g.inspected ? g.type : '', colour: g.colour === 'Unspecified' ? '' : g.colour, service: g.service, weightKg: g.inspected ? String(g.weightKg) : '', condition: g.condition, careRestriction: g.careRestriction })
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p })), kg = Number(v.weightKg)
  const add = async (files: File[]) => { const list = await Promise.all(files.map(shrink)); setPhotos((p) => [...p, ...list.map((blob) => ({ blob, url: URL.createObjectURL(blob) }))]) }
  const wrong = !g.photos.length && !photos.length ? 'Take at least one photo of the garment.' : !v.type ? 'Choose what it is.' : !v.colour.trim() ? 'Enter the colour.' : !(kg >= 0.01 && kg <= 2000) ? 'Weigh the garment and enter the weight.' : !v.condition.trim() ? 'Note the condition.' : ''
  const back = `/inspect/${g.orderId}`
  const send = async (e: FormEvent) => {
    e.preventDefault(); setChecked(true); if (wrong) return
    let next: string | undefined
    const ok = await attempt(async () => {
      try {
        for (const p of photos) if (!sent.has(p.blob)) { await call('POST', `/garments/${g.id}/photos`, p.blob); sent.add(p.blob) }
        await call('POST', `/garments/${g.id}/inspect`, { ...v, colour: v.colour.trim(), condition: v.condition.trim(), weightKg: kg })
        next = (await call<Garment[]>('GET', `/orders/${g.orderId}/garments`)).find((x) => !x.inspected && x.stage !== 'Held')?.id
      } finally { refresh() }
    }, `Garment ${g.number} saved.`)
    if (ok) navigate(next && !g.inspected ? `/garments/${next}/inspect` : back, { replace: true })
  }
  if (g.stage !== 'Inspection' || o.stage !== 'Inspection') return <Page title={`Garment ${g.number}`} back={back}><Empty icon={ClipboardCheck} title="Not waiting for inspection" action={<Button to={`/garments/${g.id}`}>Open the garment</Button>} /></Page>
  return (
    <Page title={`Garment ${g.number} of ${o.garmentCount}`} back={back}>
      <form noValidate onSubmit={send} className="space-y-6">
        <div><p className="mb-2 text-sm font-semibold">Photos</p><div className="flex flex-wrap gap-2">
          <label className="flex size-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-brand-300 bg-white text-sm font-semibold text-brand-600 focus-within:outline-2 focus-within:outline-brand-500 active:bg-brand-50"><Camera className="size-6" aria-hidden />Take photo<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = '' }} /></label>
          {photos.map((p, i) => <span key={p.url} className="relative"><img src={p.url} alt={`New photo ${i + 1}`} className="size-24 rounded-xl object-cover" />{!sent.has(p.blob) && <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((x) => x !== p))} className="absolute -top-2 -right-2 grid size-8 place-items-center rounded-full bg-ink text-white"><X className="size-4" aria-hidden /></button>}</span>)}
          {g.photos.length > 0 && <Photos g={g} />}
        </div><p className="mt-2 text-sm text-ink-mute">The whole garment, then every stain or tear up close.</p></div>
        <div><p className="mb-2 text-sm font-semibold">What is it?</p><Choice label="What is it?" className="flex-wrap" options={GARMENTS.map((x) => ({ value: x, label: x }))} value={v.type} onValue={(type) => set({ type })} /></div>
        <div className="space-y-2"><Input label="Colour" value={v.colour} maxLength={60} onValue={(colour) => set({ colour })} /><Choice label="Common colours" className="scroll-none -mx-5 overflow-x-auto px-5 pb-1" options={COLOURS.map((x) => ({ value: x, label: x }))} value={v.colour} onValue={(colour) => set({ colour })} /></div>
        <Select label="Service" value={v.service} onValue={(service) => set({ service: service || v.service })} options={[...o.services, ...SERVICES.filter((s) => !o.services.includes(s)).map((s) => ({ value: s, label: `${s} (not asked for)` }))]} />
        <Input label="Weight in kg" inputMode="decimal" placeholder="0.35" value={v.weightKg} onValue={(w) => set({ weightKg: w.replace(',', '.').replace(/[^\d.]/g, '') })} />
        <div className="space-y-2"><TextArea label="Condition" rows={2} maxLength={1000} value={v.condition} onValue={(condition) => set({ condition })} /><div className="flex flex-wrap gap-2">{CONDITIONS.map((c) => <button key={c} type="button" onClick={() => set({ condition: c === CONDITIONS[0] || v.condition === CONDITIONS[0] || !v.condition.trim() ? c : v.condition.includes(c) ? v.condition : `${v.condition.trim().replace(/[.,]$/, '')}, ${c.toLowerCase()}` })} className="min-h-10 rounded-full border border-line-strong bg-white px-3.5 text-sm font-medium active:bg-canvas">{c}</button>)}</div></div>
        <Select label="Care label" empty="Nothing special" value={v.careRestriction} onValue={(careRestriction) => set({ careRestriction })} options={CARE} help="It decides which wash programmes are offered." />
        {checked && wrong && <Notice tone="red">{wrong}</Notice>}
        <Button type="submit" className="w-full" busy={busy}>{busy ? 'Saving…' : g.inspected ? 'Save' : 'Save and next'}</Button>
      </form>
    </Page>
  )
}
