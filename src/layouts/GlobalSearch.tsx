import { CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from '@/components/ui/overlay'
import { Input } from '@/components/ui/primitives'
import { useCan, useCollection } from '@/hooks/useData'
import { ALL_ITEMS } from '@/routes/navigation'

interface Hit { key: string; group: string; title: string; detail: string; to: string }
export function GlobalSearch() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true) } }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Search" className="flex size-10 items-center justify-center gap-2 rounded-lg text-ink-mute hover:bg-brand-50 md:h-9 md:w-full md:max-w-sm md:justify-start md:border md:border-line-strong md:bg-white md:px-3 md:hover:border-brand-300">
        <Search className="size-[18px] md:size-4" aria-hidden /><span className="flex-1 truncate text-left max-md:hidden">Search orders, customers, screens</span><kbd className="rounded border bg-canvas px-1.5 font-sans text-[11px] max-lg:hidden">Ctrl K</kbd>
      </button>
      {open && <SearchDialog onClose={() => setOpen(false)} />}
    </>
  )
}
function SearchDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const navigate = useNavigate()
  const can = useCan()
  const orders = useCollection('orders'), customers = useCollection('customers'), pickups = useCollection('pickups'), garments = useCollection('garments'), employees = useCollection('employees')
  const hits = useMemo(() => {
    const term = q.trim().toLowerCase()
    const has = (...v: (string | null)[]) => v.some((x) => x?.toLowerCase().includes(term))
    const screens: Hit[] = ALL_ITEMS.filter((i) => !i.path.includes(':') && can(i.module) && (!term || has(i.label, i.description))).slice(0, 6).map((i) => ({ key: i.path, group: 'Screens', title: i.label, detail: i.description, to: i.path }))
    if (term.length < 2) return screens
    return [
      ...(can('Orders') ? orders.filter((o) => has(o.code)).slice(0, 5).map((o): Hit => ({ key: o.id, group: 'Orders', title: o.code, detail: o.stage, to: `/orders/${o.id}` })) : []),
      ...(can('Pickups') ? pickups.filter((p) => has(p.code)).slice(0, 4).map((p): Hit => ({ key: p.id, group: 'Pickup requests', title: p.code, detail: p.status, to: `/pickups/${p.id}` })) : []),
      ...(can('Customers') ? customers.filter((c) => has(c.name, c.code, c.mobile)).slice(0, 5).map((c): Hit => ({ key: c.id, group: 'Customers', title: c.name, detail: `${c.code} · ${c.type}`, to: `/customers/${c.id}` })) : []),
      ...(can('Garments') ? garments.filter((g) => has(g.code)).slice(0, 4).map((g): Hit => ({ key: g.id, group: 'Garments', title: g.code!, detail: `${g.type} · ${g.stage}`, to: `/production/garments/${g.id}` })) : []),
      ...(can('Employees') ? employees.filter((e) => has(e.name, e.code)).slice(0, 4).map((e): Hit => ({ key: e.id, group: 'Employees', title: e.name, detail: e.roles.join(', '), to: `/employees/${e.id}` })) : []),
      ...screens,
    ]
  }, [q, orders, customers, pickups, garments, employees, can])
  const go = (h?: Hit) => { if (h) { navigate(h.to); onClose() } }
  return (
    <Modal title="Search" onClose={onClose}>
      <Input data-autofocus type="search" role="combobox" aria-expanded aria-controls="search-results" aria-activedescendant={hits[at] && `hit-${at}`} aria-label="Search" placeholder="Order ID, pickup ID, customer, garment or screen" value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, hits.length - 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)) } if (e.key === 'Enter') go(hits[at]) }} />
      <ul id="search-results" role="listbox" aria-label="Results" className="mt-3 min-h-64">
        {hits.map((h, i) => (
          <li key={h.group + h.key} role="option" id={`hit-${i}`} aria-selected={i === at}>
            {hits[i - 1]?.group !== h.group && <p className="px-2.5 pt-2.5 pb-1 text-xs font-medium text-ink-mute">{h.group}</p>}
            <button type="button" tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => go(h)} className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-2.5 text-left ${i === at ? 'bg-brand-50' : ''}`}><span className="shrink-0 font-medium">{h.title}</span><span className="min-w-0 flex-1 truncate text-[13px] text-ink-mute">{h.detail}</span>{i === at && <CornerDownLeft className="size-4 text-ink-mute" aria-hidden />}</button>
          </li>
        ))}
        {!hits.length && <li className="py-12 text-center text-ink-mute">Nothing matches “{q}”.</li>}
      </ul>
    </Modal>
  )
}
