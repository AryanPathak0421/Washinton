import clsx from 'clsx'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export interface Stat { label: string; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; to?: string; tone?: 'red' | 'amber' }
/** Compact KPI strip: one surface split by hairlines rather than a wall of cards. */
export function Stats({ items, className }: { items: Stat[]; className?: string }) {
  const cols = items.length > 4 && items.length % 4 === 0 ? 'lg:grid-cols-4' : items.length === 6 ? 'lg:grid-cols-3' : items.length >= 5 ? 'lg:grid-cols-5' : items.length === 4 ? 'lg:grid-cols-4' : items.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
  return (
    <div className={clsx('overflow-hidden rounded-xl border bg-white shadow-card', className)}>
      <div className={clsx('-mr-px -mb-px grid grid-cols-2', items.length === 3 && 'sm:grid-cols-3', cols)}>
        {items.map(({ label, value, hint, icon: Icon, to, tone }) => {
          const body = (
            <>
              <span className="flex items-center gap-1.5 text-[13px] text-ink-mute">{Icon && <Icon className="size-4 shrink-0 text-brand-600" aria-hidden />}{label}</span>
              <span className={clsx('mt-1 block text-[22px] leading-tight font-semibold', tone === 'red' && 'text-red-700', tone === 'amber' && 'text-amber-800')}>{value}</span>
              {hint && <span className="mt-0.5 block text-xs text-ink-mute">{hint}</span>}
            </>
          )
          const cls = 'block min-w-0 border-r border-b px-4 py-3.5 last:max-lg:odd:col-span-2'
          return to ? <Link key={label} to={to} className={clsx(cls, 'transition-colors hover:bg-brand-50/60')}>{body}</Link> : <div key={label} className={cls}>{body}</div>
        })}
      </div>
    </div>
  )
}
