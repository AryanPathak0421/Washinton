import { ScanLine } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { DataTable } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, OrderLink, TwoLine } from '@/components/domain/domain'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { Button, Card, EmptyState, Input, Notice, Progress } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, usePlaceName, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { releaseCheck } from '@/services/operations.service'
import { failQc, markReady, MAX_QC_ATTEMPTS, packingState, passQc, reprocess, scanForPacking } from '@/services/production.service'
import type { Garment, Order } from '@/types'
import { ago, date, inr, plural } from '@/utils/format'
import { QC_REASONS } from '@/utils/catalogue'

export function QualityControl() {
  const garments = useScoped('garments'), order = useLookup('orders'), can = useCan(), { attempt, toast } = useFeedback(), [fail, setFail] = useState<Garment | null>(null)
  const checked = garments.filter((g) => g.qcAttempts > 0), passed = checked.filter((g) => g.qcStatus === 'Passed')
  return (
    <Page>
      <Stats items={[{ label: 'Waiting for check', value: garments.filter((g) => g.stage === 'QC' && g.qcStatus === 'Pending').length }, { label: 'Failed, held from packing', value: garments.filter((g) => g.qcStatus === 'Failed').length, tone: 'red', to: '/production/reprocessing' }, { label: 'Passed', value: passed.length }, { label: 'Passed first time', value: checked.length ? `${Math.round((passed.filter((g) => g.qcAttempts === 1).length / checked.length) * 100)}%` : '—', hint: 'Of garments checked' }]} />
      <DataTable rows={garments.filter((g) => g.stage === 'QC' || g.qcAttempts > 0)} tabs={[{ value: 'wait', label: 'To check', match: (g) => g.stage === 'QC' && g.qcStatus === 'Pending' }, { value: 'fail', label: 'Failed', match: (g) => g.qcStatus === 'Failed' }, { value: 'pass', label: 'Passed', match: (g) => g.qcStatus === 'Passed' }]} searchText={(g) => `${g.code} ${order(g.orderId)?.code} ${g.type}`} searchPlaceholder="Scan or enter Garment ID" exportAs={{ name: 'Quality control', module: 'Quality control' }} emptyTitle="Nothing to check" columns={[{ key: 'c', header: 'Garment ID', cell: (g) => <TagId>{g.code}</TagId>, mobile: 'title' }, { key: 'o', header: 'Order', cell: (g) => <OrderLink id={g.orderId} /> }, { key: 't', header: 'Garment', cell: (g) => <TwoLine top={`${g.type}, ${g.colour.toLowerCase()}`} bottom={g.service} /> }, { key: 'n', header: 'Intake condition', cell: (g) => g.condition }, { key: 'a', header: 'Attempts', align: 'right', cell: (g) => g.qcAttempts }, { key: 's', header: 'Result', cell: (g) => <StatusBadge status={g.qcStatus} />, mobile: 'status' }]} actions={can('Quality control', 'edit') ? (g) => (g.stage === 'QC' && g.qcStatus === 'Pending' ? [{ label: 'Fail', danger: true, onClick: () => setFail(g) }, { label: 'Pass', primary: true, onClick: () => attempt(() => passQc(g), `${g.code} passed.`) }] : []) : undefined} />
      {fail && <FormDialog as="modal" size="sm" columns={1} title={`Fail ${fail.code}`} subtitle="It is held from packing. The other garments continue." fields={[{ name: 'reason', label: 'What failed', type: 'select', options: QC_REASONS, required: true }]} submitLabel="Record failure" onClose={() => setFail(null)} onSubmit={(v) => { const up = failQc(fail, v.reason); toast(up ? `${fail.code} failed twice and was escalated to the City Manager.` : `${fail.code} sent to reprocessing.`, up ? 'error' : 'success') }} />}
    </Page>
  )
}

export function Reprocessing() {
  const garments = useScoped('garments').filter((g) => g.qcStatus === 'Failed' || (g.qcReason && g.qcStatus === 'Pending')), order = useLookup('orders'), city = useLookup('cities'), employee = useLookup('employees'), can = useCan(), [edit, setEdit] = useState<Garment | null>(null)
  const escalated = (g: Garment) => g.qcStatus === 'Failed' && g.qcAttempts >= MAX_QC_ATTEMPTS
  return (
    <Page>
      <Notice>The Garment ID never changes. After {MAX_QC_ATTEMPTS} failed QC attempts, the City Manager decides what happens next.</Notice>
      <DataTable rows={garments} rowTone={(g) => (escalated(g) ? 'red' : undefined)} tabs={[{ value: 'f', label: 'To decide', match: (g) => g.qcStatus === 'Failed' }, { value: 'e', label: 'Escalated', match: escalated }, { value: 'r', label: 'Back on the floor', match: (g) => g.qcStatus === 'Pending' }]} searchText={(g) => `${g.code} ${order(g.orderId)?.code}`} searchPlaceholder="Garment ID or order" emptyTitle="Nothing to reprocess" columns={[{ key: 'c', header: 'Garment ID', cell: (g) => <TagId>{g.code}</TagId>, mobile: 'title' }, { key: 'o', header: 'Order', cell: (g) => <OrderLink id={g.orderId} /> }, { key: 't', header: 'Garment', cell: (g) => g.type }, { key: 'r', header: 'Reason', cell: (g) => g.qcReason }, { key: 'a', header: 'Failed attempts', align: 'right', cell: (g) => g.qcAttempts }, { key: 'w', header: 'Decision by', cell: (g) => (escalated(g) ? (employee(city(g.cityId)?.managerId)?.name ?? 'City Manager') : 'Production team') }, { key: 's', header: 'Status', cell: (g) => <StatusBadge status={escalated(g) ? 'Escalated' : g.stage === 'QC' ? 'Failed' : g.stage} />, mobile: 'status' }]} actions={can('Quality control', 'edit') ? (g) => (g.qcStatus === 'Failed' ? [{ label: escalated(g) ? 'Decide' : 'Reprocess', primary: true, onClick: () => setEdit(g) }] : []) : undefined} />
      {edit && <FormDialog as="modal" size="sm" columns={1} title={`Reprocess ${edit.code}`} subtitle={`${edit.qcReason}. ${plural(edit.qcAttempts, 'failed attempt')}.`} fields={[{ name: 'to', label: 'Return to stage', type: 'select', options: ['Sorting', 'Drying', 'Finishing / Ironing'], required: true, help: 'Choose sorting to wash it again in a new batch.' }, { name: 'note', label: 'Instruction', type: 'textarea' }]} submitLabel="Send back" success={`${edit.code} is back on the floor.`} onClose={() => setEdit(null)} onSubmit={(v) => reprocess(edit, v.to, v.note)} />}
    </Page>
  )
}

function PackingLabel({ o, onClose }: { o: Order; onClose: () => void }) {
  const place = usePlaceName(), s = packingState(o.id)
  return <Modal size="sm" title="Order packing label" onClose={onClose}><div className="rounded-xl border-2 border-ink p-4"><div className="flex justify-between gap-4"><div className="min-w-0"><p className="text-lg font-bold tracking-tight">Washinton</p><p className="mt-2 font-mono text-sm">{o.code}</p><p className="mt-2 font-semibold"><CustomerName id={o.customerId} link={false} /></p><p className="text-[13px]">{o.fulfilment}</p><p className="text-[13px]">{place(o.destinationId)}</p></div><QRCodeSVG value={o.code} size={96} title={`QR for ${o.code}`} /></div><div className="mt-4 flex justify-between border-t-2 border-ink pt-2 text-[13px]"><span>{plural(s.total, 'garment')}</span><span>Packed {date(new Date().toISOString())}</span></div></div><p className="mt-3 text-[13px] text-ink-mute">Label printing connects with the printer setup on site.</p></Modal>
}
export function Packing() {
  const orders = useScoped('orders').filter((o) => ['Packing', 'Quality Control'].includes(o.stage)), garments = useCollection('garments'), customer = useLookup('customers'), [params, setParams] = useSearchParams(), can = useCan(), { attempt, confirm } = useFeedback(), [code, setCode] = useState(''), [label, setLabel] = useState<Order | null>(null), navigate = useNavigate()
  const queue = orders.filter((o) => garments.some((g) => g.orderId === o.id && g.stage === 'Folding / Packing'))
  const o = queue.find((x) => x.id === params.get('order')) ?? queue[0], list = o ? garments.filter((g) => g.orderId === o.id) : [], s = o ? packingState(o.id) : null
  const scan = (value: string) => { if (o && attempt(() => scanForPacking(o.id, value))) setCode('') }
  const ready = async () => { const { ok } = await confirm({ title: `Mark ${o.code} as Ready?`, body: `All ${s!.total} garments passed QC and were scanned. The customer will see the order as Ready.`, confirmLabel: 'Mark as Ready' }); if (ok && attempt(() => markReady(o), `${o.code} is Ready.`)) setLabel(o) }
  return (
    <Page>
      {!o || !s ? <Card><EmptyState title="No orders to pack" action={<Button onClick={() => navigate('/production/ready')}>Ready for dispatch</Button>}>Garments arrive here after they pass QC.</EmptyState></Card> : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,20rem)_1fr]">
          <Card title="Orders to pack" flush><ul className="border-t">{queue.map((x) => { const p = packingState(x.id); return <li key={x.id} className="border-b last:border-0"><button type="button" aria-current={x.id === o.id} onClick={() => setParams({ order: x.id })} className={`w-full px-4 py-3 text-left ${x.id === o.id ? 'bg-brand-50' : 'hover:bg-canvas'}`}><span className="mb-1.5 flex items-center justify-between"><TagId>{x.code}</TagId><span className="tnum text-[13px] text-ink-mute">{p.scanned} / {p.total}</span></span><span className="mb-2 block text-[13px] text-ink-soft">{customer(x.customerId)?.name}</span><Progress label="Scanned" value={p.scanned} max={p.total} tone={p.ok ? 'good' : 'brand'} /></button></li> })}</ul></Card>
          <div className="min-w-0 space-y-5">
            <Card title={<span className="flex items-center gap-2"><OrderLink id={o.id} />Packing scan</span>} actions={can('Production', 'edit') && <Button variant="primary" disabled={!s.ok} onClick={ready}>Mark as Ready</Button>}>
              {can('Production', 'edit') && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); scan(code) }}><div className="relative flex-1"><ScanLine className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-mute" aria-hidden /><Input aria-label="Garment ID" placeholder="Scan or type a Garment ID" className="pl-9 font-mono" value={code} onChange={(e) => setCode(e.target.value)} /></div><Button type="submit">Add scan</Button></form>}
              <div className="mt-4 grid gap-3 sm:grid-cols-3">{([['Garments scanned', s.scanned], ['Passed QC', s.qcPassed], ['Count reconciled', s.ok ? s.total : s.scanned]] as const).map(([l, n]) => <div key={l} className="rounded-lg border p-3"><p className="text-[13px] text-ink-mute">{l}</p><p className="tnum mt-0.5 mb-2 text-lg font-semibold">{n} of {s.total}</p><Progress label={l} value={n} max={s.total} tone={n === s.total ? 'good' : 'brand'} /></div>)}</div>
              {!s.ok && <Notice className="mt-4" tone="warning">{s.qcPassed < s.total ? `${plural(s.total - s.qcPassed, 'garment')} still to pass QC. ` : ''}{s.scanned < s.total ? `${plural(s.total - s.scanned, 'garment')} not scanned yet.` : ''} Ready stays locked until every check passes.</Notice>}{s.held > 0 && <Notice className="mt-3">{plural(s.held, 'garment')} held separately and not counted.</Notice>}
            </Card>
            <DataTable key={o.id} rows={list} pageSize={25} columns={[{ key: 'c', header: 'Garment ID', cell: (g) => <TagId>{g.code}</TagId>, mobile: 'title' }, { key: 't', header: 'Garment', cell: (g) => `${g.type}, ${g.colour.toLowerCase()}` }, { key: 'q', header: 'QC', cell: (g) => <StatusBadge status={g.qcStatus} /> }, { key: 's', header: 'Packing scan', cell: (g) => <StatusBadge status={g.stage === 'Held' ? 'Held' : g.packScanned ? 'Verified' : 'Pending'} label={g.stage === 'Held' ? undefined : g.packScanned ? 'Scanned' : 'Not scanned'} />, mobile: 'status' }]} actions={can('Production', 'edit') ? (g) => (g.packScanned || !g.code || g.qcStatus !== 'Passed' ? [] : [{ label: 'Scan', onClick: () => scan(g.code!) }]) : undefined} />
          </div>
        </div>
      )}
      {label && <PackingLabel o={label} onClose={() => setLabel(null)} />}
    </Page>
  )
}

export function ReadyForDispatch() {
  const rows = useScoped('orders').filter((o) => o.stage === 'Ready'), transfers = useCollection('transfers'), deliveries = useCollection('deliveries'), navigate = useNavigate(), [label, setLabel] = useState<Order | null>(null)
  const next = (o: Order): [string, string, string] => { const d = deliveries.find((x) => x.orderId === o.id), t = transfers.filter((x) => x.kind === 'Hub → Spoke' && x.orderIds.includes(o.id))[0]; return o.fulfilment === 'Home Delivery' ? [d?.status ?? 'To schedule', 'Schedule', '/delivery/schedule'] : o.fulfilment === 'Hub Collection' ? ['Waiting for customer', 'Hand over', '/delivery/collection'] : t?.status === 'Completed' ? ['At Spoke', 'Hand over', '/delivery/collection'] : [t ? `Return ${t.status.toLowerCase()}` : 'Return not planned', 'Transfer', '/production/transfers'] }
  return (
    <Page>
      <Stats items={[{ label: 'Home delivery', value: rows.filter((o) => o.fulfilment === 'Home Delivery').length }, { label: 'Return to Spoke', value: rows.filter((o) => o.fulfilment === 'Spoke Collection').length }, { label: 'Hub collection', value: rows.filter((o) => o.fulfilment === 'Hub Collection').length }, { label: 'Payment pending', value: rows.filter((o) => !releaseCheck(o).ok).length, hint: 'Retail, cannot be released', tone: 'amber' }]} />
      <DataTable rows={rows} searchText={(o) => o.code} searchPlaceholder="Order ID" filters={[{ key: 'f', label: 'Return by', options: ['Home Delivery', 'Hub Collection', 'Spoke Collection'], match: (o, v) => o.fulfilment === v }]} exportAs={{ name: 'Ready for dispatch', module: 'Production' }} emptyTitle="No orders are ready" columns={[{ key: 'c', header: 'Order', cell: (o) => <OrderLink id={o.id} />, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (o) => <CustomerName id={o.customerId} /> }, { key: 'g', header: 'Garments', align: 'right', cell: (o) => o.garmentCount }, { key: 'f', header: 'Return by', cell: (o) => o.fulfilment }, { key: 'p', header: 'Payment', cell: (o) => { const r = releaseCheck(o); return <StatusBadge status={r.ok ? 'Paid' : 'Pending'} label={r.due ? `${inr(r.due)} due${r.ok ? ', on credit' : ''}` : 'Paid'} /> } }, { key: 's', header: 'Next', cell: (o) => next(o)[0], mobile: 'hide' }, { key: 'w', header: 'Ready since', cell: (o) => ago(o.timeline[o.timeline.length - 1]?.at ?? null), sort: (o) => o.timeline[o.timeline.length - 1]?.at ?? '' }]} actions={(o) => [{ label: 'Label', onClick: () => setLabel(o) }, { label: next(o)[1], primary: true, onClick: () => navigate(next(o)[2]) }]} />
      {label && <PackingLabel o={label} onClose={() => setLabel(null)} />}
    </Page>
  )
}
