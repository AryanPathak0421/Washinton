import { Printer, QrCode } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useParams, useSearchParams } from 'react-router-dom'
import { Button, Empty, Loading, Notice, Page, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, useMe } from '@/lib/data'
import { plural } from '@/lib/format'
import type { Garment, OrderFull } from '@/lib/types'

/** QR labels of an order. The code holds only the garment number, nothing about the customer. `?package` shows the one for the finished package. */
export function Labels() {
  const { id } = useParams(), [q] = useSearchParams(), only = q.get('only'), pack = q.has('package'), { data: o, error, reload } = useApi<OrderFull>(`/orders/${id}`), { data: list } = useApi<Garment[]>(`/orders/${id}/garments`), can = useCan(), { data: me } = useMe(), { attempt, busy } = useFeedback(), back = only ? `/garments/${only}` : pack ? `/packing/${id}` : `/orders/${id}`
  if (!o || !list) return <Page title="QR labels" back={back}><Loading error={error} retry={reload} /></Page>
  const missing = list.filter((g) => !g.code && g.stage !== 'Held').length, shown = list.filter((g) => g.code && (!only || g.id === only)), here = !me?.locationId || me.locationId === o.hubId, count = list.filter((g) => g.stage !== 'Held').length
  const print = <Button icon={Printer} onClick={() => window.print()}>Print {pack || shown.length === 1 ? 'label' : `${shown.length} labels`}</Button>
  if (pack) return <Page title="Package label" back={back} foot={print}><div className="labels"><div className="label flex w-fit items-center gap-4 rounded-xl border-2 border-ink bg-white p-4"><QRCodeSVG value={o.code} size={96} title={`QR for ${o.code}`} /><div><p className="font-bold">{o.customer.name}</p><p className="tnum text-lg font-bold">{o.code}</p><p>{plural(count, 'garment')}</p><p className="text-sm">{o.fulfilment === 'Home Delivery' ? `Delivery, ${o.locality} ${o.pin}` : 'Collection'}</p></div></div></div></Page>
  return (
    <Page title={only ? 'QR label' : 'QR labels'} back={back} foot={shown.length ? print : missing > 0 && o.stage === 'Awaiting Approval' && here && can('Garments', 'create') && <Button icon={QrCode} busy={busy} onClick={() => attempt(() => save('POST', `/orders/${o.id}/labels`), 'Labels made. The garments are in sorting now.')}>Make {plural(missing, 'label')}</Button>}>
      {shown.length ? <>
        <p className="text-ink-soft">{only ? 'Replace the damaged label on the garment.' : 'Fix each label to its garment before sorting. The garment is named below its code.'}</p>
        <div className="labels grid grid-cols-2 gap-3 md:grid-cols-4">{shown.map((g) => <div key={g.id} className="label flex flex-col items-center gap-1.5 rounded-xl border-2 border-ink bg-white p-3 text-center"><QRCodeSVG value={g.code!} size={116} level="M" title={`QR for ${g.code}`} /><p className="tnum font-bold">{g.code}</p><p className="text-xs">{g.type}, {g.colour.toLowerCase()}</p></div>)}</div>
      </> : <Empty icon={QrCode} title="No labels yet">{o.stage === 'Awaiting Approval' ? `${plural(missing, 'garment')} in this order. When you make the labels, production starts.` : 'Labels are made after the customer approves the quotation.'}</Empty>}
      {shown.length > 0 && missing > 0 && <Notice tone="amber">{plural(missing, 'garment has', 'garments have')} no label.</Notice>}
    </Page>
  )
}
