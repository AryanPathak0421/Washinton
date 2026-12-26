import { History } from 'lucide-react'
import { Stops } from '@/components/Stop'
import { Empty, Loading, Page } from '@/components/ui'
import { day, isoDay } from '@/lib/format'
import { useTasks } from '@/lib/tasks'

export function Done() {
  const past = useTasks(false), open = useTasks(true), list = [...past.tasks].sort((a, b) => b.at.localeCompare(a.at)), days = [...new Set(list.map((t) => isoDay(t.at)))]
  return (
    <Page title="Done">
      {!past.loaded || !open.loaded ? <Loading error={past.error ?? open.error} retry={() => { past.reload(); open.reload() }} /> : !list.length && !open.failed.length ? <Empty icon={History} title="Nothing done yet">Stops that you finish are kept here.</Empty>
        : <>{open.failed.length > 0 && <section className="pb-3"><h2 className="font-bold">Did not work out</h2><p className="mb-3 text-sm text-ink-soft">The office arranges a new time.</p><Stops list={open.failed} /></section>}{days.map((d) => { const l = list.filter((t) => isoDay(t.at) === d); return <section key={d} className="pb-3"><h2 className="mb-3 font-bold">{day(l[0]!.at)}</h2><Stops list={l} /></section> })}</>}
    </Page>
  )
}
