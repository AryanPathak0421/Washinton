import { Download } from 'lucide-react'
import { useState } from 'react'
import { Button, DescriptionList, Notice } from '@/components/ui/primitives'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { useCan, useScope } from '@/hooks/useData'
import { requestExport } from '@/services/platform.service'
import type { PermissionModule } from '@/types'
import { dateTime, number } from '@/utils/format'

/** XLSX / PDF export request. File generation belongs to the backend, and the dialog says so. */
export function ExportButton({ name, rows, filters, module, size }: { name: string; rows: number; filters?: string; module: PermissionModule; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false)
  const [format, setFormat] = useState<'XLSX' | 'PDF'>('XLSX')
  const { toast } = useFeedback()
  const { label } = useScope()
  const can = useCan()
  if (!can(module, 'export')) return null
  const applied = [label, filters].filter(Boolean).join(' · ')
  return (
    <>
      <Button icon={Download} size={size} onClick={() => setOpen(true)}>Export</Button>
      {open && (
        <Modal size="sm" title={`Export ${name.toLowerCase()}`} onClose={() => setOpen(false)} footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => { requestExport({ name, format, filters: applied, rows }); toast(`${format} export request recorded.`); setOpen(false) }}>Request {format}</Button></>}>
          <fieldset className="mb-5 grid grid-cols-2 gap-2">
            <legend className="mb-1.5 text-[13px] font-medium text-ink-soft">Format</legend>
            {(['XLSX', 'PDF'] as const).map((f) => (
              <label key={f} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-line-strong px-3 py-2.5 has-checked:border-brand-600 has-checked:bg-brand-50">
                <input type="radio" name="format" className="accent-brand-700" checked={format === f} onChange={() => setFormat(f)} />
                <span><span className="block font-medium">{f}</span><span className="text-xs text-ink-mute">{f === 'XLSX' ? 'Excel workbook' : 'Print-ready'}</span></span>
              </label>
            ))}
          </fieldset>
          <DescriptionList columns={1} items={[['Filters applied', applied], ['Detail rows', number(rows)], ['Generation time', dateTime(new Date().toISOString())]]} />
          <Notice className="mt-5">File generation runs on the backend, which is not connected in this phase. The request is recorded in the audit log.</Notice>
        </Modal>
      )}
    </>
  )
}
