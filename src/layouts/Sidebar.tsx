import clsx from 'clsx'
import { ChevronDown, LayoutDashboard, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import logo from '@/assets/logo-mark.svg'
import { IconButton } from '@/components/ui/primitives'
import { useCan } from '@/hooks/useData'
import { MILESTONES } from '@/routes/navigation'
import { useRoute } from '@/routes/useRoute'

export function Sidebar({ collapsed, onExpand, onNavigate, onClose }: { collapsed?: boolean; onExpand?: () => void; onNavigate?: () => void; onClose?: () => void }) {
  const { milestone, section, activePath } = useRoute()
  const can = useCan()
  const [open, setOpen] = useState<string | null>(milestone?.id ?? null)
  const [closed, setClosed] = useState<string[]>([])
  useEffect(() => { if (milestone) setOpen(milestone.id) }, [milestone])
  const groups = MILESTONES.map((m) => ({ ...m, sections: m.sections.map((s) => ({ ...s, items: s.items.filter((i) => !i.parent && can(i.module)) })).filter((s) => s.items.length) })).filter((m) => m.sections.length)

  if (collapsed) {
    return (
      <nav aria-label="Main" className="flex h-full w-[68px] flex-col items-center gap-1 border-r bg-white py-3">
        <img src={logo} alt="Washinton" className="mb-3 size-9" />
        <NavLink to="/" end aria-label="Dashboard" title="Dashboard" className={({ isActive }) => clsx('flex size-10 items-center justify-center rounded-lg', isActive ? 'bg-brand-100 text-brand-800' : 'text-ink-soft hover:bg-brand-50')}><LayoutDashboard className="size-5" /></NavLink>
        {groups.map((m) => <button key={m.id} type="button" aria-label={m.label} title={m.label} onClick={() => { setOpen(m.id); onExpand?.() }} className={clsx('flex size-10 items-center justify-center rounded-lg', milestone?.id === m.id ? 'bg-brand-100 text-brand-800' : 'text-ink-soft hover:bg-brand-50')}><m.icon className="size-5" /></button>)}
      </nav>
    )
  }
  return (
    <nav aria-label="Main" className="flex h-full w-[272px] flex-col border-r bg-white">
      <div className="flex h-15 shrink-0 items-center gap-2.5 border-b px-4">
        <img src={logo} alt="" className="size-8" />
        <div className="min-w-0 flex-1 leading-tight"><p className="text-[15px] font-bold tracking-tight text-brand-900">Washinton</p><p className="text-xs text-ink-mute">Laundry operations</p></div>
        {onClose && <IconButton icon={X} label="Close menu" onClick={onClose} />}
      </div>
      <div className="scroll-slim flex-1 overflow-y-auto p-2.5">
        {can('Dashboard') && <NavLink to="/" end onClick={onNavigate} className={({ isActive }) => clsx('mb-1 flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 font-medium', isActive ? 'bg-brand-100 text-brand-900' : 'text-ink-soft hover:bg-brand-50 hover:text-ink')}><LayoutDashboard className="size-[18px]" aria-hidden />Dashboard</NavLink>}
        {groups.map((m) => {
          const expanded = open === m.id
          return (
            <div key={m.id}>
              <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : m.id)} className={clsx('flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left font-medium hover:bg-brand-50', milestone?.id === m.id ? 'text-brand-900' : 'text-ink-soft')}>
                <m.icon className="size-[18px] shrink-0" aria-hidden /><span className="flex-1 leading-tight">{m.label}</span><ChevronDown className={clsx('size-4 shrink-0 transition-transform', expanded && 'rotate-180')} aria-hidden />
              </button>
              {expanded && (
                <div className="mb-2 ml-[18px] border-l pl-2">
                  {m.sections.map((s) => {
                    // Long groups open on the active section; others start folded.
                    const many = m.sections.length > 3 || m.id === 'reports'
                    const key = m.id + s.label
                    const isOpen = many ? (s.label === section?.label ? !closed.includes(key) : closed.includes(key)) : !closed.includes(key)
                    return (
                      <div key={s.label} className="pt-1">
                        <button type="button" aria-expanded={isOpen} onClick={() => setClosed(closed.includes(key) ? closed.filter((k) => k !== key) : [...closed, key])} className="flex min-h-8 w-full items-center justify-between rounded-md px-2 text-left text-xs font-semibold text-ink-mute hover:text-ink">{s.label}<ChevronDown className={clsx('size-3.5 transition-transform', isOpen && 'rotate-180')} aria-hidden /></button>
                        {isOpen && s.items.map((i) => <NavLink key={i.path} to={i.path} end onClick={onNavigate} aria-current={activePath === i.path ? 'page' : undefined} className={clsx('flex min-h-9 items-center rounded-md px-2 text-[13px] lg:min-h-8', activePath === i.path ? 'bg-brand-100 font-semibold text-brand-900' : 'text-ink-soft hover:bg-brand-50 hover:text-ink')}>{i.label}</NavLink>)}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="border-t px-4 py-3 text-xs text-ink-mute">Demonstration data. Changes reset when you reload.</p>
    </nav>
  )
}
