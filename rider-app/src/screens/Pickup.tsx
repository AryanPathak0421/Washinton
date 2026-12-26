import { Clock, Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { ReasonSheet } from '@/components/ReasonSheet'
import { Badge, Button, Card, Fact, Input, Loading, Notice, Page, Sheet, useFeedback } from '@/components/ui'
import { PlaceCard, Where, addressLine } from '@/components/Where'
import { save, useApi } from '@/lib/api'
import { plural, tel, when } from '@/lib/format'
import { pickupTask, usePlaces } from '@/lib/tasks'
import type { Pickup } from '@/lib/types'
import { useStart } from '@/lib/start'

const REASONS = ['Customer not available', 'Phone not answered', 'Address not found', 'Customer asked to reschedule', 'Garments not ready']
export function PickupScreen() {
  const { id } = useParams(), path = `/pickups/${id}`, { data: p, error, reload } = useApi<Pickup>(path, 30), { place, support } = usePlaces(), { busy } = useFeedback(), { start, label } = useStart(), [ask, setAsk] = useState<'collect' | 'fail' | null>(null)
  if (!p) return <Page title="Pickup" back="/"><Loading error={error} retry={reload} /></Page>
  const t = pickupTask(p), going = p.status === 'On the way', carrying = p.status === 'Picked up', wrong = carrying && p.bag!.received !== null && p.bag!.received !== p.bag!.bags
  return (
    <Page title={p.code} back="/" foot={p.status === 'Assigned' ? <Button busy={busy} onClick={() => start(path)}>{label('Start')}</Button> : going ? <><Button look="plain" onClick={() => setAsk('fail')}>Not possible</Button><Button onClick={() => setAsk('collect')}>Collected</Button></> : undefined}>
      <div className="flex items-center justify-between gap-3"><Badge tone={t.tone}>{t.text}</Badge><p className="flex items-center gap-1.5 text-sm font-semibold"><Clock className="size-4 text-ink-mute" aria-hidden />{when(p.scheduledAt)}</p></div>
      {carrying && <section className="rounded-2xl bg-brand-900 p-5 text-center text-white"><p className="font-semibold text-brand-100">Show this at the Hub</p><p className="tnum my-1 text-3xl font-bold tracking-wide break-all">{p.bag!.code}</p><p className="text-brand-100">{plural(p.bag!.bags, 'bag')}, {p.estWeightKg} kg</p></section>}
      {wrong && <Notice tone="red" action={support && <Button look="plain" href={tel(support)} className="min-h-10 px-4 text-sm">Call the office</Button>}>You brought {plural(p.bag!.bags, 'bag')}, but the Hub counted {p.bag!.received}. Count again together.</Notice>}
      {carrying && !wrong && <Notice>The Hub counts the bags and accepts them in their own account. After that, this stop is done.</Notice>}
      {p.failReason && <Notice tone="amber">{p.failReason}</Notice>}
      {carrying ? <PlaceCard label="Take to" place={place(p.hubId)} /> : <Where label="Collect from" name={p.customer.name} address={addressLine(p.address)} phone={p.customer.mobile} point={p.address} />}
      <Card title={carrying ? 'What you carry' : 'What to collect'}><dl className="space-y-2"><Fact label="Service">{p.services.join(', ')}</Fact>{p.bag && <Fact label="Bags">{p.bag.bags}</Fact>}{p.estWeightKg !== null && <Fact label="Weight">{p.estWeightKg} kg</Fact>}{carrying && <Fact label="Customer">{p.customer.name}</Fact>}</dl></Card>
      {ask === 'collect' && <CollectSheet path={path} onClose={() => setAsk(null)} />}
      {ask === 'fail' && <ReasonSheet title="Why could you not collect?" reasons={REASONS} onClose={() => setAsk(null)} send={(reason) => save('POST', `${path}/fail`, { reason })} />}
    </Page>
  )
}
function CollectSheet({ path, onClose }: { path: string; onClose: () => void }) {
  const [weight, setWeight] = useState(''), [bags, setBags] = useState(1), [checked, setChecked] = useState(false), { attempt, busy } = useFeedback()
  const kg = Number(weight.replace(',', '.')), bad = !weight.trim() ? 'Weigh the bags and enter the weight.' : !(kg >= 0.01 && kg <= 2000) ? 'Enter a weight in kg, like 4.5.' : ''
  const send = async () => { setChecked(true); if (!bad && (await attempt(() => save('POST', `${path}/collect`, { weightKg: Math.round(kg * 100) / 100, bags }), 'Collected. Take it to the Hub.'))) onClose() }
  const step = 'grid size-13 place-items-center rounded-xl border border-line-strong bg-white disabled:opacity-40'
  return (
    <Sheet title="What did you collect?" onClose={onClose}><form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <Input label="Weight in kg" inputMode="decimal" autoFocus maxLength={7} placeholder="4.5" value={weight} onValue={(v) => setWeight(v.replace(/[^\d.,]/g, ''))} error={checked ? bad : ''} />
      <div role="group" aria-label="Number of bags"><p className="mb-1.5 text-sm font-semibold">Number of bags</p><div className="flex items-center gap-4"><button type="button" aria-label="One bag less" disabled={bags <= 1} onClick={() => setBags(bags - 1)} className={step}><Minus className="size-5" aria-hidden /></button><output className="tnum w-10 text-center text-2xl font-bold">{bags}</output><button type="button" aria-label="One bag more" disabled={bags >= 100} onClick={() => setBags(bags + 1)} className={step}><Plus className="size-5" aria-hidden /></button></div></div>
      <Notice>Do not promise a price. The Hub checks the clothes and sends the quotation.</Notice>
      <Button type="submit" className="w-full" busy={busy}>Save</Button>
    </form></Sheet>
  )
}
