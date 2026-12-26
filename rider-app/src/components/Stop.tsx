import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { time } from '@/lib/format'
import type { Task } from '@/lib/tasks'
import { Art } from './Art'
import { Badge } from './ui'

/** One stop of the run: the time on the left, joined to the next stop by a line. */
export function Stops({ list, late }: { list: Task[]; late?: boolean }) {
  return (
    <ol>{list.map((t, i) => { const [clock, half] = time(t.at).split(' '); return (
      <li key={t.key} className="relative flex gap-3 pb-3 last:pb-0">
        {i < list.length - 1 && <span className="absolute top-14 -bottom-3 left-[27px] w-0.5 bg-line-strong" aria-hidden />}
        <div className={clsx('w-14 shrink-0 pt-3.5 text-center', late ? 'text-red-700' : 'text-ink')}><p className="tnum text-lg leading-none font-bold">{clock}</p><p className="mt-1 text-xs font-semibold">{half}</p></div>
        <Link to={t.to} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl bg-white p-3.5 shadow-card transition active:scale-[0.99]">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-b from-[#e9eff7] to-[#f8fafd]"><Art of={t.kind} className="size-10" /></span>
          <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[17px] leading-snug font-bold">{t.title}</span><span className="line-clamp-2 text-sm text-ink-soft">{t.place}</span><span className="mt-1.5 block"><Badge tone={t.tone}>{t.text}</Badge></span></span>
          <ChevronRight className="size-5 shrink-0 text-ink-mute" aria-hidden />
        </Link>
      </li>
    ) })}</ol>
  )
}
