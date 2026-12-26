import { Boxes, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Choice, Confirm, Empty, Input, Loading, Page, Row, Rows, Search, Select, Sheet, Tabs, TextArea, useFeedback, type Tone } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, useMe, usePlaces, useSettled } from '@/lib/data'
import { ago } from '@/lib/format'
import { amount, newId } from '@/lib/rules'
import type { Item, List, Stock, StockRequest } from '@/lib/types'

const TONE: Record<StockRequest['status'], Tone> = { Requested: 'amber', Approved: 'blue', Dispatched: 'blue', Received: 'green', Rejected: 'red' }
const TEXT: Record<StockRequest['status'], string> = { Requested: 'Waiting for approval', Approved: 'Approved', Dispatched: 'On the way', Received: 'Received', Rejected: 'Rejected' }
export function StockScreen() {
  const [p, setP] = useSearchParams(), asks = p.get('show') === 'requests', { data: me } = useMe(), can = useCan(), [text, setText] = useState(''), q = useSettled(text), here = me?.locationId ? `&placeId=${me.locationId}` : '', s = useApi<List<Stock>>(asks ? null : `/stock?limit=200${here}&q=${encodeURIComponent(q)}`), r = useApi<List<StockRequest>>('/stock/requests?limit=60', 60), [open, setOpen] = useState<Stock | null>(null), [ask, setAsk] = useState<string | null>(null), [take, setTake] = useState<StockRequest | null>(null), { attempt } = useFeedback()
  const mine = r.data?.rows.filter((x) => !me?.locationId || x.toId === me.locationId), coming = mine?.filter((x) => x.status === 'Dispatched').length
  return (
    <Page title="Stock" back="/more" foot={can('Inventory', 'create') && <Button icon={Plus} onClick={() => setAsk('')}>Ask for supplies</Button>}>
      <Tabs label="Show" options={[{ value: 'stock', label: 'What we have' }, { value: 'requests', label: `Asked for${coming ? ` (${coming} coming)` : ''}` }]} value={asks ? 'requests' : 'stock'} onValue={(v) => setP(v === 'requests' ? { show: 'requests' } : {}, { replace: true })} />
      {asks ? !mine ? <Loading error={r.error} retry={r.reload} /> : mine.length ? <Rows>{mine.map((x) => <Row key={x.id} title={`${x.qty} ${x.unit} ${x.itemName}`} note={<>{x.requestedBy}, {ago(x.requestedAt)}{x.decisionNote && <span className="block">{x.decisionNote}</span>}</>} end={<Badge tone={TONE[x.status]}>{TEXT[x.status]}</Badge>} onClick={x.status === 'Dispatched' && can('Inventory', 'create') ? () => setTake(x) : undefined} />)}</Rows> : <Empty icon={Boxes} title="Nothing asked for" /> : <>
        <Search label="Find an item" value={text} onValue={setText} />
        {!s.data ? <Loading error={s.error} retry={s.reload} /> : s.data.rows.length ? <Rows>{s.data.rows.toSorted((a, b) => Number(b.low) - Number(a.low)).map((x) => <Row key={`${x.itemId}${x.placeId}`} title={x.name} note={me?.locationId ? x.category : x.placeName} end={<span className="text-right"><span className="tnum block font-bold">{x.qty} {x.unit}</span>{x.low && <Badge tone="red">Low</Badge>}</span>} onClick={can('Inventory', 'create') ? () => setOpen(x) : undefined} />)}</Rows> : <Empty icon={Boxes} title="No stock here">{q ? undefined : 'Nothing is recorded at this location yet.'}</Empty>}
      </>}
      {open && <Use s={open} onClose={() => setOpen(null)} onAsk={() => { setAsk(open.itemId); setOpen(null) }} />}
      {ask !== null && <Ask itemId={ask} onClose={() => setAsk(null)} />}
      {take && <Confirm title="Did it arrive?" yes="Yes, received" onClose={() => setTake(null)} run={() => attempt(() => save('POST', `/stock/requests/${take.id}/receive`), 'Added to the stock.')}>{take.qty} {take.unit} {take.itemName} from {take.fromName}. Count it first.</Confirm>}
    </Page>
  )
}
const WHY = [{ value: 'Consumption', label: 'Used' }, { value: 'Damaged', label: 'Damaged' }, { value: 'Expired', label: 'Expired' }, { value: 'Missing', label: 'Missing' }]
function Use({ s, onClose, onAsk }: { s: Stock; onClose: () => void; onAsk: () => void }) {
  const [type, setType] = useState('Consumption'), [qty, setQty] = useState(''), [reason, setReason] = useState(''), [requestId] = useState(newId), { attempt, busy } = useFeedback(), n = amount(qty), over = n !== null && n > s.qty
  return (
    <Sheet title={s.name} onClose={onClose}><div className="space-y-5">
      <p className="tnum text-2xl font-bold">{s.qty} {s.unit}{s.minQty > 0 && <span className="text-base font-normal text-ink-mute"> (at least {s.minQty})</span>}</p>
      <Button look="plain" className="w-full" onClick={onAsk}>Ask for more</Button>
      <div className="space-y-4 border-t pt-4"><p className="font-bold">Take some out</p>
        <Choice label="Why" className="flex-wrap" options={WHY} value={type} onValue={setType} />
        <Input label={`How much (${s.unit})`} inputMode="decimal" value={qty} onValue={(v) => setQty(v.replace(/[^\d.]/g, ''))} error={over ? `Only ${s.qty} ${s.unit} is here.` : ''} />
        <TextArea label={type === 'Consumption' ? 'What for' : 'What happened'} rows={2} maxLength={500} value={reason} onValue={setReason} />
        <Button className="w-full" busy={busy} disabled={!n || over || !reason.trim()} onClick={async () => { if (await attempt(() => save('POST', '/stock/adjustments', { itemId: s.itemId, placeId: s.placeId, type, qty: n, reason: reason.trim(), requestId }), 'Stock updated.')) onClose() }}>Save</Button></div>
    </div></Sheet>
  )
}
function Ask({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { data: me } = useMe(), { locations } = usePlaces(), { data: items } = useApi<List<Item>>('/items?limit=200'), [item, setItem] = useState(itemId), [place, setPlace] = useState(me?.locationId ?? ''), [qty, setQty] = useState(''), [note, setNote] = useState(''), [requestId] = useState(newId), { attempt, busy } = useFeedback(), chosen = items?.rows.find((i) => i.id === item), n = amount(qty)
  return (
    <Sheet title="Ask for supplies" onClose={onClose}><div className="space-y-5">
      <Select label="Item" value={item} onValue={setItem} options={(items?.rows ?? []).filter((i) => i.status === 'Active').map((i) => ({ value: i.id, label: i.name }))} />
      {!me?.locationId && <Select label="For" value={place} onValue={setPlace} options={locations.map((l) => ({ value: l.id, label: l.name }))} />}
      <Input label={`How much${chosen ? ` (${chosen.unit})` : ''}`} inputMode="decimal" value={qty} onValue={(v) => setQty(v.replace(/[^\d.]/g, ''))} />
      <Input label="Note (optional)" value={note} maxLength={500} onValue={setNote} />
      <Button className="w-full" busy={busy} disabled={!item || !place || !n} onClick={async () => { if (await attempt(() => save('POST', '/stock/requests', { itemId: item, toId: place, qty: n, note: note.trim(), requestId }), 'Asked. You see the answer under “Asked for”.')) onClose() }}>Send request</Button>
    </div></Sheet>
  )
}
