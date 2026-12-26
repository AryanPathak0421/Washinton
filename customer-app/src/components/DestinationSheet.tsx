import clsx from 'clsx'
import { MapPin, Store } from 'lucide-react'
import { useState } from 'react'
import { Button, Loading, Notice, Sheet, useFeedback } from './ui'
import { save, useApi } from '@/lib/api'
import type { Destination } from '@/lib/types'

/** Home delivery to one of the customer's addresses, or collection from a store in the same city. */
export function DestinationSheet({ path, onClose }: { path: string; onClose: () => void }) {
  const { data, error, reload } = useApi<Destination[]>(`${path}/destinations`), [pick, setPick] = useState<string | null>(null), { attempt, busy } = useFeedback()
  const now = data?.find((d) => d.chosen), to = data?.find((d) => d.id === pick) ?? now, home = data?.filter((d) => d.fulfilment === 'Home Delivery') ?? []
  const list = (title: string, rows: Destination[]) => rows.length > 0 && <section><h3 className="mb-2 font-bold">{title}</h3><div role="radiogroup" aria-label={title} className="space-y-2">{rows.map((d) => { const on = d.id === to?.id, Icon = d.fulfilment === 'Home Delivery' ? MapPin : Store; return (
    <button key={d.id} type="button" role="radio" aria-checked={on} onClick={() => setPick(d.id)} className={clsx('flex w-full items-start gap-3 rounded-2xl p-3.5 text-left', on ? 'bg-brand-50 ring-2 ring-brand-600' : 'ring-1 ring-line-strong')}><Icon className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden /><span><span className="block font-semibold">{d.name}</span><span className="block text-sm text-ink-soft">{d.address}</span></span></button>
  ) })}</div></section>
  return (
    <Sheet title="Where should it go?" onClose={onClose}>
      {!data ? <Loading error={error} retry={reload} rows={2} /> : <div className="space-y-5">
        {list('Bring it to me', home)}
        {!home.length && <Notice>None of your addresses is in the area we deliver to in this city.</Notice>}
        {list('I collect it', data.filter((d) => d.fulfilment !== 'Home Delivery'))}
        <Button className="w-full" busy={busy} disabled={!to || to === now} onClick={async () => { if (await attempt(() => save('POST', `${path}/destination`, { fulfilment: to!.fulfilment, destinationId: to!.id }), 'Changed.')) onClose() }}>Save</Button>
      </div>}
    </Sheet>
  )
}
