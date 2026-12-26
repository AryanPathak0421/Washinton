import { Bike } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Card, Confirm, Fact, Input, Loading, Notice, Page, Row, Rows, Select, TextArea, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, useMe } from '@/lib/data'
import { date, inr, isoDay } from '@/lib/format'
import { amount, total } from '@/lib/rules'
import type { Closing, Drawer, List, Rider } from '@/lib/types'

/** What the drawer should hold, cash that riders bring back, and the count at the end of the day. */
export function Cash() {
  const { data: me } = useMe(), { data, error, reload } = useApi<Drawer[]>('/cash-drawers'), [pick, setPick] = useState(''), can = useCan(), riders = (useApi<Rider[]>(can('Delivery') ? '/riders' : null, 60).data ?? []).filter((r) => r.cashInHand > 0), [take, setTake] = useState<Rider | null>(null), { attempt } = useFeedback()
  const d = data?.find((x) => x.locationId === (me?.locationId ?? pick)), { data: past } = useApi<List<Closing>>(d ? `/cash-closings?limit=7&locationId=${d.locationId}` : null)
  if (!data) return <Page title="Cash" back="/more"><Loading error={error} retry={reload} /></Page>
  const closed = past?.rows.find((c) => c.date === isoDay())
  return (
    <Page title="Cash" back="/more">
      {me && !me.locationId && <Select label="Store" value={pick} onValue={setPick} options={data.map((x) => ({ value: x.locationId, label: x.locationName }))} />}
      {d && <>
        <Card><p className="text-ink-mute">Should be in the drawer</p><p className="tnum text-3xl font-bold">{inr(d.expected)}</p><dl className="mt-3 space-y-2 border-t pt-3"><Fact label="At the last count">{inr(d.opening)}</Fact><Fact label="From customers">{inr(d.receipts)}</Fact><Fact label="From riders">{inr(d.riderCash)}</Fact>{d.expenses > 0 && <Fact label="Expenses">− {inr(d.expenses)}</Fact>}{d.refunds > 0 && <Fact label="Refunds">− {inr(d.refunds)}</Fact>}</dl></Card>
        {riders.length > 0 && <section><h2 className="mb-2 font-bold">Riders with cash</h2><Rows>{riders.map((r) => <Row key={r.id} icon={Bike} title={r.name} note="Tap when they hand it in" end={<span className="tnum font-bold">{inr(r.cashInHand)}</span>} onClick={() => setTake(r)} />)}</Rows></section>}
        {closed ? <Notice tone={closed.status === 'Closed' ? 'green' : 'amber'}>Today is closed. {closed.closedBy} counted {inr(closed.actual)}{closed.actual !== closed.expected ? `, expected ${inr(closed.expected)}` : ''}. Cash from now on counts for tomorrow.</Notice> : past && <Close key={d.locationId} d={d} />}
        {!!past?.rows.length && <Card title="Last days"><ul className="space-y-3">{past.rows.map((c) => <li key={c.id} className="flex items-start justify-between gap-3"><span className="min-w-0">{date(`${c.date}T06:00:00Z`)}<span className="block break-words text-sm text-ink-mute">{c.note || c.closedBy}</span></span><span className="shrink-0 text-right"><span className="tnum block font-semibold">{inr(c.actual)}</span>{c.actual !== c.expected && <Badge tone="amber">{c.actual > c.expected ? `${inr(total([c.actual, -c.expected]))} over` : `${inr(total([c.expected, -c.actual]))} short`}</Badge>}</span></li>)}</ul></Card>}
      </>}
      {take && <Confirm title={`Take ${inr(take.cashInHand)} from ${take.name}?`} yes="I have it" onClose={() => setTake(null)} run={() => attempt(() => save('POST', `/riders/${take.id}/cash`, { amount: take.cashInHand, locationId: d?.locationId ?? null }), 'Added to the drawer.')}>Count it first. It has to be the full amount.</Confirm>}
    </Page>
  )
}
function Close({ d }: { d: Drawer }) {
  const [counted, setCounted] = useState(''), [moved, setMoved] = useState(''), [note, setNote] = useState(''), [sure, setSure] = useState(false), { attempt } = useFeedback()
  const actual = amount(counted), out = moved ? amount(moved) : 0, expected = total([d.expected, -(out ?? 0)]), differs = actual !== null && out !== null && actual !== expected
  // Expenses paid from someone's own pocket can take the drawer below zero. The day can still be closed.
  const tooMuch = !!out && out > d.expected
  return (
    <Card title="Close the day"><div className="space-y-5">
      <Input label="Taken to the bank or office (optional)" prefix="₹" inputMode="decimal" value={moved} onValue={(v) => setMoved(v.replace(/[^\d.]/g, ''))} error={out === null ? 'Use a number with at most two decimals.' : tooMuch ? `The drawer has only ${inr(Math.max(0, d.expected))}.` : ''} />
      <Input label="Counted in the drawer now" prefix="₹" inputMode="decimal" value={counted} onValue={(v) => setCounted(v.replace(/[^\d.]/g, ''))} help={out ? `${inr(expected)} should be left.` : undefined} />
      {differs && <><Notice tone="amber">{inr(Math.abs(total([actual, -expected])))} {actual > expected ? 'too much' : 'missing'}. Count again, or explain it.</Notice><TextArea label="What happened" value={note} maxLength={500} onValue={setNote} /></>}
      <Button className="w-full" disabled={actual === null || out === null || tooMuch || (differs && !note.trim())} onClick={() => setSure(true)}>Close the day</Button>
      {sure && <Confirm title="Close today’s cash?" yes="Close the day" onClose={() => setSure(false)} run={() => attempt(() => save('POST', '/cash-closings', { locationId: d.locationId, actual, transfers: out, note: note.trim() }), 'Today is closed.')}>You counted {inr(actual!)}. A closed day cannot be changed.</Confirm>}
    </div></Card>
  )
}
