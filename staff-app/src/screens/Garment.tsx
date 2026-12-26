import { Check, Printer, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Photos } from '@/components/Photo'
import { Badge, Button, Card, Choice, Confirm, Fact, Input, Loading, Notice, Page, ReasonSheet, Row, Rows, Sheet, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { isManager, useCan, useMe } from '@/lib/data'
import { ago } from '@/lib/format'
import { needsWash, next, QC_REASONS, what } from '@/lib/rules'
import type { GarmentFull, OrderFull } from '@/lib/types'

/** One garment, and the one thing that can be done with it now. This is what a scanned label opens. */
export function GarmentScreen() {
  const { id } = useParams(), { data: g, error, reload } = useApi<GarmentFull>(`/garments/${id}`), can = useCan(), { data: me } = useMe(), { data: o } = useApi<OrderFull>(g && can('Orders') ? `/orders/${g.orderId}` : null), { attempt, busy, say } = useFeedback(), navigate = useNavigate(), [sheet, setSheet] = useState<'fail' | 'again' | 'hold' | 'release' | 'print' | null>(null)
  if (!g) return <Page title="Garment" back="/"><Loading error={error} retry={reload} /></Page>
  const here = !me?.locationId || me.locationId === g.hubId, qc = here && can('Quality control', 'edit') && g.standardStage === 'QC', to = here && can('Production', 'edit') ? next(g) : undefined, early = !g.code && here && can('Garments', 'edit') && !o?.closedAt
  const foot = qc && g.qcStatus === 'Pending' ? <><Button look="danger" icon={X} onClick={() => setSheet('fail')}>Not good</Button><Button icon={Check} busy={busy} onClick={() => attempt(() => save('POST', `/garments/${g.id}/qc`, { passed: true }), `${g.code} passed. Next: packing.`)}>Good</Button></>
    : qc && g.qcStatus === 'Failed' && (g.qcAttempts < 2 || isManager(me)) ? <Button onClick={() => setSheet('again')}>Do it again</Button>
    : to ? <Button busy={busy} onClick={() => attempt(() => save('POST', '/production/move', { garmentIds: [g.id], from: g.stage }), `Moved to ${to === 'QC' ? 'quality check' : 'finishing'}.`)}>Move to {to === 'QC' ? 'quality check' : 'finishing'}</Button>
    : here && can('Production', 'create') && needsWash(g) && g.code ? <Button onClick={() => navigate('/batches/new', { state: { ids: [g.id] } })}>Start a wash batch with it</Button>
    : here && g.batchId && can('Production') ? <Button look="plain" to={`/batches/${g.batchId}`}>Open its wash batch</Button>
    : here && g.standardStage === 'Folding / Packing' && can('Production', 'edit') ? <Button to={`/packing/${g.orderId}`}>Pack its order</Button>
    : early && g.stage === 'Inspection' && o?.stage === 'Inspection' ? <Button to={`/garments/${g.id}/inspect`}>{g.inspected ? 'Change the inspection' : 'Inspect it'}</Button> : undefined
  return (
    <Page title={g.code ?? `Garment ${g.number}`} back={`/orders/${g.orderId}`} foot={foot} action={<Badge tone={g.stage === 'Held' || (g.standardStage === 'QC' && g.qcStatus === 'Failed') ? 'red' : g.stage === 'Ready' ? 'green' : 'blue'}>{g.stage}</Badge>}>
      {g.stage === 'Held' && <Notice tone="red">On hold: {g.holdReason}</Notice>}
      {g.standardStage === 'QC' && g.qcStatus === 'Failed' && <Notice tone="red">Quality check failed: {g.qcReason}.{g.qcAttempts >= 2 && !isManager(me) && ' It failed twice, so the City Manager decides what happens.'}</Notice>}
      {g.careRestriction && <Notice tone="amber">{g.careRestriction}</Notice>}
      <Card><p className="text-lg font-bold">{what(g)}</p><p className="text-ink-soft">{g.service}{g.inspected && `, ${g.weightKg} kg`}</p>{g.condition && <p className="mt-2">{g.condition}</p>}{g.photos.length > 0 && <div className="mt-3"><Photos g={g} /></div>}</Card>
      <Rows><Row title={o ? `Order ${o.code}` : 'Its order'} note={o?.customer.name} to={`/orders/${g.orderId}`} />{g.code && can('Garments', 'edit') && here && <Row icon={Printer} title="Print the label again" note={`Printed ${g.qrPrints} ${g.qrPrints === 1 ? 'time' : 'times'}`} onClick={() => setSheet('print')} />}{early && g.stage !== 'Held' && <Row title="Put on hold" note="Something has to be asked first" onClick={() => setSheet('hold')} />}{g.stage === 'Held' && here && can('Garments', 'edit') && <Row title="Take off hold" onClick={() => setSheet('release')} />}</Rows>
      <Card title="What happened"><dl className="mb-3 space-y-2"><Fact label="In this stage">{ago(g.stageSince)}</Fact>{g.qcAttempts > 0 && <Fact label="Quality checks">{g.qcAttempts}</Fact>}</dl><ol className="space-y-3 border-t pt-3">{g.history.toReversed().map((e, i) => <li key={i}><p className="font-medium">{e.title}</p>{e.note && <p className="text-sm text-ink-soft">{e.note}</p>}<p className="text-sm text-ink-mute">{ago(e.at)}, {e.by}</p></li>)}{!g.history.length && <li className="text-ink-mute">Nothing yet.</li>}</ol></Card>
      {sheet === 'fail' && <Fail g={g} onClose={() => setSheet(null)} />}
      {sheet === 'again' && <Again g={g} onClose={() => setSheet(null)} />}
      {sheet === 'hold' && <ReasonSheet title="Put this garment on hold?" label="What has to be asked" yes="Put on hold" help="The rest of the order goes on. A quotation that was already made has to be made again." onClose={() => setSheet(null)} run={(reason) => attempt(() => save('POST', `/garments/${g.id}/hold`, { reason }), 'On hold.')} />}
      {sheet === 'release' && <Confirm title="Take it off hold?" yes="Take off hold" onClose={() => setSheet(null)} run={() => attempt(async () => { const r = await save<{ linkedOrderId: string | null }>('POST', `/garments/${g.id}/release`); say(r.linkedOrderId ? 'The other garments are already in production, so this one has its own order now.' : 'Back in the inspection.'); if (r.linkedOrderId) navigate(`/orders/${r.linkedOrderId}`, { replace: true }) })}>It goes back to the inspection and needs a price.</Confirm>}
      {sheet === 'print' && <Confirm title="Print the label again?" yes="Print again" onClose={() => setSheet(null)} run={async () => { const ok = await attempt(() => save('POST', `/garments/${g.id}/reprint`)); if (ok) navigate(`/orders/${g.orderId}/labels?only=${g.id}`); return ok }}>The code stays the same, and the reprint is noted.</Confirm>}
    </Page>
  )
}
function Fail({ g, onClose }: { g: GarmentFull; onClose: () => void }) {
  const [reason, setReason] = useState<string | null>(null), { attempt, busy } = useFeedback()
  return <Sheet title="What is wrong?" onClose={onClose}><div className="space-y-5"><Choice label="What is wrong" className="flex-col *:min-h-13 *:text-left" options={QC_REASONS.map((r) => ({ value: r, label: r }))} value={reason} onValue={setReason} /><Button look="danger" className="w-full" busy={busy} disabled={!reason} onClick={async () => { if (await attempt(() => save('POST', `/garments/${g.id}/qc`, { passed: false, reason }), 'Noted as not good.')) onClose() }}>Save</Button></div></Sheet>
}
const AGAIN = [{ value: 'Sorting', label: 'Wash again' }, { value: 'Drying', label: 'Dry again' }, { value: 'Finishing / Ironing', label: 'Iron again' }]
function Again({ g, onClose }: { g: GarmentFull; onClose: () => void }) {
  const [to, setTo] = useState<string | null>(null), [note, setNote] = useState(''), { attempt, busy } = useFeedback()
  return <Sheet title="What should be done again?" onClose={onClose}><div className="space-y-5"><Choice label="Again from" className="flex-col *:min-h-13 *:text-left" options={AGAIN} value={to} onValue={setTo} /><Input label="Note for the team (optional)" value={note} maxLength={500} onValue={setNote} /><Button className="w-full" busy={busy} disabled={!to} onClick={async () => { if (await attempt(() => save('POST', `/garments/${g.id}/reprocess`, { to, note: note.trim() }), 'Back on the floor.')) onClose() }}>Send back</Button></div></Sheet>
}
