import clsx from 'clsx'
import { Check, Package, ScanLine } from 'lucide-react'
import { useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Scanner } from '@/components/Scanner'
import { Button, Empty, Loading, Notice, Page, Rows, useFeedback } from '@/components/ui'
import { call, refresh, save, useApi } from '@/lib/api'
import { useCan, useMe, usePlaces } from '@/lib/data'
import { plural } from '@/lib/format'
import { what } from '@/lib/rules'
import type { List, Order, OrderFull, Packing } from '@/lib/types'
import { OrderRow } from './Orders'

export function PackList() {
  const { data: me } = useMe(), { data, error, reload } = useApi<List<Order>>('/orders?stage=Packing&limit=200', 30), list = data?.rows.filter((o) => !me?.locationId || o.hubId === me.locationId).toReversed()
  return <Page title="Packing" back="/">{!list ? <Loading error={error} retry={reload} /> : list.length ? <Rows>{list.map((o) => <OrderRow key={o.id} o={o} to={`/packing/${o.id}`} />)}</Rows> : <Empty icon={Package} title="Nothing to pack">An order comes here when all its garments passed the quality check.</Empty>}</Page>
}
/** Every garment is scanned into the package, so that nothing is missing and nothing is mixed up. */
export function PackOrder() {
  const { id } = useParams(), { data: o, error, reload } = useApi<OrderFull>(`/orders/${id}`), { data: p } = useApi<Packing>(`/orders/${id}/packing`), can = useCan(), { name } = usePlaces(), { attempt, busy } = useFeedback(), [last, setLast] = useState<{ ok: boolean; text: string } | null>(null), [camera, setCamera] = useState(false), running = useRef(false)
  if (!o || !p) return <Page title="Packing" back="/packing"><Loading error={error} retry={reload} /></Page>
  const scan = async (code: string) => {
    if (running.current) return
    running.current = true
    try { const r = await call<Packing>('POST', `/orders/${id}/pack-scan`, { code }); setLast({ ok: true, text: `${code} is in. ${r.scanned} of ${r.total}.` }); if (r.ok) setCamera(false) } catch (e) { navigator.vibrate?.([120, 60, 120]); setLast({ ok: false, text: (e as Error).message }) } finally { running.current = false; refresh() }
  }
  const list = p.garments.filter((g) => g.stage !== 'Held'), packing = o.stage === 'Packing', edit = can('Production', 'edit') && !o.closedAt && ['In Production', 'Quality Control', 'Packing'].includes(o.stage)
  return (
    <Page title={o.code} back="/packing" foot={edit ? p.ok && packing ? <Button icon={Check} busy={busy} onClick={() => attempt(() => save('POST', `/orders/${o.id}/ready`), 'Order is ready.')}>Order is ready</Button> : !camera && <Button icon={ScanLine} onClick={() => { setLast(null); setCamera(true) }}>Scan garments</Button> : o.stage === 'Ready' && <><Button look="plain" to="/packing">Next order</Button><Button to={`/orders/${o.id}/labels?package`}>Package label</Button></>}>
      <div className="flex items-end justify-between gap-3"><div className="min-w-0"><p className="truncate text-lg font-bold">{o.customer.name}</p><p className="text-ink-soft">{o.fulfilment === 'Home Delivery' ? 'Home delivery' : 'Customer collects'}</p></div><p className="tnum shrink-0 text-3xl font-bold">{p.scanned}<span className="text-lg text-ink-mute"> / {p.total}</span></p></div>
      {camera && <Scanner label="Scan each garment as you put it in" onCode={(c) => void scan(c)} />}
      {last && <Notice tone={last.ok ? 'green' : 'red'}>{last.text}</Notice>}
      {o.stage === 'Ready' && <Notice tone="green">Ready. {o.fulfilment === 'Home Delivery' ? 'The store plans the delivery.' : o.locationId === o.destinationId ? 'The customer can collect it.' : `It goes to ${name(o.destinationId)} now.`}</Notice>}
      {p.held > 0 && <Notice tone="amber">{plural(p.held, 'garment is', 'garments are')} on hold and not in this package.</Notice>}
      <ul className="divide-y overflow-hidden rounded-2xl bg-white ring-1 ring-line">{list.map((g) => <li key={g.id} className="flex items-center gap-3 px-4 py-3"><span aria-hidden className={clsx('grid size-7 shrink-0 place-items-center rounded-full', g.packScanned ? 'bg-emerald-500 text-white' : 'border-2 border-line-strong')}>{g.packScanned && <Check className="size-4.5" />}</span><span className="min-w-0 flex-1"><span className="block font-medium">{what(g)}<span className="sr-only">{g.packScanned ? ', packed' : ', not packed'}</span></span><span className="tnum block text-sm text-ink-mute">{g.code}</span></span>{!g.packScanned && g.stage !== 'Folding / Packing' && <span className="text-sm text-ink-mute">{g.stage}</span>}</li>)}</ul>
    </Page>
  )
}
