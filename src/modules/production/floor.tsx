import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChartCard } from '@/components/charts/charts'
import { DataTable } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { OrderLink, TwoLine, UpdatedAt } from '@/components/domain/domain'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { Button, Card, EmptyState, Field, Notice, Progress, Select } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useLookup, useNow, usePlaceName, useScope, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { advanceGarments, cancelBatch, completeBatch, createBatch, incompatible, nextStage, startBatch, weightOf } from '@/services/production.service'
import { db, newId, rule } from '@/services/store'
import { PRODUCTION_STAGES, type Garment, type Machine } from '@/types'
import { ago, date, dateTime, duration, kg, minutesSince } from '@/utils/format'
import { groupBy, isOpen, sum } from '@/utils/metrics'

function useFloor() {
  const orders = useCollection('orders'), rows = useScoped('garments')
  const open = new Set(orders.filter(isOpen).map((o) => o.id))
  return rows.filter((g) => open.has(g.orderId))
}
const SpokeNotice = () => { const { location } = useScope(); return location?.type === 'Spoke' ? <Notice tone="warning">{location.name} is a Spoke, so it has no production. Choose the Hub to see the floor.</Notice> : null }

export function ProductionDashboard() {
  const garments = useFloor(), machines = useScoped('machines'), batches = useScoped('batches'), { now, refresh } = useNow(), navigate = useNavigate()
  const at = (s: string) => garments.filter((g) => g.stage === s)
  const running = batches.filter((b) => b.status === 'Running')
  const capacity = sum(machines.filter((m) => m.type === 'Washer' && m.status !== 'Maintenance'), (m) => m.capacityKg), load = sum(running, (b) => weightOf(b.garmentIds))
  const oldest = PRODUCTION_STAGES.slice(0, 6).map((s) => { const l = at(s); return { s, n: l.length, mins: l.length ? Math.max(...l.map((g) => minutesSince(g.stageSince, now))) : 0 } }).filter((x) => x.n).sort((a, b) => b.mins - a.mins)
  return (
    <Page actions={<UpdatedAt now={now} refresh={refresh} />}><SpokeNotice />
      <Stats items={[{ label: 'On the floor', value: garments.filter((g) => ['Sorting', 'Washing', 'Drying', 'Finishing / Ironing'].includes(g.stage)).length, hint: 'Garments', to: '/production/stages' }, { label: 'Waiting for QC', value: at('QC').length, to: '/production/qc' }, { label: 'QC failed', value: garments.filter((g) => g.qcStatus === 'Failed').length, to: '/production/reprocessing', tone: 'red' }, { label: 'Wash load now', value: kg(load), hint: `of ${kg(capacity)} washer capacity` }]} />
      <div className="grid gap-5 xl:grid-cols-3">
        <ChartCard className="xl:col-span-2" title="Garments by stage" kind="bar" data={PRODUCTION_STAGES.map((s) => ({ stage: s, garments: at(s).length }))} x="stage" xLabel="Stage" series={[{ key: 'garments', label: 'Garments', color: 'var(--chart-1)' }]} />
        <Card title="Longest waits" description="Oldest garment in each stage">{oldest.length ? <ul className="divide-y">{oldest.map((x) => <li key={x.s} className="flex items-center justify-between py-2.5 first:pt-0"><TwoLine top={x.s} bottom={`${x.n} garments`} /><span className="tnum font-semibold">{duration(x.mins)}</span></li>)}</ul> : <EmptyState title="The floor is clear" />}</Card>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Machines" actions={<Button size="sm" to="/production/machines">Machine register</Button>}><ul className="space-y-4">{machines.map((m) => <MachineLoad key={m.id} m={m} />)}</ul>{!machines.length && <EmptyState title="No machines in this view" />}</Card>
        <Card title="Running batches" actions={<Button size="sm" to="/production/batches">All batches</Button>}>{running.length ? <ul className="divide-y">{running.map((b) => <li key={b.id}><button type="button" onClick={() => navigate('/production/batches')} className="flex w-full items-center justify-between gap-3 py-2.5 text-left"><TwoLine top={b.code} bottom={`${b.garmentIds.length} garments, ${b.programme}`} /><span className="text-[13px] text-ink-mute">Started {ago(b.startedAt, now).toLowerCase()}</span></button></li>)}</ul> : <EmptyState title="No batch is running" />}</Card>
      </div>
    </Page>
  )
}
function MachineLoad({ m }: { m: Machine }) {
  const batch = useCollection('batches').find((b) => b.machineId === m.id && b.status !== 'Completed'), load = batch ? weightOf(batch.garmentIds) : 0, city = useLookup('cities')(m.cityId)
  return <li><div className="mb-1.5 flex items-center justify-between gap-3"><span><span className="font-medium">{m.name}</span> <span className="text-[13px] text-ink-mute">{city?.name}</span></span><span className="flex items-center gap-2.5"><span className="tnum text-[13px] text-ink-mute">{batch ? `${kg(load)} of ` : ''}{kg(m.capacityKg)}</span><StatusBadge status={m.status} /></span></div><Progress label={`${m.name} load`} value={load} max={m.capacityKg} tone={load / m.capacityKg > 0.95 ? 'warn' : 'brand'} /></li>
}

export function StageBoard() {
  const garments = useFloor(), { now } = useNow(), can = useCan(), { attempt } = useFeedback(), order = useLookup('orders'), navigate = useNavigate()
  const [selected, setSelected] = useState<string[]>([])
  const stages = PRODUCTION_STAGES
  const moving = garments.filter((g) => selected.includes(g.id) && nextStage(g))
  return (
    <Page actions={can('Production', 'edit') && <Button variant="primary" disabled={!moving.length} onClick={() => attempt(() => { advanceGarments(moving) }, `${moving.length} garments moved to the next stage.`) && setSelected([])}>Move {moving.length || ''} to next stage</Button>}><SpokeNotice />
      <Notice>Washing moves by batch, QC by garment, and packing by scan. Tick orders in sorting, drying or finishing to move them here.</Notice>
      <div className="scroll-slim -mx-3.5 flex snap-x gap-3 overflow-x-auto px-3.5 pb-3 sm:mx-0 sm:px-0">
        {stages.map((s) => {
          const list = garments.filter((g) => g.stage === s), orders = [...groupBy(list, (g) => g.orderId)]
          return (
            <section key={s} aria-label={s} className="flex max-h-[34rem] w-64 shrink-0 snap-start flex-col rounded-xl border bg-white shadow-card">
              <header className="flex items-center justify-between border-b px-3 py-2.5"><h2 className="font-semibold">{s}</h2><span className="tnum rounded-full bg-canvas px-2 py-0.5 text-xs text-ink-soft">{list.length}</span></header>
              <ul className="scroll-slim flex-1 space-y-2 overflow-y-auto p-2">
                {orders.map(([id, group]) => {
                  const ids = group.filter(nextStage).map((g) => g.id), failed = group.filter((g) => g.qcStatus === 'Failed').length
                  return (
                    <li key={id} className="rounded-lg border p-2.5">
                      <div className="flex items-center justify-between gap-2"><OrderLink id={id} />{can('Production', 'edit') && ids.length > 0 && <input type="checkbox" aria-label={`Select ${order(id)?.code}`} className="size-5 accent-brand-700" checked={ids.every((i) => selected.includes(i))} onChange={(e) => setSelected(e.target.checked ? [...new Set([...selected, ...ids])] : selected.filter((i) => !ids.includes(i)))} />}</div>
                      <p className="mt-1.5 text-[13px]">{group.length} garment{group.length > 1 ? 's' : ''}, {kg(sum(group, (g) => g.weightKg))}</p><p className="text-xs text-ink-mute">{[...new Set(group.map((g) => g.service))].join(', ')}</p>
                      <p className="mt-1 text-xs text-ink-mute">{duration(Math.max(...group.map((g) => minutesSince(g.stageSince, now))))} in stage</p>{failed > 0 && <p className="mt-1 text-xs font-medium text-red-700">{failed} failed QC</p>}
                    </li>
                  )
                })}
                {!orders.length && <li className="py-8 text-center text-[13px] text-ink-mute">Empty</li>}
              </ul>
              {list.length > 0 && { Sorting: ['Build a batch', '/production/batches'], Washing: ['Open batches', '/production/batches'], QC: ['Open QC', '/production/qc'], 'Folding / Packing': ['Scan and pack', '/production/packing'], Ready: ['Dispatch', '/production/ready'] }[s as string] && <footer className="border-t p-2"><Button size="sm" variant="ghost" className="w-full" onClick={() => navigate(({ Sorting: '/production/batches', Washing: '/production/batches', QC: '/production/qc', 'Folding / Packing': '/production/packing', Ready: '/production/ready' } as Record<string, string>)[s])}>{({ Sorting: 'Build a batch', Washing: 'Open batches', QC: 'Open QC', 'Folding / Packing': 'Scan and pack', Ready: 'Dispatch' } as Record<string, string>)[s]}</Button></footer>}
            </section>
          )
        })}
      </div>
    </Page>
  )
}

const PROGRAMMES = ['Normal 40°', 'Delicate 30°', 'Whites 60°']
export function Batches() {
  const batches = useScoped('batches'), machine = useLookup('machines'), garment = useLookup('garments'), can = useCan(), { attempt, confirm } = useFeedback(), [add, setAdd] = useState(false), [open, setOpen] = useState<string | null>(null), { location } = useScope()
  const b = batches.find((x) => x.id === open)
  return (
    <Page actions={can('Production', 'create') && location?.type !== 'Spoke' && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Build batch</Button>}><SpokeNotice />
      <DataTable rows={batches} searchText={(x) => `${x.code} ${x.garmentIds.map((g) => garment(g)?.code).join(' ')}`} searchPlaceholder="Batch or Garment ID" tabs={[{ value: 'live', label: 'Building and running', match: (x) => x.status !== 'Completed' }, { value: 'done', label: 'Completed', match: (x) => x.status === 'Completed' }]} initialTab="live" onRowClick={(x) => setOpen(x.id)} emptyTitle="No batches" columns={[{ key: 'c', header: 'Batch', cell: (x) => <TagId muted>{x.code}</TagId>, mobile: 'title' }, { key: 'm', header: 'Machine', cell: (x) => machine(x.machineId)?.name ?? 'Not assigned' }, { key: 'p', header: 'Programme', cell: (x) => x.programme }, { key: 'g', header: 'Garments', align: 'right', cell: (x) => x.garmentIds.length }, { key: 'o', header: 'Orders', align: 'right', cell: (x) => new Set(x.garmentIds.map((g) => garment(g)?.orderId)).size }, { key: 'w', header: 'Load', cell: (x) => { const cap = machine(x.machineId)?.capacityKg, w = weightOf(x.garmentIds); return <span className="block min-w-28"><span className="tnum mb-1 block text-[13px]">{kg(w)}{cap && ` of ${kg(cap)}`}</span>{cap && <Progress label="Load" value={w} max={cap} />}</span> } }, { key: 's', header: 'Status', cell: (x) => <StatusBadge status={x.status} />, mobile: 'status' }, { key: 'at', header: 'Started', cell: (x) => dateTime(x.startedAt) }]}
        actions={can('Production', 'edit') ? (x) => (x.status === 'Building' ? [{ label: 'Cancel', onClick: async () => { const { ok } = await confirm({ title: `Cancel ${x.code}?`, body: 'Its garments return to sorting.', confirmLabel: 'Cancel batch', danger: true }); if (ok) attempt(() => cancelBatch(x), 'Batch cancelled.') } }, { label: 'Start wash', primary: true, onClick: () => attempt(() => startBatch(x), `${x.code} started.`) }] : x.status === 'Running' ? [{ label: 'Finish wash', primary: true, onClick: () => attempt(() => completeBatch(x), `${x.code} finished. Garments moved to drying.`) }] : []) : undefined} />
      {add && <BatchBuilder onClose={() => setAdd(false)} />}
      {b && <Modal size="lg" title={b.code} subtitle={`${b.programme}. Every garment keeps its own Order ID and Garment ID.`} onClose={() => setOpen(null)}><DataTable embedded rows={b.garmentIds.map((g) => garment(g)!)} columns={[{ key: 'c', header: 'Garment ID', cell: (g) => <TagId>{g.code}</TagId>, mobile: 'title' }, { key: 'o', header: 'Order', cell: (g) => <OrderLink id={g.orderId} /> }, { key: 't', header: 'Garment', cell: (g) => `${g.type}, ${g.colour.toLowerCase()}` }, { key: 'r', header: 'Care', cell: (g) => g.careRestriction || '—' }, { key: 's', header: 'Now in', cell: (g) => <StatusBadge status={g.stage} />, mobile: 'status' }, { key: 'w', header: 'Weight', align: 'right', cell: (g) => kg(g.weightKg) }]} /></Modal>}
    </Page>
  )
}
function BatchBuilder({ onClose }: { onClose: () => void }) {
  const hubs = useScoped('locations').filter((l) => l.type === 'Hub' && l.status === 'Active'), garments = useFloor().filter((g) => g.stage === 'Sorting' && !g.batchId), machines = useCollection('machines').filter((m) => m.type === 'Washer' || m.type === 'Dry-clean unit'), { attempt } = useFeedback()
  const [hubId, setHub] = useState(hubs.find((h) => garments.some((g) => g.hubId === h.id))?.id ?? hubs[0]?.id ?? ''), [machineId, setMachine] = useState(''), [programme, setProgramme] = useState(PROGRAMMES[0]), [ids, setIds] = useState<string[]>([])
  const machine = machines.find((m) => m.id === machineId), load = weightOf(ids), over = !!machine && load > machine.capacityKg
  const clash = (g: Garment) => incompatible(g, programme)
  const available = garments.filter((g) => g.hubId === hubId)
  return (
    <Modal size="lg" title="Build washing batch" subtitle="Garments from different orders can share a batch when they are compatible" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!ids.length || over} onClick={() => attempt(() => createBatch({ hubId, machineId, programme, garmentIds: ids }), 'Batch created. Start the wash when the machine is loaded.') && onClose()}>Create batch</Button></>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Hub" htmlFor="b-hub"><Select id="b-hub" value={hubId} onChange={(e) => { setHub(e.target.value); setIds([]); setMachine('') }} options={hubs.map((h) => ({ value: h.id, label: h.name }))} /></Field>
        <Field label="Programme" htmlFor="b-prog"><Select id="b-prog" value={programme} onChange={(e) => { const p = e.target.value; setProgramme(p); setIds(ids.filter((i) => { const g = available.find((x) => x.id === i); return g && !incompatible(g, p) })) }} options={PROGRAMMES} /></Field>
        <Field label="Machine" htmlFor="b-mach"><Select id="b-mach" placeholder="Assign later" value={machineId} onChange={(e) => setMachine(e.target.value)} options={machines.filter((m) => m.hubId === hubId).map((m) => ({ value: m.id, label: `${m.name}, ${m.capacityKg} kg${m.status === 'Available' ? '' : ` (${m.status.toLowerCase()})`}`, disabled: m.status === 'Maintenance' }))} /></Field>
      </div>
      <div className="mb-4"><div className="mb-1.5 flex justify-between text-[13px]"><span>{ids.length} garments selected</span><span className={`tnum ${over ? 'font-semibold text-red-700' : ''}`}>{kg(load)}{machine && ` of ${kg(machine.capacityKg)}`}</span></div><Progress label="Batch load" value={load} max={machine?.capacityKg ?? Math.max(load, 1)} tone={over ? 'bad' : 'brand'} />{over && <p className="mt-1.5 text-[13px] text-red-700">Above the rated capacity. Remove garments or choose a larger machine.</p>}</div>
      <DataTable embedded key={hubId} rows={available} pageSize={10} emptyTitle="No sorted garments at this Hub" selection={{ ids, onChange: setIds, disabled: clash }} columns={[{ key: 'c', header: 'Garment ID', cell: (g) => <TagId>{g.code}</TagId>, mobile: 'title' }, { key: 'o', header: 'Order', cell: (g) => <OrderLink id={g.orderId} /> }, { key: 't', header: 'Garment', cell: (g) => `${g.type}, ${g.colour.toLowerCase()}`, sort: (g) => g.colour }, { key: 'r', header: 'Care', cell: (g) => (g.careRestriction ? <span className={clash(g) ? 'text-red-700' : ''}>{g.careRestriction}{clash(g) && ', not compatible'}</span> : '—') }, { key: 'w', header: 'Weight', align: 'right', cell: (g) => kg(g.weightKg), sort: (g) => g.weightKg }]} />
    </Modal>
  )
}

export function Machines() {
  const rows = useScoped('machines'), place = usePlaceName(), hubs = useCollection('locations').filter((l) => l.type === 'Hub'), can = useCan(), batches = useCollection('batches'), [dialog, setDialog] = useState<Machine | 'new' | null>(null)
  const edit = dialog === 'new' ? undefined : dialog
  return (
    <Page actions={can('Production', 'approve') && <Button variant="primary" icon={Plus} onClick={() => setDialog('new')}>Add machine</Button>}><SpokeNotice />
      <DataTable rows={rows} searchText={(m) => `${m.name} ${m.code}`} searchPlaceholder="Machine or code" filters={[{ key: 't', label: 'Type', options: ['Washer', 'Dryer', 'Iron station', 'Dry-clean unit'], match: (m, v) => m.type === v }, { key: 's', label: 'Status', options: ['Available', 'Running', 'Maintenance'], match: (m, v) => m.status === v }]} exportAs={{ name: 'Machine register', module: 'Production' }} columns={[{ key: 'n', header: 'Machine', cell: (m) => <TwoLine top={m.name} bottom={m.code} />, sort: (m) => m.name, mobile: 'title' }, { key: 't', header: 'Type', cell: (m) => m.type }, { key: 'h', header: 'Hub', cell: (m) => place(m.hubId), sort: (m) => place(m.hubId) }, { key: 'c', header: 'Rated capacity', align: 'right', cell: (m) => kg(m.capacityKg), sort: (m) => m.capacityKg }, { key: 'l', header: 'Load now', cell: (m) => { const b = batches.find((x) => x.machineId === m.id && x.status === 'Running'), w = b ? weightOf(b.garmentIds) : 0; return <span className="block min-w-24"><span className="tnum mb-1 block text-[13px]">{b ? kg(w) : '—'}</span><Progress label="Load" value={w} max={m.capacityKg} /></span> } }, { key: 's', header: 'Status', cell: (m) => <StatusBadge status={m.status} />, mobile: 'status' }, { key: 'd', header: 'Last service', cell: (m) => date(m.lastServiceOn), sort: (m) => m.lastServiceOn }]} actions={can('Production', 'approve') ? (m) => [{ label: 'Edit', onClick: () => setDialog(m) }] : undefined} emptyTitle="No machines here" />
      {dialog && <FormDialog title={edit ? `Edit ${edit.name}` : 'Add machine'} subtitle="Machines can only be placed at a Hub" fields={[{ name: 'name', label: 'Name', required: true }, { name: 'code', label: 'Code', required: true }, { name: 'type', label: 'Type', type: 'select', options: ['Washer', 'Dryer', 'Iron station', 'Dry-clean unit'], required: true }, { name: 'hubId', label: 'Hub', type: 'select', options: hubs.map((h) => ({ value: h.id, label: h.name })), required: true }, { name: 'capacityKg', label: 'Rated capacity (kg)', type: 'number', min: 1, required: true, help: 'Batches cannot exceed this.' }, { name: 'status', label: 'Status', type: 'select', options: ['Available', 'Maintenance', ...(edit?.status === 'Running' ? ['Running'] : [])], required: true }, { name: 'lastServiceOn', label: 'Last service', type: 'date', required: true }]} defaults={edit ?? { status: 'Available' }} submitLabel={edit ? 'Save machine' : 'Add machine'} success="Machine saved." onClose={() => setDialog(null)} onSubmit={(v) => { const hub = hubs.find((h) => h.id === v.hubId); rule(hub, 'Choose a Hub.'); rule(!edit || edit.status !== 'Running' || v.status === 'Running', 'Finish the running batch first.'); const row = { name: v.name, code: v.code, type: v.type, hubId: hub.id, cityId: hub.cityId, capacityKg: v.capacityKg, status: v.status, lastServiceOn: v.lastServiceOn }; if (edit) db.update('machines', edit.id, row); else db.insert('machines', { id: newId(), ...row }) }} />}
    </Page>
  )
}
