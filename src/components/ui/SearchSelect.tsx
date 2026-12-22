import clsx from 'clsx'
import { ChevronDown, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Menu } from './overlay'
import { Input } from './primitives'

/** `search` adds text that finds the option without being shown, such as a mobile number. */
export interface SearchOption { value: string; label: string; search?: string }
interface Props { options: SearchOption[]; value: string | undefined; onChange: (value: string) => void; label: string; placeholder?: string; className?: string }

/** A dropdown with a search box, for lists too long to scroll. */
export function SearchSelect({ options, value, onChange, label, placeholder = 'Search', className }: Props) {
  const button = useRef<HTMLButtonElement>(null)
  return (
    <div className={clsx('w-full', className)}>
      <Menu label={label} width="w-full" trigger={({ open, toggle }) => (
        <button ref={button} type="button" aria-label={`${label}: ${options.find((o) => o.value === value)?.label ?? 'none chosen'}`} aria-haspopup="listbox" aria-expanded={open} onClick={toggle} className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-line-strong bg-white px-3 text-left text-base hover:border-brand-300 md:min-h-9 md:text-sm">
          <span className="truncate">{options.find((o) => o.value === value)?.label ?? 'Choose'}</span><ChevronDown className="size-4 shrink-0 text-ink-mute" aria-hidden />
        </button>
      )}>
        {(close) => <Panel options={options} value={value} label={label} placeholder={placeholder} onPick={(v) => { onChange(v); close(); button.current?.focus() }} onCancel={() => { close(); button.current?.focus() }} />}
      </Menu>
    </div>
  )
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, '')
function Panel({ options, value, label, placeholder, onPick, onCancel }: Pick<Props, 'options' | 'value' | 'label' | 'placeholder'> & { onPick: (v: string) => void; onCancel: () => void }) {
  const id = useId(), list = useRef<HTMLUListElement>(null)
  const [q, setQ] = useState(''), [at, setAt] = useState(() => Math.max(0, options.findIndex((o) => o.value === value)))
  // Spaces are ignored, so 9000000400 finds 90000 00400.
  const hits = options.filter((o) => squash(`${o.label} ${o.search ?? ''}`).includes(squash(q)))
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }) }, [at])
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, hits.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (hits[at]) onPick(hits[at].value) }
    else if (e.key === 'Escape') { e.stopPropagation(); onCancel() }
    else if (e.key === 'Tab') onCancel()
  }
  return (
    <>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-mute" aria-hidden />
        <Input autoFocus role="combobox" aria-expanded aria-controls={`${id}-list`} aria-activedescendant={hits[at] ? `${id}-${at}` : undefined} aria-autocomplete="list" aria-label={`Search ${label.toLowerCase()}`} placeholder={placeholder} autoComplete="off" className="!pl-9" value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={key} />
      </div>
      <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} className="scroll-slim mt-1.5 max-h-72 overflow-y-auto">
        {hits.map((o, i) => <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={o.value === value} onClick={() => onPick(o.value)} onMouseMove={() => setAt(i)} className={clsx('cursor-pointer rounded-lg px-2.5 py-2 text-sm', i === at && 'bg-brand-50', o.value === value && 'font-medium text-brand-800')}>{o.label}</li>)}
      </ul>
      {!hits.length && <p role="status" className="px-2.5 py-4 text-center text-[13px] text-ink-mute">No match found</p>}
    </>
  )
}
