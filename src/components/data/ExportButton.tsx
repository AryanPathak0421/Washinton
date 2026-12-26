import { Download } from 'lucide-react'
import { isValidElement, type ReactNode } from 'react'
import { Button } from '@/components/ui/primitives'
import { useFeedback } from '@/components/ui/overlay'
import { useCan, useScope } from '@/hooks/useData'
import { call, download, rule } from '@/services/api'
import { db } from '@/services/store'
import type { PermissionModule } from '@/types'
import { isoDay } from '@/utils/format'

/** The words inside a table cell. Badges and links keep theirs in props. */
export function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).filter(Boolean).join(' ')
  if (!isValidElement(node)) return ''
  const p = node.props as Record<string, ReactNode>
  // Customer and order links hold only an id.
  if (typeof p.id === 'string' && !p.children) return db.get('customers', p.id)?.name ?? db.get('orders', p.id)?.code ?? ''
  if (p.item) return String((p.item as unknown as { state?: string }).state ?? '')
  if (p.top !== undefined) return [p.top, p.bottom].map(textOf).filter(Boolean).join(', ')
  return textOf(p.children) || [p.title, p.primary, p.status, p.name, p.label, p.value, p.sub, p.secondary].map(textOf).filter(Boolean).join(' ')
}
/** A value that starts like a formula would run in Excel, so it gets a quote in front. Plain negative numbers are left alone. */
const cell = (v: string | number) => { const s = String(v), safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe }

/** Saves the rows on screen as a CSV file, which Excel opens. The server records who exported what. */
export function ExportButton({ name, table, filters, module, size }: { name: string; table: () => (string | number)[][]; filters?: string; module: PermissionModule; size?: 'sm' | 'md' }) {
  const { attempt } = useFeedback()
  const { label } = useScope()
  const can = useCan()
  if (!can(module, 'export')) return null
  const run = async () => {
    const rows = table()
    rule(rows.length > 1, 'There is nothing to export.')
    await call('POST', '/exports/log', { name, module, rows: rows.length - 1, filters: [label, filters].filter(Boolean).join(' · ') })
    download(new Blob([`\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${isoDay(new Date())}.csv`)
  }
  return <Button icon={Download} size={size} onClick={() => attempt(run, `${name} saved as a CSV file.`)}>Export</Button>
}
