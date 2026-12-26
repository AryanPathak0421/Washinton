import { useParams } from 'react-router-dom'
import { Button, Card, Loading, Notice, Page, useFeedback } from '@/components/ui'
import { PlaceCard, StopTop } from '@/components/Where'
import { save, useApi } from '@/lib/api'
import { plural, tel, when } from '@/lib/format'
import { transferTask, usePlaces } from '@/lib/tasks'
import type { Transfer } from '@/lib/types'

/** The store that sends and the store that receives both count in their own account. The rider only says when they arrive. */
export function TransferScreen() {
  const { id } = useParams(), path = `/transfers/${id}`, { data: t, error, reload } = useApi<Transfer>(path, 20), { place, support } = usePlaces(), { attempt, busy } = useFeedback()
  if (!t) return <Page title="Transfer" back="/"><Loading error={error} retry={reload} /></Page>
  const from = place(t.fromId), to = place(t.toId), s = transferTask(t, from, to), before = t.status === 'Scheduled'
  return (
    <Page title={t.code} back="/" hero={<StopTop t={s} at={when(t.scheduledAt)} />} foot={t.status === 'In transit' ? <Button busy={busy} onClick={() => attempt(() => save('POST', `${path}/arrive`), 'They know that you are here.')}>I have arrived</Button> : undefined}>
      <section className="rounded-2xl bg-amber-300 p-5 text-center text-brand-950 shadow-card"><p className="tnum text-4xl font-bold">{t.expectedBags}</p><p>{t.expectedBags === 1 ? 'bag to carry. Check it yourself.' : 'bags to carry. Count them yourself.'}</p></section>
      {before && <Notice>{from?.name ?? 'The store'} counts the bags and hands them over in their own account. Then you can leave.</Notice>}
      {t.status === 'Arrived' && <Notice>{to?.name ?? 'The store'} counts the bags now. Wait until they accept them.</Notice>}
      {t.status === 'Count mismatch' && <Notice tone="red" action={support && <Button look="plain" href={tel(support)} className="min-h-10 px-4 text-sm">Call the office</Button>}>{plural(t.expectedBags, 'bag')} left, but {t.receivedBags} were counted here. Count again together.</Notice>}
      {before && <PlaceCard label="Pick up from" place={from} map />}
      {t.status !== 'Completed' && t.status !== 'Cancelled' && <PlaceCard label="Take to" place={to} map={!before} />}
      <Card title="Orders"><ul className="divide-y">{t.orders.map((o) => <li key={o.id} className="flex justify-between gap-4 py-2.5 first:pt-0 last:pb-0"><span className="tnum font-semibold">{o.code}</span><span className="tnum text-ink-soft">{plural(o.packages, 'bag')}</span></li>)}</ul></Card>
    </Page>
  )
}
