import { Bike, MapPin, PackageCheck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CancelSheet } from '@/components/CancelSheet'
import { RiderLine } from '@/components/RiderLine'
import { Slots, isOpen, useSlots } from '@/components/Slots'
import { Button, Card, Hero, Loading, Notice, Page, Rows, Row, Sheet, Steps, Timeline, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { when } from '@/lib/format'
import type { Pickup } from '@/lib/types'
import { PICKUP_STEPS, events, pickupState, pickupStep } from '@/lib/words'

export function PickupScreen() {
  const { id } = useParams(), [cancel, setCancel] = useState(false), [move, setMove] = useState(false), navigate = useNavigate(), path = `/customer/pickups/${id}`, { data: p, error, reload } = useApi<Pickup>(path, 20)
  if (!p) return <Page title="Pickup" back="/orders"><Loading error={error} retry={reload} /></Page>
  const s = pickupState(p), over = p.status === 'Cancelled', again = () => { sessionStorage.setItem('washinton.booking', JSON.stringify({ services: p.services, addressId: p.address.id })); navigate('/book?step=1') }
  return (
    <Page title={p.code} back="/orders" hero={<><Hero label={s.text} value={when(p.scheduledAt)}><p className="mt-1 text-brand-100">{p.services.join(', ')}</p>{p.status === 'Requested' && <p className="mt-0.5 text-sm text-brand-200">We tell you when a rider is assigned.</p>}</Hero>{!over && p.status !== 'Failed attempt' && <div className="-mx-2 mt-6"><Steps light names={PICKUP_STEPS} at={pickupStep(p)} /></div>}</>} foot={['Requested', 'Assigned', 'Failed attempt'].includes(p.status) ? <><Button look="danger" onClick={() => setCancel(true)}>Cancel pickup</Button><Button onClick={() => setMove(true)}>Change time</Button></> : over ? <Button onClick={again}>Book again</Button> : undefined}>
      {p.reason && <Notice tone={over ? 'blue' : 'amber'}>{over ? `Reason: ${p.reason}` : `${p.reason}. Choose another time, or wait for our call.`}</Notice>}
      {p.rider && <RiderLine rider={p.rider} text="is on the way to you" to={p.address} />}
      <Rows>
        {p.orderId && <Row icon={PackageCheck} title="See your order" note="Your clothes have reached us" to={`/orders/${p.orderId}`} />}
        <Row icon={MapPin} title={p.address.label} note={`${p.address.line}, ${p.address.locality} ${p.address.pin}`} />
        {p.status === 'Assigned' && <Row icon={Bike} title="Rider assigned" note="You can follow them here once they start" />}
      </Rows>
      <Card title="Updates"><Timeline list={events(p.timeline)} /></Card>
      {move && <MoveSheet pickup={p} path={path} onClose={() => setMove(false)} />}
      {cancel && <CancelSheet title="Cancel this pickup?" note="You can also change the time instead." reasons={['I will not be at home', 'I do not need it now']} button="Cancel pickup" onClose={() => setCancel(false)} send={async (reason) => { await save('POST', `${path}/cancel`, { reason }); return 'Pickup cancelled.' }} />}
    </Page>
  )
}
function MoveSheet({ pickup: p, path, onClose }: { pickup: Pickup; path: string; onClose: () => void }) {
  const [at, setAt] = useState<string | null>(null), { data: days } = useSlots(p.address.id), { attempt, say, busy } = useFeedback(), ok = isOpen(days, at) && at !== p.scheduledAt
  const send = async () => { let warning: string | null = null; if (await attempt(async () => { ({ warning } = await save<{ warning: string | null }>('POST', `${path}/reschedule`, { scheduledAt: at })) })) { say(warning ? `Time changed. ${warning}` : 'Time changed.'); onClose() } }
  return (
    <Sheet title="Choose another time" onClose={onClose}><div className="space-y-5">
      <p className="text-ink-soft">Now: {when(p.scheduledAt)}</p>
      <Slots addressId={p.address.id} value={at} onValue={setAt} />
      {p.status === 'Assigned' && <Notice>We assign a rider again for the new time.</Notice>}
      <Button className="w-full" busy={busy} disabled={!ok} onClick={send}>Save new time</Button>
    </div></Sheet>
  )
}
