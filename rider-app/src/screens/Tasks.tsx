import clsx from 'clsx'
import { MapView, hasMaps, usePoints, type Pin } from '@shared/maps'
import { Bell, LocateFixed, LocateOff, Map as MapIcon, UserRound, WalletMinimal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Art, Scooter } from '@/components/Art'
import { Stops } from '@/components/Stop'
import { Button, Loading, Notice, Sheet, useFeedback } from '@/components/ui'
import { save, useApi } from '@/lib/api'
import { addDays, day, dayIn, inr, isoDay, plural, time } from '@/lib/format'
import { useHere, type Sharing } from '@/lib/position'
import { useRider, useTasks, type Kind, type Task } from '@/lib/tasks'
import type { List, Notification } from '@/lib/types'

function Duty({ onDuty, id, busyWith }: { onDuty: boolean; id: string; busyWith: number }) {
  const { attempt, busy } = useFeedback(), [ask, setAsk] = useState(false)
  const turn = (on: boolean) => attempt(() => save('POST', `/riders/${id}/duty`, { onDuty: on }), on ? 'You are on duty.' : 'You are off duty.')
  return (
    <>
      <button type="button" role="switch" aria-checked={onDuty} disabled={busy} onClick={() => (onDuty && busyWith ? setAsk(true) : void turn(!onDuty))} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-full bg-white pr-3 pl-5 text-left text-ink shadow-card active:bg-canvas">
        <span><span className="block leading-tight font-bold">{onDuty ? 'On duty' : 'Off duty'}</span><span className="block text-[13px] leading-tight text-ink-mute">{onDuty ? 'Tap when your day is over' : 'Tap to start your day'}</span></span>
        <span aria-hidden className={clsx('flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors', onDuty ? 'justify-end bg-emerald-600' : 'bg-line-strong')}><span className="size-6 rounded-full bg-white shadow" /></span>
      </button>
      {ask && <Sheet title="Go off duty?" onClose={() => setAsk(false)}><p className="mb-5 text-ink-soft">You still have {plural(busyWith, 'stop')} under way. Finish first, or tell the office.</p><div className="flex gap-3 *:flex-1"><Button look="plain" onClick={() => setAsk(false)}>Stay on duty</Button><Button busy={busy} onClick={async () => { await turn(false); setAsk(false) }}>Go off duty</Button></div></Sheet>}
    </>
  )
}
const Location = ({ state }: { state: Sharing }) => (state === 'blocked' ? <Notice tone="amber">Your location is off. Allow it for this site in your browser, so that customers can see when you are near.</Notice>
  : state === 'off' ? null : <p className="flex items-center gap-2 text-sm text-ink-mute">{state === 'on' ? <LocateFixed className="size-4 shrink-0 text-emerald-700" aria-hidden /> : <LocateOff className="size-4 shrink-0" aria-hidden />}{state === 'on' ? 'Sharing your location while this app is open' : state === 'waiting' ? 'Finding your location…' : 'No location just now. We keep trying.'}</p>)

/** The stops up to tonight, numbered in the order of the list. Two stops at one place share a pin. */
function RunMap({ tasks }: { tasks: Task[] }) {
  const navigate = useNavigate(), me = useHere(), found = usePoints(Object.fromEntries(tasks.flatMap((t) => (t.spot ? [[t.key, t.spot] as const] : [])))), at = new Map<string, Pin>()
  tasks.forEach((t, i) => { const p = found[t.key]?.at; if (!p) return; const k = `${p.lat},${p.lng}`, same = at.get(k); if (same) same.label += `,${i + 1}`; else at.set(k, { id: t.key, at: p, kind: 'stop', title: t.title, label: `${i + 1}`, onClick: () => navigate(t.to) }) })
  return <><MapView pins={[...at.values(), ...(me ? [{ id: 'me', at: me, kind: 'rider' as const, title: 'You' }] : [])]} label="Map of your stops" className="mt-3 h-80 rounded-2xl" whole /><p className="mt-2 text-sm text-ink-mute">Numbers follow the list below. Tap a pin to open the stop.</p></>
}
const title = 'mb-3 text-xl font-bold tracking-tight'
const KINDS: [Kind, string][] = [['pickup', 'Pickups'], ['delivery', 'Deliveries'], ['transfer', 'Transfers']], round = 'relative grid size-10 shrink-0 place-items-center rounded-full bg-white text-brand-950 shadow-card active:bg-canvas'
export function Tasks({ sharing }: { sharing: Sharing }) {
  const { rider } = useRider(), { tasks: all, loaded, error, reload } = useTasks(true), { data: news } = useApi<List<Notification>>('/notifications?limit=50', 60), [picked, setPicked] = useState<Kind | null>(null), [map, setMap] = useState(false)
  // The head is green on duty and navy off duty. The phone's own status bar follows.
  const onDuty = !!rider?.onDuty, colour = onDuty ? '#0b6b50' : '#12305a'
  useEffect(() => { document.title = 'Rider · Washinton' }, [])
  useEffect(() => { const m = document.querySelector<HTMLMetaElement>('meta[name=theme-color]'); if (m) m.content = colour; return () => { if (m) m.content = '#12305a' } }, [colour])
  const count = (k: Kind) => all.filter((t) => t.kind === k).length, kind = picked && count(picked) ? picked : null, tasks = kind ? all.filter((t) => t.kind === kind) : all
  const split = (l: Task[]) => { const now = new Date().toISOString(), byTime = (a: Task, b: Task) => a.at.localeCompare(b.at), next = l.filter((t) => !t.active).sort(byTime); return { active: l.filter((t) => t.active).sort((a, b) => Number(!!a.waiting) - Number(!!b.waiting) || byTime(a, b)), late: next.filter((t) => t.at < now), coming: next.filter((t) => t.at >= now) } }
  const run = split(all), first = run.active[0] ?? run.late[0] ?? run.coming[0], { active, late, coming } = split(tasks), days = [...new Set(coming.map((t) => isoDay(t.at)))], tonight = [...active, ...late, ...coming.filter((t) => isoDay(t.at) <= addDays(0))], today = all.filter((t) => t.active || isoDay(t.at) <= addDays(0)).length, unread = news?.rows.filter((n) => !n.read).length ?? 0
  return (
    <div className="-mb-20 min-h-dvh bg-white pb-20">
      <header className="safe-top overflow-hidden rounded-b-[1.75rem] text-white transition-colors duration-500" style={{ backgroundColor: colour }}>
        <div className="flex items-center gap-2.5 px-5 pt-3">
          <div className="min-w-0 flex-1"><h1 className="truncate text-xl leading-tight font-bold tracking-tight">{!loaded ? rider?.name ?? '\u00a0' : !first ? `Hello, ${rider?.name.split(' ')[0] ?? ''}` : first.active ? 'Under way' : run.late[0] ? `Late since ${dayIn(first.at) === 'today' ? time(first.at) : dayIn(first.at)}` : `Next: ${dayIn(first.at) === 'today' ? '' : `${dayIn(first.at).split(',')[0]}, `}${time(first.at)}`}</h1><p className="truncate pt-0.5 text-[13px]">{first ? <><b className="font-semibold">{first.title}</b> · {first.place}</> : '\u00a0'}</p></div>
          <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} className={round}><Bell className="size-5" aria-hidden />{unread > 0 && <span aria-hidden className="tnum absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white ring-2 ring-white">{unread > 9 ? '9+' : unread}</span>}</Link>
          <Link to="/account" aria-label="Your account" className={round}><UserRound className="size-5" aria-hidden /></Link>
        </div>
        <div className="px-5 pt-4">{rider ? <Duty id={rider.id} onDuty={onDuty} busyWith={run.active.length} /> : <div className="h-14 rounded-full bg-white/15" />}</div>
        <div className="relative flex h-42 items-center px-5"><span className="absolute top-1/2 -right-8 size-60 -translate-y-1/2 bg-[radial-gradient(closest-side,rgb(255_255_255/0.28),transparent)]" aria-hidden /><Scooter className="absolute right-3 bottom-4 w-38" />
          {loaded && <div className="relative max-w-[56%]"><p className="text-[22px] leading-[1.15] font-bold tracking-tight text-balance">{today ? `${plural(today, 'stop')} for today` : all.length ? 'Nothing more for today' : 'No stops right now'}</p><p className="mt-1.5 text-[13px] leading-snug opacity-90">{!all.length ? 'New ones show up here by themselves.' : !onDuty ? 'Go on duty to start.' : run.late.length ? `${run.late.length} late. Start there.` : 'Ride safely.'}</p>{first && onDuty && <Link to={first.to} className="mt-3 inline-block rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-brand-950 active:bg-canvas">{first.active ? 'Continue' : 'Open the first stop'}</Link>}</div>}
        </div>
      </header>
      <div className="space-y-7 px-5 pt-5 pb-6">
        <div role="group" aria-label="Show only" className="grid grid-cols-3 gap-3">{KINDS.map(([k, name]) => { const n = count(k), on = kind === k; return <button key={k} type="button" aria-pressed={on} disabled={!n} onClick={() => setPicked(on ? null : k)} className="text-center text-[13px] font-medium disabled:text-ink-mute"><span className={clsx('relative mb-2 grid h-22 place-items-center rounded-2xl bg-gradient-to-b from-[#e9eff7] to-[#f8fafd]', on && 'ring-2 ring-brand-600')}><Art of={k} className={clsx('size-14', !n && 'opacity-45 grayscale')} />{n > 0 && <span className="tnum absolute top-1.5 right-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-brand-600 px-1.5 text-xs font-bold text-white">{n}</span>}</span>{name}</button> })}</div>
        {rider && rider.cashInHand > 0 && <Link to="/account" className="flex items-center gap-3 rounded-2xl bg-amber-100 p-4 text-amber-950 active:bg-amber-200"><WalletMinimal className="size-6 shrink-0" aria-hidden /><span className="min-w-0 flex-1"><span className="tnum block font-bold">{inr(rider.cashInHand)} cash with you</span><span className="block text-sm">Give the full amount to the store.</span></span></Link>}
        {onDuty && <Location state={sharing} />}
        {error && loaded && <Notice tone="amber">{error.message} This list may be out of date.</Notice>}
        {hasMaps && tonight.length > 0 && <section><Button look="plain" icon={MapIcon} className="w-full" aria-expanded={map} onClick={() => setMap(!map)}>{map ? 'Hide the map' : 'See the stops on a map'}</Button>{map && <RunMap tasks={tonight} />}</section>}
        {!loaded ? <Loading error={error} retry={reload} /> : <>
          {active.length > 0 && <section><h2 className={title}>Under way</h2><Stops list={active} /></section>}
          {late.length > 0 && <section><h2 className={clsx(title, 'text-red-700')}>Late</h2><Stops list={late} late /></section>}
          {days.map((d) => { const list = coming.filter((t) => isoDay(t.at) === d); return <section key={d}><h2 className={title}>{day(list[0]!.at)}</h2><Stops list={list} /></section> })}
        </>}
      </div>
    </div>
  )
}
