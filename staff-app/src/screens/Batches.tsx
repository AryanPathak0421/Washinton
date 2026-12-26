import { Play, Plus, WashingMachine } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Badge, Button, Card, Choice, Confirm, Empty, Fact, Loading, Notice, Page, Row, Rows, Select, Tabs, Tick, useFeedback, type Tone } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan } from '@/lib/data'
import { ago, dayTime, plural } from '@/lib/format'
import { needsWash, PROGRAMMES, suits, total, what } from '@/lib/rules'
import type { Batch, Garment, List, Machine } from '@/lib/types'
import { GarmentRow } from './Orders'

const TONE: Record<Batch['status'], Tone> = { Building: 'amber', Running: 'blue', Completed: 'green', Cancelled: 'grey' }
const TEXT: Record<Batch['status'], string> = { Building: 'To start', Running: 'Washing', Completed: 'Done', Cancelled: 'Cancelled' }
export function Batches() {
  const can = useCan(), [show, setShow] = useState<'open' | 'Completed'>('open'), a = useApi<List<Batch>>(`/batches?limit=${show === 'open' ? 100 : 30}&status=${show === 'open' ? 'Running' : show}`, 30), b = useApi<List<Batch>>(show === 'open' ? '/batches?limit=100&status=Building' : null, 30), { data: machines } = useApi<Machine[]>('/machines'), rows = [...(b.data?.rows ?? []), ...(a.data?.rows ?? [])]
  return (
    <Page title="Wash batches" back="/floor" foot={can('Production', 'create') && <Button icon={Plus} to="/batches/new">New wash batch</Button>}>
      <Tabs label="Show" options={[{ value: 'open', label: 'Now' }, { value: 'Completed', label: 'Done' }]} value={show} onValue={setShow} />
      {!a.data || (show === 'open' && !b.data) ? <Loading error={a.error ?? b.error} retry={() => { void a.reload(); void b.reload() }} /> : rows.length ? <Rows>{rows.map((x) => <Row key={x.id} to={`/batches/${x.id}`} icon={WashingMachine} title={machines?.find((m) => m.id === x.machineId)?.name ?? x.code} note={<><span className="tnum">{x.programme}, {plural(x.garmentIds.length, 'garment')}, {x.weightKg} kg</span><span className="block">{x.status === 'Running' ? `Started ${ago(x.startedAt!)}` : x.status === 'Completed' ? `Done ${ago(x.completedAt!)}` : x.code}</span></>} end={<Badge tone={TONE[x.status]}>{TEXT[x.status]}</Badge>} />)}</Rows> : <Empty icon={WashingMachine} title={show === 'open' ? 'No machine is washing' : 'No batch is done yet'} />}
    </Page>
  )
}
/** Garments of different orders can share a batch. Each keeps its own label. */
export function NewBatch() {
  const given = (useLocation().state as { ids?: string[] } | null)?.ids ?? [], navigate = useNavigate(), { attempt, busy } = useFeedback(), { data, error, reload } = useApi<List<Garment>>('/garments?stage=Sorting&limit=200'), { data: machines } = useApi<Machine[]>('/machines')
  const [programme, setProgramme] = useState(PROGRAMMES[0]!), [machineId, setMachine] = useState(''), [ids, setIds] = useState(given)
  if (!data || !machines) return <Page title="New wash batch" back="/batches"><Loading error={error} retry={reload} /></Page>
  const list = data.rows.filter(needsWash), hubId = list.find((g) => ids.includes(g.id))?.hubId ?? list[0]?.hubId, chosen = list.filter((g) => ids.includes(g.id) && suits(g, programme) && g.hubId === hubId), kg = total(chosen.map((g) => g.weightKg)), usable = machines.filter((m) => m.hubId === hubId && m.type === (programme === 'Dry clean' ? 'Dry-clean unit' : 'Washer')), machine = usable.find((m) => m.id === machineId), over = !!machine && kg > machine.capacityKg, free = list.filter((g) => g.hubId === hubId && suits(g, programme))
  const send = async () => {
    let id = ''
    if (await attempt(async () => { id = (await save<Batch>('POST', '/batches', { garmentIds: chosen.map((g) => g.id), programme, machineId: machineId || null })).id }, 'Batch made. Start it when the machine is loaded.')) navigate(`/batches/${id}`, { replace: true })
  }
  return (
    <Page title="New wash batch" back="/batches" foot={list.length > 0 && <Button busy={busy} disabled={!chosen.length || over || !machine} onClick={send}>Make batch, {kg} kg</Button>}>
      {!list.length ? <Empty icon={WashingMachine} title="Nothing to wash">Garments show up here when their labels are made.</Empty> : <>
        <div><p className="mb-2 text-sm font-semibold">Programme</p><Choice label="Programme" className="flex-wrap" options={PROGRAMMES.map((p) => ({ value: p, label: p }))} value={programme} onValue={(p) => { setProgramme(p); setMachine('') }} /></div>
        <Select label="Machine" value={machineId} onValue={setMachine} options={usable.map((m) => ({ value: m.id, label: `${m.name}, up to ${m.capacityKg} kg${m.status === 'Maintenance' ? ' (in repair)' : m.status === 'Running' ? ' (washing now)' : ''}`, off: m.status === 'Maintenance' }))} error={over ? `${kg} kg is too much. ${machine.name} takes up to ${machine.capacityKg} kg.` : ''} help={usable.length ? undefined : 'No machine at this Hub runs this programme.'} />
        <Card title={`Garments (${chosen.length})`} action={<Button look="quiet" className="-my-2 -mr-3 min-h-10 px-3" onClick={() => setIds(chosen.length === free.length ? [] : free.map((g) => g.id))}>{chosen.length === free.length ? 'None' : 'All'}</Button>}><div className="space-y-4">{list.filter((g) => g.hubId === hubId).map((g) => suits(g, programme) ? <Tick key={g.id} label={what(g)} note={`${g.code}, ${g.weightKg} kg${g.careRestriction ? `, ${g.careRestriction.toLowerCase()}` : ''}`} checked={ids.includes(g.id)} onValue={(on) => setIds(on ? [...ids, g.id] : ids.filter((i) => i !== g.id))} /> : <p key={g.id} className="pl-8.5 text-ink-mute">{what(g)}<span className="block text-sm">{g.code}: {g.careRestriction.toLowerCase()}, not for this programme</span></p>)}</div></Card>
      </>}
    </Page>
  )
}
export function BatchScreen() {
  const { id } = useParams(), { data: b, error, reload } = useApi<Batch>(`/batches/${id}`, 30), open = b?.status === 'Building' || b?.status === 'Running', { data: garments } = useApi<List<Garment>>(open ? `/garments?batchId=${id}&limit=200` : null), { data: machines } = useApi<Machine[]>('/machines'), can = useCan(), { attempt, busy } = useFeedback(), [cancel, setCancel] = useState(false)
  if (!b) return <Page title="Wash batch" back="/batches"><Loading error={error} retry={reload} /></Page>
  const machine = machines?.find((m) => m.id === b.machineId), edit = can('Production', 'edit')
  return (
    <Page title={b.code} back="/batches" action={<Badge tone={TONE[b.status]}>{TEXT[b.status]}</Badge>} foot={edit && (b.status === 'Building' ? <Button icon={Play} busy={busy} onClick={() => attempt(() => save('POST', `/batches/${b.id}/start`), 'Washing.')}>Start the wash</Button> : b.status === 'Running' && <Button busy={busy} onClick={() => attempt(() => save('POST', `/batches/${b.id}/complete`), 'Done. The garments are in drying now.')}>Wash is done</Button>)}>
      <Card><p className="text-lg font-bold">{b.programme}</p><dl className="mt-2 space-y-2"><Fact label="Machine">{machine?.name ?? 'Not chosen'}</Fact><Fact label="Load">{b.weightKg} kg{machine && ` of ${machine.capacityKg} kg`}</Fact><Fact label="Garments">{b.garmentIds.length}</Fact><Fact label="Made by">{b.createdBy}</Fact>{b.startedAt && <Fact label="Started">{dayTime(b.startedAt)}</Fact>}{b.completedAt && <Fact label="Done">{dayTime(b.completedAt)}</Fact>}</dl></Card>
      {b.status === 'Building' && machine?.status === 'Running' && <Notice tone="amber">{machine.name} is still washing another batch.</Notice>}
      {garments && <Rows>{garments.rows.map((g) => <GarmentRow key={g.id} g={g} />)}</Rows>}
      {edit && b.status === 'Building' && <Button look="danger" className="w-full" onClick={() => setCancel(true)}>Cancel this batch</Button>}
      {cancel && <Confirm title="Cancel this batch?" yes="Cancel batch" danger onClose={() => setCancel(false)} run={() => attempt(() => save('POST', `/batches/${b.id}/cancel`), 'Batch cancelled.')}>Its garments go back to sorting.</Confirm>}
    </Page>
  )
}
