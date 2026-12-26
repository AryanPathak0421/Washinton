import { Plus, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Badge, Button, Choice, Empty, Input, Loading, Notice, Page, Row, Rows, Search, Select, Sheet, TextArea, Tick, useFeedback, type Tone } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, useMe, usePlaces, useSettled } from '@/lib/data'
import { ago, inr } from '@/lib/format'
import { amount, EXPENSES, newId } from '@/lib/rules'
import type { Expense, List } from '@/lib/types'

const TONE: Record<Expense['status'], Tone> = { Pending: 'amber', 'Awaiting Owner': 'amber', Approved: 'green', Rejected: 'red' }
const TEXT: Record<Expense['status'], string> = { Pending: 'With the manager', 'Awaiting Owner': 'With the Owner', Approved: 'Approved', Rejected: 'Rejected' }
/** What this place spent. The City Manager or the Owner decides in the panel. */
export function Expenses() {
  const [text, setText] = useState(''), q = useSettled(text), { data: me } = useMe(), { name } = usePlaces(), can = useCan(), { data, error, reload } = useApi<List<Expense>>(`/expenses?limit=100&q=${encodeURIComponent(q)}`, 60), [add, setAdd] = useState(false)
  return (
    <Page title="Expenses" back="/more" foot={can('Expenses', 'create') && <Button icon={Plus} onClick={() => setAdd(true)}>Add expense</Button>}>
      <Search label="What it was for, or its number" value={text} onValue={setText} />
      {!data ? <Loading error={error} retry={reload} /> : data.rows.length ? <Rows>{data.rows.map((x) => <Row key={x.id} title={<span className="break-words">{x.description}</span>} note={<><span className="block">{x.category}, {x.paidFrom === 'Cash' ? 'from the drawer' : 'from the bank'}{!me?.locationId && `, ${name(x.locationId)}`}</span><span className="block">{x.code}, {x.raisedBy}, {ago(x.raisedAt)}</span>{x.decisionNote && <span className="block break-words text-ink-soft">{x.decidedBy ? `${x.decidedBy}: ` : ''}{x.decisionNote}</span>}</>} end={<span className="text-right"><span className="tnum block font-bold">{inr(x.amount)}</span><Badge tone={TONE[x.status]}>{TEXT[x.status]}</Badge></span>} />)}</Rows> : <Empty icon={Wallet} title={q ? 'No expense found' : 'No expenses yet'} />}
      {add && <Add onClose={() => setAdd(false)} />}
    </Page>
  )
}
function Add({ onClose }: { onClose: () => void }) {
  const { here, locations } = usePlaces(), [place, setPlace] = useState(''), [category, setCategory] = useState(''), [description, setDescription] = useState(''), [value, setValue] = useState(''), [paidFrom, setFrom] = useState('Cash'), [bill, setBill] = useState(false), [requestId] = useState(newId), { attempt, busy } = useFeedback(), n = amount(value), needsBill = category === 'Local purchase' && !bill
  const send = () => save('POST', '/expenses', { locationId: here?.id ?? place, category, description: description.trim(), amount: n, paidFrom, billAttached: bill, requestId })
  return (
    <Sheet title="Add expense" onClose={onClose}><div className="space-y-5">
      <Input label="Amount" prefix="₹" inputMode="decimal" value={value} onValue={(v) => setValue(v.replace(/[^\d.]/g, ''))} error={value && !n ? 'Enter an amount with at most two decimals.' : ''} />
      <Select label="What kind" value={category} onValue={setCategory} options={EXPENSES} />
      {!here && <Select label="Location" value={place} onValue={setPlace} options={locations.map((l) => ({ value: l.id, label: l.name }))} />}
      <TextArea label="What, from whom and why" rows={2} maxLength={500} value={description} onValue={setDescription} />
      <Choice label="Paid from" options={[{ value: 'Cash', label: 'Cash drawer' }, { value: 'Bank', label: 'Bank' }]} value={paidFrom} onValue={setFrom} />
      {paidFrom === 'Cash' && <p className="-mt-3 text-sm text-ink-mute">The drawer goes down when the expense is approved.</p>}
      <Tick label="I have the bill" note="Keep the paper. The manager may ask for it." checked={bill} onValue={setBill} />
      {needsBill && <Notice tone="amber">A local purchase is only for emergencies and needs the bill.</Notice>}
      <Button className="w-full" busy={busy} disabled={!n || !category || !description.trim() || needsBill || (!here && !place)} onClick={async () => { if (await attempt(send, 'Sent for approval.')) onClose() }}>Send for approval</Button>
    </div></Sheet>
  )
}
