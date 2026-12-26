import clsx from 'clsx'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, ListFilter, Search, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Button, EmptyState, IconButton, Input, Select, Tabs, type Option } from '@/components/ui/primitives'
import { useMediaQuery } from '@/hooks/useData'
import type { PermissionModule } from '@/types'
import { inRange, presetRange, rangeLabel } from '@/utils/range'
import { DateRangePicker } from './DateRangePicker'
import { ExportButton, textOf } from './ExportButton'

export interface Column<T> {
  key: string
  header: string
  cell: (row: T) => ReactNode
  sort?: (row: T) => string | number
  align?: 'right'
  /** Phone card layout: title = first line, status = top right, hide = omitted. */
  mobile?: 'title' | 'status' | 'hide'
}
export interface TableFilter<T> { key: string; label: string; options: Option[]; match: (row: T, value: string) => boolean }
export interface RowAction { label: string; onClick: () => void; primary?: boolean; danger?: boolean }
export interface TableTab<T> { value: string; label: string; match: (row: T) => boolean }

interface Props<T> {
  rows: T[]
  columns: Column<T>[]
  searchText?: (row: T) => string
  searchPlaceholder?: string
  filters?: TableFilter<T>[]
  tabs?: TableTab<T>[]
  initialTab?: string
  dateOf?: (row: T) => string | null
  onRowClick?: (row: T) => void
  actions?: (row: T) => RowAction[]
  selection?: { ids: string[]; onChange: (ids: string[]) => void; disabled?: (row: T) => boolean }
  exportAs?: { name: string; module: PermissionModule }
  emptyTitle?: string
  emptyText?: string
  pageSize?: number
  rowTone?: (row: T) => 'red' | 'amber' | undefined
  embedded?: boolean
}

export function DataTable<T extends { id: string }>({ rows, columns, searchText, searchPlaceholder = 'Search', filters = [], tabs, initialTab, dateOf, onRowClick, actions, selection, exportAs, emptyTitle = 'Nothing here yet', emptyText, pageSize: initialSize = 10, rowTone, embedded }: Props<T>) {
  const [query, setQuery] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [range, setRange] = useState(() => presetRange('all'))
  const [tab, setTab] = useState(initialTab ?? tabs?.[0]?.value ?? '')
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(initialSize)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const desktop = useMediaQuery('(min-width: 768px)')
  const change = <A,>(fn: (v: A) => void) => (v: A) => { fn(v); setPage(1) }

  const base = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => (!q || (searchText?.(r) ?? '').toLowerCase().includes(q)) && filters.every((f) => !values[f.key] || f.match(r, values[f.key])) && (!dateOf || inRange(dateOf(r), range)))
  }, [rows, query, values, range]) // eslint-disable-line react-hooks/exhaustive-deps
  const activeTab = tabs?.find((t) => t.value === tab)
  const visible = useMemo(() => {
    const list = activeTab ? base.filter(activeTab.match) : base
    const by = sort && columns.find((c) => c.key === sort.key)?.sort
    if (!by) return list
    return [...list].sort((a, b) => { const x = by(a), y = by(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort!.dir })
  }, [base, tab, sort]) // eslint-disable-line react-hooks/exhaustive-deps

  const pages = Math.max(1, Math.ceil(visible.length / pageSize))
  const current = Math.min(page, pages)
  const slice = visible.slice((current - 1) * pageSize, current * pageSize)
  const activeFilters = Object.values(values).filter(Boolean).length + (range.preset !== 'all' ? 1 : 0)
  const clear = () => { setValues({}); setRange(presetRange('all')); setQuery(''); setPage(1) }
  const filterText = [activeTab?.label, ...filters.filter((f) => values[f.key]).map((f) => `${f.label}: ${f.options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)).find((o) => o.value === values[f.key])?.label}`), range.preset !== 'all' && rangeLabel(range), query && `“${query}”`].filter(Boolean).join(' · ')
  const hasTools = searchText || filters.length || dateOf || exportAs
  const toggle = (id: string) => selection!.onChange(selection!.ids.includes(id) ? selection!.ids.filter((x) => x !== id) : [...selection!.ids, id])
  const title = columns.find((c) => c.mobile === 'title') ?? columns[0]
  const status = columns.find((c) => c.mobile === 'status')

  // Amounts and counts go out as plain numbers, everything else as the words on screen.
  const table = () => { const cols = columns.filter((c) => c.header); return [cols.map((c) => c.header), ...visible.map((r) => cols.map((c) => { const v = c.align && c.sort?.(r); return typeof v === 'number' ? v : textOf(c.cell(r)) }))] }
  const actionButtons = (r: T) => {
    const list = actions?.(r) ?? []
    return list.map((a) => <Button key={a.label} size="sm" variant={a.danger ? 'danger' : a.primary ? 'primary' : 'secondary'} onClick={(e) => { e.stopPropagation(); a.onClick() }}>{a.label}</Button>)
  }

  return (
    <div className={clsx('min-w-0', !embedded && 'rounded-xl border bg-white shadow-card')}>
      {tabs && <Tabs className="px-2 sm:px-3" items={tabs.map((t) => ({ value: t.value, label: t.label, count: base.filter(t.match).length }))} value={tab} onChange={change(setTab)} />}
      {hasTools && (
        <div className={clsx('flex flex-wrap items-center gap-2 py-3', !embedded && 'px-3 sm:px-4')}>
          {searchText && (
            <div className="relative min-w-0 flex-1 basis-48 sm:max-w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-mute" aria-hidden />
              <Input type="search" aria-label={searchPlaceholder} placeholder={searchPlaceholder} className="pl-8.5" value={query} onChange={(e) => change(setQuery)(e.target.value)} />
            </div>
          )}
          {(filters.length > 0 || dateOf) && <Button icon={ListFilter} className="lg:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>Filters{activeFilters ? ` (${activeFilters})` : ''}</Button>}
          <div className={clsx('flex-wrap items-center gap-2 max-lg:order-last max-lg:w-full', filtersOpen ? 'flex' : 'hidden lg:flex')}>
            {filters.map((f) => <Select key={f.key} aria-label={f.label} className="w-full sm:w-40" placeholder={f.label} options={f.options} value={values[f.key] ?? ''} onChange={(e) => change(setValues)({ ...values, [f.key]: e.target.value })} />)}
            {dateOf && <DateRangePicker value={range} onChange={change(setRange)} />}
            {activeFilters > 0 && <Button variant="ghost" icon={X} onClick={clear}>Clear</Button>}
          </div>
          {exportAs && <div className="ml-auto"><ExportButton {...exportAs} table={table} filters={filterText} /></div>}
        </div>
      )}

      {!slice.length ? (
        <EmptyState title={rows.length ? 'No matches' : emptyTitle} action={rows.length && (query || activeFilters) ? <Button onClick={clear}>Clear search and filters</Button> : undefined}>{rows.length ? 'Nothing fits the current tab, search and filters.' : emptyText}</EmptyState>
      ) : desktop ? (
        <div className="scroll-slim overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-y bg-canvas/70 text-xs text-ink-mute">
                {selection && <th className="w-10 pl-4"><input type="checkbox" aria-label="Select all on this page" className="size-4 accent-brand-700" checked={slice.filter((r) => !selection.disabled?.(r)).every((r) => selection.ids.includes(r.id))} onChange={(e) => { const ids = slice.filter((r) => !selection.disabled?.(r)).map((r) => r.id); selection.onChange(e.target.checked ? [...new Set([...selection.ids, ...ids])] : selection.ids.filter((x) => !ids.includes(x))) }} /></th>}
                {columns.map((c) => (
                  <th key={c.key} scope="col" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} className={clsx('px-3 py-2 font-medium whitespace-nowrap first:pl-4 last:pr-4', c.align === 'right' && 'text-right')}>
                    {c.sort ? (
                      <button type="button" className={clsx('inline-flex items-center gap-1 hover:text-ink', sort?.key === c.key && 'text-ink')} onClick={() => setSort(sort?.key === c.key ? (sort.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}>
                        {c.header}{sort?.key === c.key ? (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : <ChevronsUpDown className="size-3 opacity-50" />}
                      </button>
                    ) : c.header}
                  </th>
                ))}
                {actions && <th className="px-3 py-2 pr-4 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {slice.map((r) => (
                <tr key={r.id} onClick={onRowClick ? () => onRowClick(r) : undefined} className={clsx('border-b last:border-b-0', onRowClick && 'cursor-pointer hover:bg-brand-50/50', rowTone?.(r) === 'red' && 'shadow-[inset_3px_0_0_#dc2626]', rowTone?.(r) === 'amber' && 'shadow-[inset_3px_0_0_#f59e0b]')}>
                  {selection && <td className="pl-4" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label="Select row" className="size-4 accent-brand-700" disabled={selection.disabled?.(r)} checked={selection.ids.includes(r.id)} onChange={() => toggle(r.id)} /></td>}
                  {columns.map((c, i) => <td key={c.key} className={clsx('px-3 py-2.5 first:pl-4 last:pr-4', c.align === 'right' && 'tnum text-right whitespace-nowrap')}>{i === 0 && onRowClick ? <button type="button" className="rounded text-left" onClick={(e) => { e.stopPropagation(); onRowClick(r) }}>{c.cell(r)}</button> : c.cell(r)}</td>)}
                  {actions && <td className="px-3 py-2 pr-4"><div className="flex justify-end gap-1.5">{actionButtons(r)}</div></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="divide-y border-t">
          {slice.map((r) => (
            <li key={r.id} className={clsx('px-3.5 py-3.5', rowTone?.(r) === 'red' && 'shadow-[inset_3px_0_0_#dc2626]', rowTone?.(r) === 'amber' && 'shadow-[inset_3px_0_0_#f59e0b]')}>
              <div className="flex items-start gap-2.5">
                {selection && <input type="checkbox" aria-label="Select row" className="mt-1 size-5 accent-brand-700" disabled={selection.disabled?.(r)} checked={selection.ids.includes(r.id)} onChange={() => toggle(r.id)} />}
                <div className="min-w-0 flex-1">{onRowClick ? <button type="button" className="min-h-8 text-left font-medium" onClick={() => onRowClick(r)}>{title.cell(r)}</button> : <div className="font-medium">{title.cell(r)}</div>}</div>
                {status && status !== title && status.cell(r)}
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
                {columns.filter((c) => c !== title && c !== status && c.mobile !== 'hide').map((c) => <div key={c.key} className="min-w-0"><dt className="text-xs text-ink-mute">{c.header}</dt><dd className="tnum break-words">{c.cell(r)}</dd></div>)}
              </dl>
              {actions && !!actions(r).length && <div className="mt-3 flex flex-wrap gap-2">{actionButtons(r)}</div>}
            </li>
          ))}
        </ul>
      )}

      {visible.length > 0 && (visible.length > 5 || pages > 1) && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-[13px] text-ink-mute sm:px-4">
          <span className="tnum">{(current - 1) * pageSize + 1}–{Math.min(current * pageSize, visible.length)} of {visible.length}</span>
          <div className="flex items-center gap-1">
            <Select aria-label="Rows per page" className="!min-h-8 !w-[6.5rem] !text-[13px] max-sm:hidden" value={String(pageSize)} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1) }} options={[...new Set([initialSize, 10, 25, 50])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: `${n} rows` }))} />
            <IconButton icon={ChevronLeft} label="Previous page" disabled={current === 1} onClick={() => setPage(current - 1)} />
            <span className="tnum px-1">{current} / {pages}</span>
            <IconButton icon={ChevronRight} label="Next page" disabled={current === pages} onClick={() => setPage(current + 1)} />
          </div>
        </footer>
      )}
    </div>
  )
}
