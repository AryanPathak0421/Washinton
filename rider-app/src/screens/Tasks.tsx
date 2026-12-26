import clsx from 'clsx'
import { Bell, CircleCheckBig, LocateFixed, LocateOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Stops } from '@/components/Stop'
import { Button, Empty, Loading, Notice, Sheet, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { addDays, day, inr, isoDay, plural } from '@/lib/format'
import type { Sharing } from '@/lib/position'
import { useRider, useTasks, type Task } from '@/lib/tasks'
import type { List, Notification } from '@/lib/types'

function Duty({ onDuty, id, busyWith }: { onDuty: boolean; id: string; busyWith: number }) {
  const { attempt, busy } = useFeedback(), [ask, setAsk] = useState(false)
  const turn = (on: boolean) => attempt(() => save('POST', `/riders/${id}/duty`, { onDuty: on }), on ? 'You are on duty.' : 'You are off duty.')
  return (
    <>
      <button type="button" role="switch" aria-checked={onDuty} disabled={busy} onClick={() => (onDuty && busyWith ? setAsk(true) : void turn(!onDuty))} className={clsx('mt-4 flex min-h-15 w-full items-center justify-between gap-3 rounded-2xl px-4 text-left transition-colors', onDuty ? 'bg-emerald-600' : 'bg-white/10')}>
        <span><span className="block font-bold">{onDuty ? 'On duty' : 'Off duty'}</span><span className={clsx('block text-sm', onDuty ? 'text-emerald-50' : 'text-brand-100')}>{onDuty ? 'Tap when your day is over' : 'Tap to start your day'}</span></span>
        <span aria-hidden className={clsx('flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors', onDuty ? 'justify-end bg-white' : 'bg-white/30')}><span className={clsx('size-6 rounded-full', onDuty ? 'bg-emerald-600' : 'bg-white')} /></span>
      </button>
      {ask && <Sheet title="Go off duty?" onClose={() => setAsk(false)}><p className="mb-5 text-ink-soft">You still have {plural(busyWith, 'stop')} under way. Finish first, or tell the office.</p><div className="flex gap-3 *:flex-1"><Button look="plain" onClick={() => setAsk(false)}>Stay on duty</Button><Button busy={busy} onClick={async () => { await turn(false); setAsk(false) }}>Go off duty</Button></div></Sheet>}
    </>
  )
}
const Location = ({ state }: { state: Sharing }) => (state === 'blocked' ? <Notice tone="amber">Your location is off. Allow it for this site in your browser, so that customers can see when you are near.</Notice>
  : state === 'off' ? null : <p className="flex items-center gap-2 text-sm text-ink-mute">{state === 'on' ? <LocateFixed className="size-4 shrink-0 text-emerald-700" aria-hidden /> : <LocateOff className="size-4 shrink-0" aria-hidden />}{state === 'on' ? 'Sharing your location while this app is open' : state === 'waiting' ? 'Finding your location…' : 'No location just now. We keep trying.'}</p>)

export function Tasks({ sharing }: { sharing: Sharing }) {
  const { rider } = useRider(), { tasks, loaded, error, reload } = useTasks(true), { data: news } = useApi<List<Notification>>('/notifications?limit=50', 60)
  useEffect(() => { document.title = 'Rider · Washinton' }, [])
  const unread = news?.rows.filter((n) => !n.read).length ?? 0, active = tasks.filter((t) => t.active), byTime = (a: Task, b: Task) => a.at.localeCompare(b.at), next = tasks.filter((t) => !t.active).sort(byTime)
  const now = new Date().toISOString(), late = next.filter((t) => t.at < now), coming = next.filter((t) => t.at >= now), days = [...new Set(coming.map((t) => isoDay(t.at)))], today = tasks.filter((t) => t.active || isoDay(t.at) <= addDays(0)).length
  return (
    <>
      <header className="safe-top bg-brand-900 text-white"><div className="px-5 pt-4 pb-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h1 className="truncate text-2xl font-bold tracking-tight">{rider?.name.split(' ')[0] ?? '\u00a0'}</h1><p className="text-brand-200">{loaded ? `${plural(today, 'stop')} for today` : '\u00a0'}{rider && rider.cashInHand > 0 && ` · ${inr(rider.cashInHand)} cash with you`}</p></div>
          <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className="relative grid size-11 shrink-0 place-items-center rounded-full bg-white/10 active:bg-white/20"><Bell className="size-5.5" aria-hidden />{unread > 0 && <span className="absolute top-2 right-2.5 size-2.5 rounded-full bg-amber-400 ring-2 ring-brand-900" />}</Link>
        </div>
        {rider && <Duty id={rider.id} onDuty={rider.onDuty} busyWith={active.length} />}
      </div></header>
      <div className="space-y-6 px-5 py-5">
        {rider?.onDuty && <Location state={sharing} />}
        {error && loaded && <Notice tone="amber">{error.message} This list may be out of date.</Notice>}
        {!loaded ? <Loading error={error} retry={reload} /> : !tasks.length ? <Empty icon={CircleCheckBig} title="No stops right now">New ones show up here by themselves.</Empty> : <>
          {active.length > 0 && <section><h2 className="mb-3 text-lg font-bold">Under way</h2><Stops list={active.sort((a, b) => Number(!!a.waiting) - Number(!!b.waiting) || byTime(a, b))} /></section>}
          {late.length > 0 && <section><h2 className="mb-3 text-lg font-bold text-red-700">Late</h2><Stops list={late} late /></section>}
          {days.map((d) => { const list = coming.filter((t) => isoDay(t.at) === d); return <section key={d}><h2 className="mb-3 text-lg font-bold">{day(list[0]!.at)}</h2><Stops list={list} /></section> })}
        </>}
      </div>
    </>
  )
}
