import { ChevronRight, Layers } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, Choice, Empty, Loading, Notice, Page, Sheet, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { useCan, usePlaces } from '@/lib/data'
import { ago, plural } from '@/lib/format'
import { FLOOR, fits, needsWash, next, what } from '@/lib/rules'
import type { Garment, List, Section, StageCount } from '@/lib/types'

const ORDER = [...FLOOR, 'QC', 'Folding / Packing'], LABEL: Record<string, string> = { QC: 'Quality check', 'Folding / Packing': 'Folding and packing' }, OTHER: Record<string, string> = { Washing: '/batches', QC: '/quality', 'Folding / Packing': '/packing' }
export const useSections = () => useApi<Section[]>('/production/sections').data ?? []
/** The stages in the order in which garments pass them, with the extra sections of this Hub in their place. */
export function Floor({ tab }: { tab: boolean }) {
  const { data, error, reload } = useApi<StageCount[]>('/production/summary', 30), sections = useSections(), { here } = usePlaces()
  const rows = ORDER.flatMap((s) => [{ key: s, name: LABEL[s] ?? s, to: OTHER[s] ?? `/floor/${encodeURIComponent(s)}`, extra: false, of: (c: StageCount) => c.standardStage === s && !c.sectionId }, ...sections.filter((x) => x.after === s).map((x) => ({ key: x.id, name: x.name, to: `/floor/${x.id}`, extra: true, of: (c: StageCount) => c.sectionId === x.id }))])
  return (
    <Page title="Floor" back={tab ? undefined : '/more'}>
      {here?.type === 'Spoke' ? <Empty icon={Layers} title="No production here">{here.name} is a Spoke. Garments are washed at the Hub.</Empty> : !data ? <Loading error={error} retry={reload} rows={6} /> : (
        <ol className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">{rows.map((r) => {
          const list = data.filter(r.of), n = list.reduce((s, c) => s + c.garments, 0), kg = Math.round(list.reduce((s, c) => s + c.weightKg, 0) * 10) / 10, oldest = list.map((c) => c.oldestSince).sort()[0]
          return <li key={r.key} className="border-b last:border-0"><Link to={r.to} className={`flex min-h-18 items-center gap-4 py-3 pr-4 active:bg-canvas ${r.extra ? 'pl-9' : 'pl-4'}`}><span className={`tnum w-11 shrink-0 text-right text-2xl font-bold ${n ? 'text-brand-700' : 'text-line-strong'}`}>{n}</span><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{r.name}</span><span className="block text-sm text-ink-mute">{n ? `${kg} kg, oldest since ${ago(oldest!)}` : 'Empty'}</span></span><ChevronRight className="size-5 shrink-0 text-ink-mute" aria-hidden /></Link></li>
        })}</ol>
      )}
    </Page>
  )
}
const byOrder = (list: Garment[]) => { const m = new Map<string, Garment[]>(); for (const g of list) m.set(g.orderCode ?? '', [...(m.get(g.orderCode ?? '') ?? []), g]); return [...m] }
/** Garments at one stage, by order. Ticked ones move on together. */
export function StageScreen() {
  const key = useParams().key!, sections = useSections(), section = sections.find((s) => s.id === key), stage = FLOOR.includes(key) ? key : null, { data, error, reload } = useApi<List<Garment>>(`/garments?limit=200&${stage ? `stage=${encodeURIComponent(stage)}` : `sectionId=${key}`}`, 30), can = useCan(), navigate = useNavigate(), { attempt, busy } = useFeedback(), [ids, setIds] = useState<string[]>([]), [ask, setAsk] = useState(false)
  if (!data) return <Page title={section?.name ?? stage ?? 'Stage'} back="/floor"><Loading error={error} retry={reload} /></Page>
  const all = data.rows.filter((g) => !stage || !g.sectionId), inBatch = all.filter((g) => g.batchId), list = all.filter((g) => !g.batchId), chosen = list.filter((g) => ids.includes(g.id)), groups = byOrder(list)
  const toggle = (some: string[], on: boolean) => setIds(on ? [...new Set([...ids, ...some])] : ids.filter((i) => !some.includes(i)))
  // Only ways that every ticked garment can take.
  const to = chosen.length ? next(chosen[0]!) : undefined, extra = sections.filter((s) => chosen.length && chosen.every((g) => fits(g, s)))
  const ways = [...(chosen.length && chosen.every(needsWash) && can('Production', 'create') ? [{ label: 'New wash batch', run: () => navigate('/batches/new', { state: { ids: chosen.map((g) => g.id) } }) }] : []), ...(to && chosen.every((g) => next(g) === to) ? [{ label: to === 'QC' ? 'Quality check' : 'Finishing and ironing', run: () => void move(null, to === 'QC' ? 'quality check' : 'finishing') }] : []), ...extra.map((s) => ({ label: s.name, run: () => void move(s.id, s.name) }))]
  const move = async (sectionId: string | null, name: string) => { if (await attempt(() => save('POST', '/production/move', { garmentIds: chosen.map((g) => g.id), from: chosen[0]!.stage, sectionId }), `${plural(chosen.length, 'garment')} moved to ${name}.`)) { setIds([]); setAsk(false) } }
  return (
    <Page title={section?.name ?? stage ?? 'Stage'} back="/floor" foot={can('Production', 'edit') && list.length > 0 && (ways.length === 1 ? <Button busy={busy} onClick={ways[0]!.run}>{ways[0]!.label === 'New wash batch' ? 'New wash batch' : `To ${ways[0]!.label.toLowerCase()}`} ({chosen.length})</Button> : <Button busy={busy} disabled={!ways.length} onClick={() => setAsk(true)}>{chosen.length ? `Move ${chosen.length}` : 'Tick what is done'}</Button>)}>
      {chosen.length > 0 && !ways.length && <Notice tone="amber">These garments go different ways: some need a wash, some only ironing. Tick only one kind.</Notice>}
      {inBatch.length > 0 && <Notice>{plural(inBatch.length, 'garment waits', 'garments wait')} in a wash batch. <Link to="/batches" className="font-semibold underline">Open batches</Link></Notice>}
      {data.total > data.rows.length && <Notice>The oldest {data.rows.length} of {data.total} garments are shown.</Notice>}
      {!list.length ? <Empty icon={Layers} title="Nothing here">{inBatch.length ? undefined : 'Garments show up when the stage before is done.'}</Empty> : groups.map(([code, group]) => {
        const on = group.every((g) => ids.includes(g.id))
        return (
          <section key={code} className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
            <label className="flex min-h-13 cursor-pointer items-center gap-3 border-b bg-brand-50/60 px-4"><input type="checkbox" checked={on} onChange={(e) => toggle(group.map((g) => g.id), e.target.checked)} className="size-5.5 accent-brand-600" /><span className="tnum flex-1 font-bold">{code}</span><span className="text-sm text-ink-mute">{plural(group.length, 'garment')}</span></label>
            <ul className="divide-y">{group.map((g) => <li key={g.id} className="flex items-center pr-2"><label className="flex min-h-14 flex-1 cursor-pointer items-center gap-3 px-4 py-2"><input type="checkbox" checked={ids.includes(g.id)} onChange={(e) => toggle([g.id], e.target.checked)} className="size-5.5 shrink-0 accent-brand-600" /><span className="min-w-0"><span className="block font-medium">{what(g)}</span><span className="tnum block text-sm text-ink-mute">{g.code}, {g.service}{g.careRestriction && `, ${g.careRestriction.toLowerCase()}`}</span></span></label><Link to={`/garments/${g.id}`} aria-label={`Open ${g.code}`} className="grid size-11 place-items-center rounded-full active:bg-canvas"><ChevronRight className="size-5 text-ink-mute" aria-hidden /></Link></li>)}</ul>
          </section>
        )
      })}
      {ask && <Sheet title={`Where do ${plural(chosen.length, 'garment')} go?`} onClose={() => setAsk(false)}><Choice label="Where to" className="flex-col *:min-h-13 *:text-left" options={ways.map((w, i) => ({ value: i, label: w.label }))} value={null} onValue={(i) => ways[i]!.run()} /></Sheet>}
    </Page>
  )
}
