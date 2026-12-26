import { Clock } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Otp } from '@/components/Otp'
import { ReasonSheet } from '@/components/ReasonSheet'
import { Badge, Button, Card, Fact, Input, Loading, Notice, Page, Sheet, useFeedback } from '@/components/ui'
import { PlaceCard, Where, addressLine } from '@/components/Where'
import { save, useApi } from '@/lib/api'
import { dayTime, inr, tel, when } from '@/lib/format'
import { useStart } from '@/lib/start'
import { deliveryTask, usePlaces } from '@/lib/tasks'
import type { Delivery } from '@/lib/types'

const REASONS = ['Customer not available', 'Phone not answered', 'Address not found', 'Payment not ready', 'Customer refused delivery']
export function DeliveryScreen() {
  const { id } = useParams(), path = `/deliveries/${id}`, { data: d, error, reload } = useApi<Delivery>(path, 30), { place, support } = usePlaces(), { busy } = useFeedback(), { start, label } = useStart(), [ask, setAsk] = useState<'done' | 'fail' | null>(null)
  if (!d) return <Page title="Delivery" back="/"><Loading error={error} retry={reload} /></Page>
  const t = deliveryTask(d), ready = d.status === 'Scheduled', out = d.status === 'Out for delivery', unpaid = d.due > 0 && d.customer.type === 'Retail', call = support && <Button look="plain" href={tel(support)} className="min-h-10 px-4 text-sm">Call the office</Button>, last = d.attempts.at(-1)
  return (
    <Page title={d.orderCode} back="/" foot={ready ? <Button busy={busy} disabled={unpaid} onClick={() => start(path)}>{label('Start')}</Button> : out ? <><Button look="plain" onClick={() => setAsk('fail')}>Not possible</Button><Button onClick={() => setAsk('done')}>Hand over</Button></> : undefined}>
      <div className="flex items-center justify-between gap-3"><Badge tone={t.tone}>{t.text}</Badge>{d.scheduledAt && !d.deliveredAt && <p className="flex items-center gap-1.5 text-sm font-semibold"><Clock className="size-4 text-ink-mute" aria-hidden />{when(d.scheduledAt)}</p>}</div>
      {ready && unpaid && <Notice tone="amber" action={call}>{inr(d.due)} is still due. The order can leave only after the store has recorded the payment.</Notice>}
      {out && !d.otpIssued && <Notice tone="amber" action={call}>The customer has no OTP yet. Ask the office to send one.</Notice>}
      {last && !d.deliveredAt && <Notice tone="amber">Last try: {last.reason}. {dayTime(last.at)}.</Notice>}
      {ready && <PlaceCard label="First, pick up from" place={place(d.pickFromId)} />}
      <Where label="Deliver to" name={d.customer.name} address={addressLine(d.address)} phone={d.customer.mobile} point={d.address} />
      <Card title="What you carry"><dl className="space-y-2"><Fact label="Order">{d.orderCode}</Fact><Fact label="Items">{d.garments}</Fact>{!d.deliveredAt && <Fact label="To collect">{d.due > 0 ? (d.customer.type === 'B2B' ? 'Nothing, on credit' : inr(d.due)) : 'Nothing, paid'}</Fact>}{d.deliveredAt && <><Fact label="Received by">{d.receivedBy}</Fact><Fact label="Delivered">{dayTime(d.deliveredAt)}</Fact></>}</dl></Card>
      {ask === 'done' && <HandOver d={d} path={path} onClose={() => setAsk(null)} />}
      {ask === 'fail' && <ReasonSheet title="Why could you not deliver?" reasons={REASONS} onClose={() => setAsk(null)} send={(reason) => save('POST', `${path}/fail`, { reason })} />}
    </Page>
  )
}
/** The customer reads the OTP from their app or WhatsApp. It is never shown here. */
function HandOver({ d, path, onClose }: { d: Delivery; path: string; onClose: () => void }) {
  const [otp, setOtp] = useState(''), [name, setName] = useState(d.customer.name), { attempt, busy } = useFeedback()
  const send = async () => { if (await attempt(() => save('POST', `${path}/confirm`, { otp, receivedBy: name.trim() }), 'Delivered.')) onClose(); else setOtp('') }
  return (
    <Sheet title="Hand over the clothes" onClose={onClose}><form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <div><p className="mb-1.5 text-sm font-semibold">Ask the customer for the OTP</p><Otp label="6-digit delivery OTP" value={otp} onChange={setOtp} /></div>
      <Input label="Who takes it?" maxLength={120} value={name} onValue={setName} />
      <Button type="submit" className="w-full" busy={busy} disabled={otp.length < 6 || !name.trim()}>{busy ? 'Checking…' : 'Confirm delivery'}</Button>
    </form></Sheet>
  )
}
