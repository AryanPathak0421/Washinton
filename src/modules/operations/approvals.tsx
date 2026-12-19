import { Plus } from 'lucide-react'
import { useState } from 'react'
import { DataTable } from '@/components/data/DataTable'
import { FormDialog } from '@/components/data/EntityForm'
import { Stats } from '@/components/data/Stats'
import { CustomerName, OrderLink, TwoLine } from '@/components/domain/domain'
import { Modal, useFeedback } from '@/components/ui/overlay'
import { Button, DescriptionList, Field, Input, Notice } from '@/components/ui/primitives'
import { StatusBadge, TagId } from '@/components/ui/status'
import { useCan, useCollection, useCurrentEmployee, useLookup, usePlaceName, useScoped } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { closeCash, createCreditNote, decideExpense, decideRefund, expectedCash, invoiceTotal, issueCreditNote, raiseExpense, raiseRefund } from '@/services/operations.service'
import { isOwner } from '@/services/session'
import type { CashClosing, Expense, Refund } from '@/types'
import { ago, date, inr, isoDay } from '@/utils/format'
import { sum } from '@/utils/metrics'

const CATEGORIES = ['Utilities', 'Fuel', 'Maintenance', 'Local purchase', 'Packaging', 'Return cost', 'Rent', 'Other']

export function Expenses() {
  const rows = useScoped('expenses'), locations = useScoped('locations').filter((l) => l.status === 'Active'), place = usePlaceName(), can = useCan(), [add, setAdd] = useState(false)
  return (
    <Page actions={can('Expenses', 'create') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Add expense</Button>}>
      <Stats items={[{ label: 'Approved', value: inr(sum(rows.filter((e) => e.status === 'Approved'), (e) => e.amount)) }, { label: 'Waiting for approval', value: rows.filter((e) => e.status === 'Pending').length, to: '/finance/expense-approvals' }, { label: 'With the Owner', value: rows.filter((e) => e.status === 'Awaiting Owner').length }, { label: 'Missing a bill', value: rows.filter((e) => !e.billAttached && e.status !== 'Rejected').length, tone: 'amber' }]} />
      <DataTable rows={rows} searchText={(e) => `${e.code} ${e.description} ${e.raisedBy}`} searchPlaceholder="Expense, description or person" dateOf={(e) => e.raisedAt} filters={[{ key: 'c', label: 'Category', options: CATEGORIES, match: (e, v) => e.category === v }, { key: 's', label: 'Status', options: ['Pending', 'Awaiting Owner', 'Approved', 'Rejected'], match: (e, v) => e.status === v }]} exportAs={{ name: 'Expenses', module: 'Expenses' }} columns={[{ key: 'c', header: 'Expense', cell: (e) => <TwoLine top={e.description} bottom={e.code} />, mobile: 'title' }, { key: 'k', header: 'Category', cell: (e) => e.category, sort: (e) => e.category }, { key: 'l', header: 'Location', cell: (e) => place(e.locationId) }, { key: 'r', header: 'Raised by', cell: (e) => e.raisedBy }, { key: 'b', header: 'Bill', cell: (e) => (e.billAttached ? 'Attached' : <span className="text-amber-800">Missing</span>) }, { key: 'a', header: 'Amount', align: 'right', cell: (e) => inr(e.amount), sort: (e) => e.amount }, { key: 's', header: 'Status', cell: (e) => <StatusBadge status={e.status} />, mobile: 'status' }, { key: 'at', header: 'Date', cell: (e) => date(e.raisedAt), sort: (e) => e.raisedAt }]} />
      {add && <FormDialog title="Add expense" fields={[{ name: 'locationId', label: 'Location', type: 'select', options: locations.map((l) => ({ value: l.id, label: l.name })), required: true }, { name: 'category', label: 'Category', type: 'select', options: CATEGORIES, required: true, help: (v) => (v.category === 'Local purchase' ? 'For emergencies only. The bill is required.' : undefined) }, { name: 'description', label: 'Supplier, items and reason', type: 'textarea', required: true }, { name: 'amount', label: 'Amount (₹)', type: 'number', min: 1, required: true }, { name: 'billAttached', label: 'I have the supporting bill', type: 'checkbox' }]} defaults={{ locationId: locations.length === 1 ? locations[0].id : '' }} submitLabel="Submit for approval" success="Expense submitted." onClose={() => setAdd(false)} onSubmit={(v) => raiseExpense({ locationId: v.locationId, category: v.category, description: v.description, amount: v.amount, billAttached: !!v.billAttached })} />}
    </Page>
  )
}
export function ExpenseApprovals() {
  const rows = useScoped('expenses').filter((e) => ['Pending', 'Awaiting Owner'].includes(e.status)), limit = useCollection('company')[0].expenseApprovalLimit, me = useCurrentEmployee(), owner = isOwner(me), place = usePlaceName(), can = useCan(), { confirm, attempt, toast } = useFeedback()
  const decide = async (e: Expense, approve: boolean) => {
    const beyond = !owner && (limit === null || e.amount > limit)
    const { ok, reason } = await confirm({ title: beyond ? `Send ${e.code} to the Owner?` : `${approve ? 'Approve' : 'Reject'} ${inr(e.amount)}?`, body: beyond ? (limit === null ? 'No City Manager limit is set, so the Owner decides.' : `This is above the ${inr(limit)} limit.`) : `${e.description}, ${place(e.locationId)}.`, confirmLabel: beyond ? 'Send to Owner' : approve ? 'Approve' : 'Reject', danger: !approve && !beyond, reason: approve || beyond ? 'optional' : 'required', reasonLabel: 'Note' })
    if (ok) { let r = ''; if (attempt(() => { r = decideExpense(e, approve, reason) })) toast(r === 'escalated' ? `${e.code} sent to the Owner.` : `${e.code} ${r}.`) }
  }
  return (
    <Page>
      <Notice tone={limit === null ? 'warning' : 'info'} action={owner && <Button size="sm" to="/company">Set limit</Button>}>{limit === null ? 'The City Manager approval limit is not confirmed yet, so every expense needs the Owner.' : `City Managers can approve up to ${inr(limit)}. Larger amounts need the Owner.`}</Notice>
      <DataTable rows={rows} tabs={[{ value: 'mine', label: owner ? 'All waiting' : 'Waiting for you', match: (e) => owner || e.status === 'Pending' }, { value: 'owner', label: 'With the Owner', match: (e) => e.status === 'Awaiting Owner' }]} emptyTitle="Nothing to approve" columns={[{ key: 'c', header: 'Expense', cell: (e) => <TwoLine top={e.description} bottom={`${e.code}, ${e.category}`} />, mobile: 'title' }, { key: 'l', header: 'Location', cell: (e) => place(e.locationId) }, { key: 'r', header: 'Raised by', cell: (e) => <TwoLine top={e.raisedBy} bottom={ago(e.raisedAt)} /> }, { key: 'b', header: 'Bill', cell: (e) => (e.billAttached ? 'Attached' : <span className="text-amber-800">Missing</span>) }, { key: 'a', header: 'Amount', align: 'right', cell: (e) => inr(e.amount), sort: (e) => e.amount }, { key: 's', header: 'Status', cell: (e) => <StatusBadge status={e.status} />, mobile: 'status' }]} actions={can('Expenses', 'approve') ? (e) => (owner || e.status === 'Pending' ? [{ label: 'Reject', danger: true, onClick: () => decide(e, false) }, { label: 'Approve', primary: true, onClick: () => decide(e, true) }] : []) : undefined} />
    </Page>
  )
}
export function Refunds() {
  const rows = useScoped('refunds'), orders = useScoped('orders').filter((o) => o.paid > 0), customer = useLookup('customers'), owner = isOwner(useCurrentEmployee()), can = useCan(), { confirm, attempt } = useFeedback(), [add, setAdd] = useState(false)
  const decide = async (r: Refund, approve: boolean) => { const { ok, reason } = await confirm({ title: `${approve ? 'Approve' : 'Reject'} ${inr(r.amount)} ${r.kind.toLowerCase()}?`, body: approve && r.kind === 'Refund' ? 'A draft credit note is created. No money moves in this demo.' : r.reason, confirmLabel: approve ? 'Approve' : 'Reject', danger: !approve, reason: approve ? 'optional' : 'required', reasonLabel: 'Note' }); if (ok) attempt(() => decideRefund(r, approve, reason), `${r.code} ${approve ? 'approved' : 'rejected'}.`) }
  return (
    <Page actions={can('Refunds', 'create') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Raise request</Button>}>
      {!owner && <Notice>Only the Owner can approve. Do not promise a refund or compensation to a customer before it is approved.</Notice>}
      <DataTable rows={rows} tabs={[{ value: 'w', label: 'Waiting for Owner', match: (r) => r.status === 'Awaiting Owner' }, { value: 'd', label: 'Decided', match: (r) => r.status !== 'Awaiting Owner' }]} searchText={(r) => `${r.code} ${customer(r.customerId)?.name}`} searchPlaceholder="Request or customer" filters={[{ key: 'k', label: 'Type', options: ['Refund', 'Compensation'], match: (r, v) => r.kind === v }]} exportAs={{ name: 'Refund requests', module: 'Refunds' }} emptyTitle="No requests" columns={[{ key: 'c', header: 'Request', cell: (r) => <TwoLine top={<TagId muted>{r.code}</TagId>} bottom={r.kind} />, mobile: 'title' }, { key: 'u', header: 'Customer', cell: (r) => <CustomerName id={r.customerId} /> }, { key: 'o', header: 'Order', cell: (r) => <OrderLink id={r.orderId} /> }, { key: 'r', header: 'Reason', cell: (r) => <TwoLine top={<span className="font-normal">{r.reason}</span>} bottom={r.decisionNote} /> }, { key: 'b', header: 'Raised by', cell: (r) => r.raisedBy }, { key: 'a', header: 'Amount', align: 'right', cell: (r) => inr(r.amount), sort: (r) => r.amount }, { key: 's', header: 'Status', cell: (r) => <StatusBadge status={r.status} />, mobile: 'status' }]} actions={owner ? (r) => (r.status === 'Awaiting Owner' ? [{ label: 'Reject', danger: true, onClick: () => decide(r, false) }, { label: 'Approve', primary: true, onClick: () => decide(r, true) }] : []) : undefined} />
      {add && <FormDialog title="Raise refund or compensation" fields={[{ name: 'orderId', label: 'Order', type: 'select', required: true, wide: true, options: orders.slice(0, 80).map((o) => ({ value: o.id, label: `${o.code}, ${customer(o.customerId)?.name}, paid ${inr(o.paid)}` })) }, { name: 'kind', label: 'Type', type: 'select', options: ['Refund', 'Compensation'], required: true }, { name: 'amount', label: 'Amount (₹)', type: 'number', min: 1, required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]} submitLabel="Send to Owner" success="Request sent to the Owner." onClose={() => setAdd(false)} onSubmit={(v) => raiseRefund({ orderId: v.orderId, kind: v.kind, amount: v.amount, reason: v.reason })} />}
    </Page>
  )
}
export function CreditNotes() {
  const rows = useScoped('creditNotes'), invoices = useScoped('invoices').filter((v) => v.status !== 'Draft'), invoice = useLookup('invoices'), customer = useLookup('customers'), can = useCan(), { attempt } = useFeedback(), [add, setAdd] = useState(false)
  return (
    <Page actions={can('Billing', 'approve') && <Button variant="primary" icon={Plus} onClick={() => setAdd(true)}>Create credit note</Button>}>
      <DataTable rows={rows} searchText={(c) => `${c.code} ${invoice(c.invoiceId)?.code} ${customer(c.customerId)?.name}`} searchPlaceholder="Credit note, invoice or customer" filters={[{ key: 's', label: 'Status', options: ['Draft', 'Issued'], match: (c, v) => c.status === v }]} exportAs={{ name: 'Credit notes', module: 'Billing' }} emptyTitle="No credit notes" columns={[{ key: 'c', header: 'Credit note', cell: (c) => <TagId muted>{c.code}</TagId>, mobile: 'title' }, { key: 'i', header: 'Invoice', cell: (c) => invoice(c.invoiceId)?.code }, { key: 'u', header: 'Customer', cell: (c) => <CustomerName id={c.customerId} /> }, { key: 'r', header: 'Reason', cell: (c) => c.reason }, { key: 'a', header: 'Amount', align: 'right', cell: (c) => inr(c.amount), sort: (c) => c.amount }, { key: 's', header: 'Status', cell: (c) => <StatusBadge status={c.status} tone={c.status === 'Issued' ? 'green' : 'neutral'} />, mobile: 'status' }, { key: 'at', header: 'Date', cell: (c) => date(c.issuedAt), sort: (c) => c.issuedAt }]} actions={can('Billing', 'approve') ? (c) => (c.status === 'Draft' ? [{ label: 'Issue', primary: true, onClick: () => attempt(() => issueCreditNote(c), `${c.code} issued.`) }] : []) : undefined} />
      {add && <FormDialog title="Create credit note" fields={[{ name: 'invoiceId', label: 'Invoice', type: 'select', required: true, wide: true, options: invoices.slice(0, 80).map((v) => ({ value: v.id, label: `${v.code}, ${customer(v.customerId)?.name}, ${inr(invoiceTotal(v))}` })) }, { name: 'amount', label: 'Amount (₹)', type: 'number', min: 1, required: true }, { name: 'reason', label: 'Reason', type: 'textarea', required: true }]} submitLabel="Save draft" success="Draft credit note created." onClose={() => setAdd(false)} onSubmit={(v) => createCreditNote({ invoiceId: v.invoiceId, amount: v.amount, reason: v.reason })} />}
    </Page>
  )
}

export function CashClosingPage() {
  const rows = useScoped('cashClosings'), place = usePlaceName(), can = useCan(), [open, setOpen] = useState<CashClosing | null>(null), today = isoDay(new Date()), now = rows.filter((c) => c.status === 'Open')
  return (
    <Page>
      <Stats items={[{ label: 'To close today', value: now.length }, { label: 'Expected cash today', value: inr(sum(now, expectedCash)) }, { label: 'With discrepancy', value: rows.filter((c) => c.status === 'Discrepancy').length, tone: 'amber' }, { label: 'Net difference', value: inr(sum(rows.filter((c) => c.actual !== null), (c) => c.actual! - expectedCash(c))) }]} />
      <DataTable rows={rows} tabs={[{ value: 'open', label: 'To close', match: (c) => c.status === 'Open' }, { value: 'done', label: 'Closed', match: (c) => c.status !== 'Open' }]} filters={[{ key: 's', label: 'Status', options: ['Open', 'Closed', 'Discrepancy'], match: (c, v) => c.status === v }]} dateOf={(c) => `${c.date}T12:00:00Z`} exportAs={{ name: 'Daily cash closing', module: 'Billing' }} columns={[{ key: 'l', header: 'Location', cell: (c) => <TwoLine top={place(c.locationId)} bottom={c.date === today ? 'Today' : date(c.date)} />, sort: (c) => place(c.locationId), mobile: 'title' }, { key: 'o', header: 'Opening', align: 'right', cell: (c) => inr(c.opening) }, { key: 'r', header: 'Receipts', align: 'right', cell: (c) => inr(c.receipts) }, { key: 'rc', header: 'Rider cash', align: 'right', cell: (c) => inr(c.riderCash) }, { key: 'x', header: 'Expenses', align: 'right', cell: (c) => inr(c.expenses) }, { key: 't', header: 'Transferred', align: 'right', cell: (c) => inr(c.transfers) }, { key: 'e', header: 'Expected', align: 'right', cell: (c) => inr(expectedCash(c)) }, { key: 'a', header: 'Counted', align: 'right', cell: (c) => (c.actual === null ? '—' : inr(c.actual)) }, { key: 's', header: 'Status', cell: (c) => <StatusBadge status={c.status} tone={c.status === 'Open' ? 'amber' : c.status === 'Closed' ? 'green' : 'red'} />, mobile: 'status' }]} actions={can('Billing', 'create') ? (c) => (c.status === 'Open' ? [{ label: 'Close day', primary: true, onClick: () => setOpen(c) }] : [{ label: 'View', onClick: () => setOpen(c) }]) : undefined} />
      {open && <CloseDialog c={open} onClose={() => setOpen(null)} />}
    </Page>
  )
}
function CloseDialog({ c, onClose }: { c: CashClosing; onClose: () => void }) {
  const place = usePlaceName(), { attempt } = useFeedback(), [actual, setActual] = useState(''), [moved, setMoved] = useState('0'), [note, setNote] = useState(''), editing = c.status === 'Open'
  const expected = expectedCash({ ...c, transfers: editing ? Number(moved) || 0 : c.transfers }), diff = editing ? (actual === '' ? null : Number(actual) - expected) : (c.actual ?? 0) - expected
  return (
    <Modal size="sm" title={`${place(c.locationId)} cash`} subtitle={date(c.date)} onClose={onClose} footer={editing ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={actual === '' || (!!diff && !note.trim())} onClick={() => attempt(() => closeCash(c, Number(actual), Number(moved) || 0, note), 'Cash closed for the day.') && onClose()}>Close day</Button></> : undefined}>
      <DescriptionList items={[['Opening cash', inr(c.opening)], ['Receipts', inr(c.receipts)], ['Rider cash', inr(c.riderCash)], ['Expenses', inr(c.expenses)], ['Expected in drawer', inr(expected)], ...(!editing ? [['Counted', inr(c.actual ?? 0)], ['Closed by', c.closedBy], ['Note', c.note]] as [string, string][] : [])]} />
      {editing && <div className="mt-5 space-y-4"><Field label="Moved to bank or Hub (₹)" htmlFor="cc-m"><Input id="cc-m" type="number" min={0} value={moved} onChange={(e) => setMoved(e.target.value)} /></Field><Field label="Cash counted (₹)" required htmlFor="cc-a"><Input id="cc-a" type="number" min={0} value={actual} onChange={(e) => setActual(e.target.value)} /></Field></div>}
      {diff !== null && <Notice className="mt-4" tone={diff === 0 ? 'success' : 'danger'}>{diff === 0 ? 'Counted cash matches.' : `${inr(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than expected.`}</Notice>}
      {editing && !!diff && <Field className="mt-4" label="Explain the difference" required htmlFor="cc-n"><Input id="cc-n" value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
      {!editing && <p className="mt-4 text-[13px] text-ink-mute">Closed records cannot be edited.</p>}
    </Modal>
  )
}
