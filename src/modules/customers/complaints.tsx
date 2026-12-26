import clsx from 'clsx'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DataTable } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { TwoLine } from '@/components/domain/domain'
import { Drawer } from '@/components/ui/overlay'
import { Button, DescriptionList } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useLookup, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { replyToComplaint } from '@/services/customers.service'
import type { Complaint } from '@/types'
import { ago, dateTime } from '@/utils/format'

const CATEGORIES = ['Damaged item', 'Missing item', 'Not clean', 'Late', 'Payment', 'Something else']
const Status = ({ of }: { of: Complaint }) => <StatusBadge status={of.status} label={of.status === 'Open' ? 'Waiting for us' : undefined} tone={({ Open: 'amber', Answered: 'blue', Resolved: 'green' } as const)[of.status]} />
function ComplaintDrawer({ c, onClose }: { c: Complaint; onClose: () => void }) {
  const can = useCan(), city = useLookup('cities'), navigate = useNavigate(), [reply, setReply] = useState(false)
  return (
    <Drawer title={c.category} subtitle={<span className="flex items-center gap-2"><TagId muted>{c.code}</TagId><Status of={c} /></span>} onClose={onClose} footer={<>{c.orderId && can('Orders', 'view') && <Button onClick={() => navigate(`/orders/${c.orderId}`)}>Open order</Button>}{can('Enquiries', 'edit') && <Button variant="primary" onClick={() => setReply(true)}>Reply</Button>}</>}>
      <DescriptionList items={[['Customer', c.customer.name], ['Mobile', c.customer.mobile], ['Order', c.orderCode ?? 'Not about an order'], ['City', city(c.cityId)?.name ?? 'Not known'], ['Received', dateTime(c.createdAt)], ['Resolved', c.resolvedAt ? dateTime(c.resolvedAt) : 'Not yet']]} />
      <div><h3 className="mb-2 font-semibold">Conversation</h3><ul className="space-y-3">{c.messages.map((m, i) => <li key={i} className={clsx('rounded-lg border px-3.5 py-2.5', m.internal && 'border-dashed bg-amber-50')}><p className="break-words whitespace-pre-wrap">{m.text}</p><p className="mt-1 text-xs text-ink-mute">{m.fromCustomer ? `${m.by} (customer)` : m.internal ? `${m.by}, internal note` : m.by}, {dateTime(m.at)}</p></li>)}</ul></div>
      {reply && <FormDialog as="modal" size="sm" columns={1} title={`Reply to ${c.customer.name}`} defaults={{ action: 'Reply' }} fields={[{ name: 'text', label: 'Message', type: 'textarea', required: true }, { name: 'action', label: 'What to do', type: 'select', options: [{ value: 'Reply', label: 'Send to the customer' }, { value: 'Reply and resolve', label: 'Send to the customer and resolve' }, { value: 'Internal note', label: 'Internal note, not shown to the customer' }], required: true }]} submitLabel="Save" success="Saved." onClose={() => setReply(false)} onSubmit={(v) => replyToComplaint(c, v.text, v.action)} />}
    </Drawer>
  )
}
export function Complaints() {
  const rows = useScoped('complaints'), { id } = useParams(), navigate = useNavigate(), shown = rows.find((c) => c.id === id)
  const count = (s: Complaint['status']) => rows.filter((c) => c.status === s).length
  return (
    <Page>
      <Stats items={[{ label: 'Complaints', value: rows.length }, { label: 'Waiting for us', value: count('Open') }, { label: 'Answered', value: count('Answered') }, { label: 'Resolved', value: count('Resolved') }]} />
      <DataTable rows={rows} columns={[{ key: 'c', header: 'Customer', cell: (c) => <TwoLine top={c.customer.name} bottom={c.customer.mobile} />, sort: (c) => c.customer.name, mobile: 'title' }, { key: 'code', header: 'Complaint ID', cell: (c) => <TagId muted>{c.code}</TagId> }, { key: 'cat', header: 'About', cell: (c) => <TwoLine top={c.category} bottom={c.orderCode ?? 'No order'} /> }, { key: 'last', header: 'Last message', cell: (c) => ago(c.messages.at(-1)!.at), sort: (c) => c.messages.at(-1)!.at }, { key: 'status', header: 'Status', cell: (c) => <Status of={c} />, mobile: 'status' }, { key: 'at', header: 'Received', cell: (c) => ago(c.createdAt), sort: (c) => c.createdAt }]}
        tabs={[{ value: 'open', label: 'Waiting for us', match: (c) => c.status === 'Open' }, { value: 'answered', label: 'Answered', match: (c) => c.status === 'Answered' }, { value: 'resolved', label: 'Resolved', match: (c) => c.status === 'Resolved' }, { value: 'all', label: 'All', match: () => true }]} filters={[{ key: 'cat', label: 'About', options: CATEGORIES, match: (c, v) => c.category === v }]} dateOf={(c) => c.createdAt}
        searchText={(c) => `${c.customer.name} ${c.customer.mobile} ${c.code} ${c.orderCode ?? ''}`} searchPlaceholder="Name, mobile, complaint or order" exportAs={{ name: 'Complaints', module: 'Enquiries' }} onRowClick={(c) => navigate(`/complaints/${c.id}`)} emptyTitle="No complaints" />
      {shown && <ComplaintDrawer c={shown} onClose={() => navigate('/complaints')} />}
    </Page>
  )
}
