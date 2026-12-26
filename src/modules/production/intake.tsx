import { Camera, Plus, Printer } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { DataTable } from '@/components/data/DataTable'
import { EntityForm, FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, OrderLink, Stepper, TwoLine } from '@/components/domain/domain'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { Button, Card, DescriptionList, EmptyState, Field, Input, Notice } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { isRiderOnly, useCan, useCollection, useCurrentEmployee, useLookup, usePlaceName, useRecord, useScope, useScoped, useStages } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { NotFound } from '@/pages/NotFound'
import { holdGarment, inspectGarment, releaseHold } from '@/services/customers.service'
import { isFloorStage, cancelTransfer, createTransfer, issueQr, markArrived, receiveTransfer, reprintQr, sendTransfer, stageLabel } from '@/services/production.service'
import type { Garment, Transfer } from '@/types'
import { GarmentPhotos, shrink } from '@/components/domain/photos'
import { ago, dateTime, fromLocalInput, kg, toLocalInput } from '@/utils/format'
import { GARMENT_OPTIONS, SERVICE_OPTIONS } from '@/utils/catalogue'

/* ---------- Transfers ---------- */
/** Riders see only the transfers they carry. */
function useTransfers() {
  const rows = useScoped('transfers'), me = useCurrentEmployee()
  return isRiderOnly(me) ? rows.filter((t) => t.riderId === me.id) : rows
}
function useTransferColumns() {
  const place = usePlaceName(), employee = useLookup('employees')
  return [
    { key: 'code', header: 'Transfer', cell: (t: Transfer) => <TagId muted>{t.code}</TagId>, sort: (t: Transfer) => t.code, mobile: 'title' as const }, { key: 'kind', header: 'Route', cell: (t: Transfer) => <TwoLine top={`${place(t.fromId)} → ${place(t.toId)}`} bottom={t.kind} /> }, { key: 'r', header: 'Rider', cell: (t: Transfer) => employee(t.riderId)?.name },
    { key: 'b', header: 'Bags', align: 'right' as const, cell: (t: Transfer) => `${t.receivedBags ?? '–'} / ${t.expectedBags}` }, { key: 's', header: 'Status', cell: (t: Transfer) => <StatusBadge status={t.status} />, mobile: 'status' as const }, { key: 'at', header: 'Scheduled', cell: (t: Transfer) => dateTime(t.scheduledAt), sort: (t: Transfer) => t.scheduledAt },
  ]
}
export function HubInward() {
  const rows = useTransfers().filter((t) => t.kind !== 'Hub → Spoke'), columns = useTransferColumns(), navigate = useNavigate(), can = useCan(), { attempt } = useFeedback()
  const orders = useScoped('orders').filter((o) => o.stage === 'Inspection')
  return (
    <Page>
      <Stats items={[{ label: 'On the way', value: rows.filter((t) => t.status === 'In transit').length }, { label: 'Arrived, not counted', value: rows.filter((t) => t.status === 'Arrived').length, tone: 'amber' }, { label: 'Count mismatch', value: rows.filter((t) => t.status === 'Count mismatch').length, tone: 'red' }, { label: 'Waiting for inspection', value: orders.length, hint: 'Orders', to: '/production/inspection' }]} />
      <DataTable rows={rows} columns={columns} tabs={[{ value: 'open', label: 'Incoming', match: (t) => t.status !== 'Completed' }, { value: 'done', label: 'Received', match: (t) => t.status === 'Completed' }]} searchText={(t) => `${t.code} ${t.refs.join(' ')}`} searchPlaceholder="Transfer or Bag ID" filters={[{ key: 'k', label: 'Source', options: ['Rider pickup → Hub', 'Spoke → Hub'], match: (t, v) => t.kind === v }]} exportAs={{ name: 'Hub inward', module: 'Transfers' }} actions={can('Transfers', 'edit') ? (t) => (t.status === 'In transit' && !t.pickupId ? [{ label: 'Mark arrived', onClick: () => attempt(() => markArrived(t), `${t.code} arrived.`) }] : ['Completed', 'Scheduled'].includes(t.status) ? [] : [{ label: 'Count and receive', primary: true, onClick: () => navigate(`/production/handover?transfer=${t.id}`) }]) : undefined} emptyTitle="Nothing incoming" />
    </Page>
  )
}
export function Transfers() {
  const rows = useTransfers().filter((t) => t.kind !== 'Rider pickup → Hub'), columns = useTransferColumns(), navigate = useNavigate(), can = useCan(), [add, setAdd] = useState(false)
  const spokes = useScoped('locations').filter((l) => l.type === 'Spoke' && l.status === 'Active'), orders = useCollection('orders'), transfers = useCollection('transfers'), employees = useCollection('employees')
  const busy = new Set(transfers.filter((t) => t.status !== 'Completed').flatMap((t) => t.orderIds))
  const choices = (kind: string, spoke: string) => orders.filter((o) => !busy.has(o.id) && (kind === 'Spoke → Hub' ? o.stage === 'Received at Spoke' && o.locationId === spoke : o.stage === 'Ready' && o.fulfilment === 'Spoke Collection' && o.destinationId === spoke && o.locationId !== spoke))
  return (
    <Page actions={can('Transfers', 'create') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Create transfer</Button>}>
      <DataTable rows={rows} columns={columns} tabs={[{ value: 'open', label: 'Open', match: (t) => t.status !== 'Completed' }, { value: 'in', label: 'Spoke to Hub', match: (t) => t.kind === 'Spoke → Hub' }, { value: 'out', label: 'Hub to Spoke', match: (t) => t.kind === 'Hub → Spoke' }]} searchText={(t) => `${t.code} ${t.refs.join(' ')}`} searchPlaceholder="Transfer, bag or order" dateOf={(t) => t.scheduledAt} exportAs={{ name: 'Hub and Spoke transfers', module: 'Transfers' }} onRowClick={(t) => navigate(`/production/handover?transfer=${t.id}`)} emptyTitle="No transfers" emptyText="Cities without Spokes have none." />
      {add && <FormDialog title="Create transfer" subtitle="A Washinton rider carries every transfer" fields={[{ name: 'kind', label: 'Direction', type: 'select', options: [{ value: 'Spoke → Hub', label: 'Spoke to Hub, for processing' }, { value: 'Hub → Spoke', label: 'Hub to Spoke, for collection' }], required: true, wide: true }, { name: 'locationId', label: 'Spoke', type: 'select', options: spokes.map((s) => ({ value: s.id, label: s.name })), required: true }, { name: 'riderId', label: 'Rider', type: 'select', required: true, show: (v) => !!v.locationId, options: (v) => employees.filter((e) => e.rider && e.status === 'Active' && e.cityId === spokes.find((s) => s.id === v.locationId)?.cityId).map((e) => ({ value: e.id, label: e.name })) }, { name: 'at', label: 'Time', type: 'datetime-local', required: true }, { name: 'orderIds', label: 'Orders', type: 'multi', required: true, show: (v) => !!v.locationId, options: (v) => choices(v.kind, v.locationId).map((o) => ({ value: o.id, label: o.code })), help: (v) => (choices(v.kind, v.locationId).length ? 'Choose the orders to move.' : 'No orders are waiting for this route.') }]} defaults={{ kind: 'Spoke → Hub', at: toLocalInput(new Date(Date.now() + 3_600_000).toISOString()) }} submitLabel="Create transfer" success="Transfer created. The sender acknowledges next." onClose={() => setAdd(false)} onSubmit={(v) => createTransfer({ kind: v.kind, locationId: v.locationId, riderId: v.riderId, orderIds: v.orderIds.filter((id: string) => choices(v.kind, v.locationId).some((o) => o.id === id)), scheduledAt: fromLocalInput(v.at) })} />}
    </Page>
  )
}

/** Each side confirms from their own account, so the name is always the signed-in person's. */
function AckPanel({ t, side }: { t: Transfer; side: 'sender' | 'receiver' }) {
  const place = usePlaceName(), { attempt, toast } = useFeedback(), can = useCan(), me = useCurrentEmployee()
  const ack = side === 'sender' ? t.senderAck : t.receiverAck, sending = side === 'sender'
  const [count, setCount] = useState(''), [garments, setGarments] = useState(''), [note, setNote] = useState('')
  const waiting = sending ? t.status === 'Scheduled' : ['Arrived', 'Count mismatch'].includes(t.status) || (!!t.pickupId && t.status === 'In transit')
  const why = !can('Transfers', 'edit') ? 'Your role can only view handovers.' : !waiting ? (sending ? 'Not handed over yet.' : t.senderAck ? 'Mark the transfer as arrived first.' : 'Waits for the sender.') : t.riderId === me.id ? 'Staff at the location confirm this. The rider only carries it.' : !sending && t.senderAck?.employeeId === me.id ? 'You sent this, so someone else must receive it.' : ''
  const wrong = !sending && count !== '' && Number(count) !== t.expectedBags
  const submit = () => sending ? attempt(() => sendTransfer(t, Number(count)), 'Handed over to the rider.') : attempt(async () => { const ok = await receiveTransfer(t, Number(count), Number(garments), note); toast(ok ? 'Handover complete.' : `Blocked: expected ${t.expectedBags}, counted ${count}.`, ok ? 'success' : 'error') })
  return (
    <div className="rounded-xl border p-4">
      <div className="mb-3 flex items-center justify-between"><div><p className="font-semibold">{sending ? 'Sender' : 'Receiver'}</p><p className="text-[13px] text-ink-mute">{place(sending ? t.fromId : t.toId)}</p></div>{ack && <StatusBadge status="Verified" label="Acknowledged" />}</div>
      {ack ? <DescriptionList items={[['Name', ack.name], ['Count', String(ack.count)], ['Time', dateTime(ack.at)]]} /> : why ? <p className="text-[13px] text-ink-mute">{why}</p> : (
        <div className="space-y-3">
          <Field label="Bags counted" htmlFor={`${side}-count`}><Input id={`${side}-count`} type="number" min={0} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
          {wrong && <><Notice tone="danger">Expected {t.expectedBags}. A mismatch blocks the handover, and partial receipt is not allowed.</Notice><Field label="What is different" htmlFor="ack-note"><Input id="ack-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field></>}
          {!sending && t.pickupId && !wrong && <Field label="Garments counted" htmlFor="ack-garments" help="Open the bags and count. The order is created with this number."><Input id="ack-garments" type="number" min={1} inputMode="numeric" value={garments} onChange={(e) => setGarments(e.target.value)} /></Field>}
          <Button variant="primary" className="w-full" disabled={count === '' || (!sending && !!t.pickupId && !wrong && !(Number(garments) > 0)) || (wrong && !note.trim())} onClick={submit}>{sending ? 'Hand over' : 'Receive'} as {me.name}</Button>
        </div>
      )}
    </div>
  )
}
export function Handover() {
  const rows = useTransfers(), place = usePlaceName(), employee = useLookup('employees'), [params, setParams] = useSearchParams(), { attempt, confirm } = useFeedback(), can = useCan(), me = useCurrentEmployee()
  const open = rows.filter((t) => t.status !== 'Completed')
  const t = rows.find((x) => x.id === params.get('transfer')) ?? open[0]
  const cancel = async () => { const { ok, reason } = await confirm({ title: `Cancel ${t!.code}?`, body: 'The orders stay where they are and can go in another transfer.', confirmLabel: 'Cancel transfer', danger: true, reason: 'required' }); if (ok) await attempt(() => cancelTransfer(t!, reason), 'Transfer cancelled.') }
  return (
    <Page>
      {!t ? <Card><EmptyState title="No handover is waiting" /></Card> : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,20rem)_1fr]">
          <Card title="Open transfers" flush>{open.length ? <ul className="border-t">{open.map((x) => <li key={x.id} className="border-b last:border-0"><button type="button" aria-current={x.id === t.id} onClick={() => setParams({ transfer: x.id })} className={`w-full px-4 py-3 text-left ${x.id === t.id ? 'bg-brand-50' : 'hover:bg-canvas'}`}><span className="flex items-center justify-between gap-2"><TagId muted>{x.code}</TagId><StatusBadge status={x.status} /></span><span className="mt-1.5 block text-[13px] text-ink-soft">{place(x.fromId)} → {place(x.toId)}</span></button></li>)}</ul> : <EmptyState title="All handovers complete" />}</Card>
          <Card title={<span className="flex flex-wrap items-center gap-2">{place(t.fromId)} → {place(t.toId)} <StatusBadge status={t.status} /></span>} description={t.kind} actions={can('Transfers', 'edit') && (t.status === 'In transit' && !t.pickupId ? <Button onClick={() => attempt(() => markArrived(t), 'Marked as arrived.')}>Mark arrived</Button> : t.status === 'Scheduled' && t.riderId !== me.id ? <Button variant="danger" onClick={cancel}>Cancel transfer</Button> : null)}>
            <DescriptionList columns={3} items={[['Rider', employee(t.riderId)?.name], ['Expected bags', String(t.expectedBags)], ['Contents', <span key="r" className="flex flex-wrap gap-1">{t.refs.map((r) => <TagId key={r} muted>{r}</TagId>)}</span>], ['Dispatched', dateTime(t.dispatchedAt)], ['Received', dateTime(t.receivedAt)], ['Orders', t.orderIds.length ? <span key="o" className="flex flex-wrap gap-1">{t.orderIds.map((o) => <OrderLink key={o} id={o} />)}</span> : 'Created after receipt']]} />
            {t.status === 'Count mismatch' && <Notice tone="danger" className="mt-4">Counted {t.receivedBags} of {t.expectedBags} bags. {t.note} Recount and acknowledge again once resolved.</Notice>}
            <div key={t.id} className="mt-5 grid gap-4 md:grid-cols-2"><AckPanel t={t} side="sender" /><AckPanel t={t} side="receiver" /></div>
            {t.status === 'Completed' && <Notice tone="success" className="mt-4">Complete. Finished handovers cannot be edited.</Notice>}
          </Card>
        </div>
      )}
    </Page>
  )
}

export function Bags() {
  const rows = useScoped('bags'), place = usePlaceName(), customer = useLookup('customers')
  return (
    <Page>
      <Stats items={[{ label: 'With riders', value: rows.filter((b) => b.status === 'Collected').length }, { label: 'At Spokes', value: rows.filter((b) => b.status === 'At Spoke').length }, { label: 'In transit', value: rows.filter((b) => b.status === 'In transit').length }, { label: 'At Hub, unopened', value: rows.filter((b) => b.status === 'Received at Hub').length }]} />
      <DataTable rows={rows} tabs={[{ value: 'open', label: 'In use', match: (b) => b.status !== 'Emptied' }, { value: 'all', label: 'All', match: () => true }]} searchText={(b) => `${b.code} ${b.sourceCode} ${customer(b.customerId)?.name}`} searchPlaceholder="Bag ID, order or customer" dateOf={(b) => b.createdAt} filters={[{ key: 's', label: 'Status', options: ['Collected', 'At Spoke', 'In transit', 'Received at Hub', 'Emptied'], match: (b, v) => b.status === v }]} exportAs={{ name: 'Bags', module: 'Garments' }} columns={[{ key: 'c', header: 'Bag ID', cell: (b) => <TagId muted>{b.code}</TagId>, sort: (b) => b.code, mobile: 'title' }, { key: 'src', header: 'Collected under', cell: (b) => <span className="font-mono text-xs">{b.sourceCode}</span> }, { key: 'cu', header: 'Customer', cell: (b) => <CustomerName id={b.customerId} /> }, { key: 'n', header: 'Physical bags', align: 'right', cell: (b) => b.physicalBags }, { key: 'w', header: 'Weight', align: 'right', cell: (b) => kg(b.weightKg), sort: (b) => b.weightKg }, { key: 'l', header: 'Location', cell: (b) => place(b.locationId) }, { key: 's', header: 'Status', cell: (b) => <StatusBadge status={b.status} />, mobile: 'status' }, { key: 'at', header: 'Created', cell: (b) => dateTime(b.createdAt), sort: (b) => b.createdAt }]} />
    </Page>
  )
}

/* ---------- Inspection ---------- */
export function Inspection() {
  const orders = useScoped('orders').filter((o) => o.stage === 'Inspection'), garments = useCollection('garments'), customer = useLookup('customers'), can = useCan(), { confirm, attempt } = useFeedback()
  const [params, setParams] = useSearchParams(), [edit, setEdit] = useState<Garment | null>(null)
  const o = orders.find((x) => x.id === params.get('order')) ?? orders[0]
  const of = (id: string) => garments.filter((g) => g.orderId === id)
  const list = o ? of(o.id) : [], done = list.filter((g) => g.inspected).length
  const hold = async (g: Garment) => { const { ok, reason } = await confirm({ title: 'Hold this garment?', body: 'The approved garments continue. A held garment gets no QR label until the customer approves it.', confirmLabel: 'Hold garment', reason: 'required', reasonLabel: 'What needs clarification' }); if (ok) attempt(() => holdGarment(g, reason), 'Garment held.') }
  return (
    <Page>
      {!o ? <Card><EmptyState title="Nothing to inspect">Orders arrive here after Hub handover.</EmptyState></Card> : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,20rem)_1fr]">
          <Card title="Orders to inspect" flush><ul className="border-t">{orders.map((x) => { const l = of(x.id); return <li key={x.id} className="border-b last:border-0"><button type="button" aria-current={x.id === o.id} onClick={() => setParams({ order: x.id })} className={`w-full px-4 py-3 text-left ${x.id === o.id ? 'bg-brand-50' : 'hover:bg-canvas'}`}><span className="flex items-center justify-between gap-2"><TagId>{x.code}</TagId><span className="tnum text-[13px] text-ink-mute">{l.filter((g) => g.inspected).length} / {l.length}</span></span><span className="mt-1.5 block text-[13px] text-ink-soft">{customer(x.customerId)?.name}, received {ago(x.createdAt).toLowerCase()}</span></button></li> })}</ul></Card>
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-[15px] font-semibold"><OrderLink id={o.id} />{done} of {list.length} inspected</h2>{done === list.length && can('Quotations', 'create') && <Button variant="primary" to="/quotations">Prepare quotation</Button>}</div>
            <DataTable key={o.id} rows={list} pageSize={25} columns={[{ key: 'n', header: 'Garment', cell: (g) => <TwoLine top={g.inspected ? `${g.type}, ${g.colour.toLowerCase()}` : `Garment ${g.number}`} bottom={g.service} />, mobile: 'title' }, { key: 'c', header: 'Condition', cell: (g) => (g.inspected ? g.condition : '—') }, { key: 'care', header: 'Care label', cell: (g) => g.careRestriction || '—' }, { key: 'p', header: 'Photos', align: 'right', cell: (g) => g.photos.length || '—' }, { key: 's', header: 'Status', cell: (g) => <StatusBadge status={g.stage === 'Held' ? 'Held' : g.inspected ? 'Verified' : 'Pending'} label={g.stage === 'Held' ? undefined : g.inspected ? 'Inspected' : 'To inspect'} />, mobile: 'status' }]} actions={can('Garments', 'edit') ? (g) => (g.stage === 'Held' ? [{ label: 'Release hold', onClick: () => attempt(() => releaseHold(g), 'Hold released.') }] : [{ label: g.inspected ? 'Edit' : 'Inspect', primary: !g.inspected, onClick: () => setEdit(g) }, ...(g.inspected ? [{ label: 'Hold', onClick: () => hold(g) }] : [])]) : undefined} />
          </div>
        </div>
      )}
      {edit && <InspectDialog g={edit} onClose={() => setEdit(null)} />}
    </Page>
  )
}
function InspectDialog({ g, onClose }: { g: Garment; onClose: () => void }) {
  const [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([])
  const add = async (files: File[]) => { const list = await Promise.all(files.map(shrink)); setPhotos((p) => [...p, ...list.map((blob) => ({ blob, url: URL.createObjectURL(blob) }))]) }
  return (
    <Modal title="Inspect garment" subtitle={<>Order <OrderLink id={g.orderId} /></>} onClose={onClose}>
      <InspectForm g={g} photos={photos.map((p) => p.blob)} onClose={onClose}>
        <div><p className="mb-1.5 text-[13px] font-medium text-ink-soft">Condition photos <span className="text-red-600">*</span></p><div className="flex flex-wrap items-center gap-2">{photos.map((p, i) => <img key={p.url} src={p.url} alt={`Condition ${i + 1}`} className="size-16 rounded-lg border object-cover" />)}<label className="flex size-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-line-strong text-xs text-ink-mute focus-within:border-brand-500 hover:border-brand-400"><Camera className="size-5" aria-hidden />Add<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple className="sr-only" onChange={(e) => void add([...(e.target.files ?? [])].filter((f) => f.type.startsWith('image/')))} /></label>{g.photos.length > 0 && <span className="text-[13px] text-ink-mute">{g.photos.length} already saved</span>}</div><p className="mt-1 text-xs text-ink-mute">Up to 10 photos. Only staff who may see this order can open them.</p></div>
      </InspectForm>
    </Modal>
  )
}
function InspectForm({ g, photos, onClose, children }: { g: Garment; photos: Blob[]; onClose: () => void; children: React.ReactNode }) {
  const { toast } = useFeedback()
  return <EntityForm fields={[{ name: 'type', label: 'Garment type', type: 'select', options: GARMENT_OPTIONS, required: true }, { name: 'colour', label: 'Colour', required: true }, { name: 'service', label: 'Service', type: 'select', options: SERVICE_OPTIONS, required: true }, { name: 'weightKg', label: 'Weight (kg)', type: 'number', min: 0.01, required: true }, { name: 'condition', label: 'Condition', type: 'textarea', required: true, placeholder: 'Stains, tears, missing buttons, or “No visible damage”' }, { name: 'careRestriction', label: 'Care label restriction', type: 'select', placeholder: 'None recorded', options: ['Cold wash only', 'Do not tumble dry', 'Dry clean only', 'Do not iron'], wide: true, help: 'Optional. Used to check batch compatibility.' }]} defaults={{ ...g, type: g.type === 'Unspecified' ? '' : g.type }} onSubmit={async (v) => { await inspectGarment(g, { type: v.type, colour: v.colour, service: v.service, weightKg: v.weightKg, condition: v.condition, careRestriction: v.careRestriction }, photos); toast('Garment inspected.'); onClose() }}>{children}<div className="flex justify-end gap-2 border-t pt-4"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save inspection</Button></div></EntityForm>
}

/* ---------- Garments ---------- */
export function Garments() {
  const stages = useStages(), { inScope } = useScope(), orders = useLookup('orders'), rows = useCollection('garments').filter(inScope), navigate = useNavigate(), batch = useLookup('batches')
  return (
    <Page>
      <DataTable rows={rows} tabs={[{ value: 'floor', label: 'On the floor', match: (g) => isFloorStage(g) || g.stage === 'QC' || g.stage === 'Folding / Packing' }, { value: 'pre', label: 'Before approval', match: (g) => ['Inspection', 'Awaiting Approval'].includes(g.stage) }, { value: 'held', label: 'Held', match: (g) => g.stage === 'Held' }, { value: 'all', label: 'All', match: () => true }]} searchText={(g) => `${g.code ?? ''} ${orders(g.orderId)?.code} ${g.type} ${g.colour}`} searchPlaceholder="Garment ID, order or type" filters={[{ key: 'st', label: 'Stage', options: ['Inspection', 'Awaiting Approval', 'Held', ...stages.map((s) => s.name)], match: (g, v) => g.stage === v }, { key: 'sv', label: 'Service', options: SERVICE_OPTIONS, match: (g, v) => g.service === v }]} exportAs={{ name: 'Garments', module: 'Garments' }} onRowClick={(g) => navigate(`/production/garments/${g.id}`)} columns={[{ key: 'c', header: 'Garment ID', cell: (g) => (g.code ? <TagId>{g.code}</TagId> : <span className="text-ink-mute">No QR yet</span>), sort: (g) => g.code ?? '', mobile: 'title' }, { key: 'o', header: 'Order', cell: (g) => <OrderLink id={g.orderId} /> }, { key: 't', header: 'Garment', cell: (g) => `${g.type}${g.colour ? `, ${g.colour.toLowerCase()}` : ''}`, sort: (g) => g.type }, { key: 's', header: 'Service', cell: (g) => g.service }, { key: 'b', header: 'Batch', cell: (g) => batch(g.batchId)?.code ?? '—', mobile: 'hide' }, { key: 'st', header: 'Stage', cell: (g) => <StatusBadge status={g.stage} label={stageLabel(g, orders(g.orderId))} />, mobile: 'status' }, { key: 'q', header: 'QC', cell: (g) => (g.qcStatus === 'Pending' ? '—' : <StatusBadge status={g.qcStatus} />) }, { key: 'at', header: 'In stage', cell: (g) => ago(g.stageSince).replace(' ago', ''), sort: (g) => g.stageSince }]} />
    </Page>
  )
}
function Label({ code }: { code: string }) {
  // The code carries the Garment ID only: no customer information.
  return <div className="flex w-fit flex-col items-center gap-2 rounded-xl border-2 border-ink bg-white p-3"><span className="size-3 rounded-full border-2 border-ink" aria-hidden /><QRCodeSVG value={code} size={148} level="M" title={`QR for ${code}`} /><span className="font-mono text-sm">{code}</span><span className="text-[10px] font-semibold tracking-wide">WASHINTON</span></div>
}
export function GarmentDetails() {
  const { id } = useParams(), stages = useStages(), g = useRecord('garments', id), order = useRecord('orders', g?.orderId), batches = useCollection('batches').filter((b) => b.garmentIds.includes(id!)), place = usePlaceName(), can = useCan(), { attempt } = useFeedback()
  if (!g || !order) return <NotFound />
  return (
    <Page title={g.code ?? `${g.type}, no QR yet`} description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={g.stage} label={stageLabel(g, order)} />From order <OrderLink id={g.orderId} /></span>} actions={g.code && can('Garments', 'edit') && <Button icon={Printer} onClick={() => attempt(() => reprintQr(g), 'Reprint recorded. The Garment ID stays the same.')}>Reprint label</Button>}>
      {g.code ? <Card><Stepper steps={stages.filter((s) => !s.custom || s.name === g.stage).map((s) => s.name)} current={g.stage} done={g.stage === 'Ready'} /></Card> : <Notice tone="warning">{g.stage === 'Held' ? `Held: ${g.holdReason}` : 'A Garment ID and QR label are issued only after Hub inspection and customer approval.'}</Notice>}
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card title="Garment"><DescriptionList columns={3} items={[['Type', g.type], ['Colour', g.colour], ['Weight', kg(g.weightKg)], ['Service', g.service], ['Condition', g.condition], ['Care restriction', g.careRestriction || 'None recorded'], ['Customer', <CustomerName key="c" id={order.customerId} />], ['Hub', place(g.hubId)]]} /><p className="mt-4 mb-2 text-[13px] text-ink-mute">Condition photos</p><GarmentPhotos g={g} /></Card>
          <Card title="Quality"><DescriptionList columns={3} items={[['QC result', <StatusBadge key="q" status={g.qcStatus} />], ['Attempts', String(g.qcAttempts)], ['Last reason', g.qcReason], ['Scanned for packing', g.packScanned ? 'Yes' : 'No']]} /></Card>
          <Card title="Washing batches">{batches.length ? <ul className="divide-y">{batches.map((b) => <li key={b.id} className="flex items-center justify-between py-2.5 first:pt-0"><TwoLine top={b.code} bottom={`${b.programme}, started ${dateTime(b.startedAt)}`} /><StatusBadge status={b.status} /></li>)}</ul> : <p className="text-ink-mute">Not in a batch yet.</p>}</Card>
        </div>
        <Card title="QR label">{g.code ? <div className="flex flex-col items-center gap-3"><Label code={g.code} /><p className="text-[13px] text-ink-mute">Printed {g.qrPrints} time{g.qrPrints === 1 ? '' : 's'}</p></div> : <EmptyState title="Not issued" />}</Card>
      </div>
    </Page>
  )
}
export function GarmentQr() {
  const orders = useScoped('orders'), garments = useCollection('garments'), can = useCan(), { attempt } = useFeedback(), [print, setPrint] = useState<Garment[] | null>(null), order = useLookup('orders')
  const pending = orders.filter((o) => ['Inspection', 'Awaiting Approval', 'In Production'].includes(o.stage) && garments.some((g) => g.orderId === o.id && !g.code && g.stage !== 'Held'))
  const ready = (id: string) => !!order(id)?.approved
  const labelled = garments.filter((g) => g.code && orders.some((o) => o.id === g.orderId))
  const issue = (id: string) => attempt(() => issueQr(order(id)!), "QR labels issued. Garments moved to sorting.")
  return (
    <Page>
      <section><h2 className="mb-3 text-[15px] font-semibold">Waiting for labels</h2><DataTable rows={pending} pageSize={6} emptyTitle="Every approved garment has a label" columns={[{ key: 'c', header: 'Order', cell: (o) => <OrderLink id={o.id} />, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (o) => <CustomerName id={o.customerId} /> }, { key: 'i', header: 'Inspected', cell: (o) => { const l = garments.filter((g) => g.orderId === o.id); return `${l.filter((g) => g.inspected).length} of ${l.length}` } }, { key: 'a', header: 'Customer approval', cell: (o) => <StatusBadge status={ready(o.id) ? 'Approved' : 'Pending'} />, mobile: 'status' }]} actions={can('Garments', 'create') ? (o) => (ready(o.id) ? [{ label: 'Issue QR labels', primary: true, onClick: () => issue(o.id) }] : []) : undefined} /></section>
      <section><h2 className="mb-3 text-[15px] font-semibold">Issued labels</h2><DataTable rows={labelled} searchText={(g) => `${g.code} ${order(g.orderId)?.code} ${g.type}`} searchPlaceholder="Garment ID or order" columns={[{ key: 'c', header: 'Garment ID', cell: (g) => <TagId>{g.code}</TagId>, sort: (g) => g.code ?? '', mobile: 'title' }, { key: 'o', header: 'Order', cell: (g) => <OrderLink id={g.orderId} /> }, { key: 't', header: 'Garment', cell: (g) => g.type }, { key: 'n', header: 'Prints', align: 'right', cell: (g) => g.qrPrints, sort: (g) => g.qrPrints }, { key: 's', header: 'Stage', cell: (g) => <StatusBadge status={g.stage} />, mobile: 'status' }]} actions={(g) => [{ label: 'Label', onClick: () => setPrint([g]) }, ...(can('Garments', 'edit') ? [{ label: 'Reprint', onClick: () => attempt(() => reprintQr(g), 'Reprint recorded. The Garment ID stays the same.') }] : [])]} /></section>
      {print && print.length > 0 && <Modal size="sm" title="Garment label" onClose={() => setPrint(null)}><div className="flex justify-center py-2"><Label code={print[0].code!} /></div><p className="mt-3 text-center text-[13px] text-ink-mute">The QR holds the Garment ID only. It never contains customer details.</p></Modal>}
    </Page>
  )
}
