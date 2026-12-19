import type { CashClosing, CreditNote, Delivery, Expense, Invoice, Item, Order, Payment, PurchaseOrder, Refund, StockMovement, StockTransfer, Supplier } from '@/types'
import { addOrderEvent } from './customers.service'
import { audit, currentEmployee, isOwner } from './session'
import { db, newId, nextCode, nowIso, rule } from './store'

/* ---------- Delivery ---------- */
/** Retail orders must be fully settled before goods leave Washinton. B2B follows credit terms and is never auto-blocked. */
export function releaseCheck(order: Order) {
  const customer = db.get('customers', order.customerId)!
  const due = Math.max(0, order.amount - order.paid)
  if (customer.type === 'B2B') return { ok: true, due, message: due ? 'Released on approved B2B credit terms.' : 'Fully paid.' }
  return { ok: due === 0, due, message: due ? 'Retail orders must be fully paid before release.' : 'Fully paid.' }
}
export function scheduleDelivery(d: Delivery, riderId: string, scheduledAt: string) {
  rule(['To schedule', 'Scheduled', 'Failed attempt'].includes(d.status), 'This delivery is already on the road.')
  const rider = db.get('employees', riderId)
  rule(rider?.status === 'Active' && rider.cityId === d.cityId, 'Choose an active rider from this city.')
  db.update('deliveries', d.id, { riderId, scheduledAt, status: 'Scheduled' })
}
export function startDelivery(d: Delivery) {
  rule(d.status === 'Scheduled' && d.riderId, 'Schedule the delivery and assign a rider first.')
  const order = db.get('orders', d.orderId)!
  db.update('deliveries', d.id, { status: 'Out for delivery' })
  db.update('orders', order.id, { stage: 'Out for Delivery', timeline: addOrderEvent(order, 'Picked up for delivery') })
}
/** Stand-in for the server check so the OTP screen can be demonstrated. */
export const DEMO_OTP = '482913'
export function confirmDelivery(d: Delivery, otp: string, receivedBy: string) {
  rule(d.status === 'Out for delivery', 'Start the delivery first.')
  const order = db.get('orders', d.orderId)!
  const release = releaseCheck(order)
  rule(release.ok, release.message)
  rule(otp === DEMO_OTP, 'That OTP does not match. Ask the customer to read it again.')
  rule(receivedBy.trim(), 'Enter who received the garments.')
  db.update('deliveries', d.id, { status: 'Delivered', otpVerified: true, receivedBy, deliveredAt: nowIso() })
  db.update('orders', order.id, { stage: 'Delivered', closedAt: nowIso(), timeline: addOrderEvent(order, 'Delivered, OTP verified', `Received by ${receivedBy}`) })
}
/** The order stays undelivered. Customer Care reschedules. */
export function failDelivery(d: Delivery, reason: string) {
  rule(reason, 'Choose a reason.')
  const order = db.get('orders', d.orderId)!
  db.update('deliveries', d.id, { status: 'Failed attempt', attempts: [...d.attempts, { at: nowIso(), reason, by: db.get('employees', d.riderId)?.name ?? 'Rider' }] })
  db.update('orders', order.id, { stage: 'Ready', timeline: addOrderEvent(order, 'Delivery attempt failed', reason) })
}
/** Hub/Spoke collection: OTP is not mandatory, but identity and count are recorded. */
export function confirmCollection(order: Order, input: { mobileVerified: boolean; collector: string; count: number }) {
  const release = releaseCheck(order)
  rule(release.ok, release.message)
  rule(input.mobileVerified, 'Verify the registered mobile and order details first.')
  rule(input.collector.trim(), 'Enter the collector’s name.')
  const held = db.all('garments').filter((g) => g.orderId === order.id && g.stage === 'Held').length
  rule(input.count === order.garmentCount - held, `This order has ${order.garmentCount - held} garments to hand over.`)
  db.update('orders', order.id, { stage: 'Delivered', closedAt: nowIso(), timeline: addOrderEvent(order, 'Collected by customer', `Collector: ${input.collector}. ${input.count} garments.`) })
}
export function toggleDuty(riderId: string) {
  const e = db.get('employees', riderId)!
  const onDuty = !e.rider!.onDuty
  db.update('employees', e.id, { rider: { ...e.rider!, onDuty, workStartedAt: onDuty ? nowIso() : null } })
}
export function receiveRiderCash(riderId: string, amount: number) {
  const e = db.get('employees', riderId)!
  rule(amount === e.rider!.cashInHand, `Expected ₹${e.rider!.cashInHand}. Record the full amount or resolve the difference first.`)
  db.update('employees', e.id, { rider: { ...e.rider!, cashInHand: 0 } })
  const today = db.all('cashClosings').find((c) => c.locationId === e.locationId && c.status === 'Open')
  if (today) db.update('cashClosings', today.id, { riderCash: today.riderCash + amount })
  audit('Financial', 'Rider cash received', e.code, { before: `₹${amount}`, after: '₹0', cityId: e.cityId })
}

/* ---------- Billing ---------- */
export const invoiceTotal = (v: Invoice) => v.taxable + (v.tax ? v.tax.cgst + v.tax.sgst : 0)
export const invoiceDue = (v: Invoice) => (v.status === 'Cancelled' ? 0 : Math.max(0, invoiceTotal(v) - v.paid))
/** Takes the tax snapshot. With no approved rate configured the invoice is issued without a GST split. */
export function issueInvoice(v: Invoice) {
  rule(v.status === 'Draft', 'Issued invoices are never rewritten. Use a credit note.')
  const { cgstRate, sgstRate } = db.all('company')[0]
  const tax = cgstRate !== null && sgstRate !== null ? { cgstRate, sgstRate, cgst: Math.round(v.taxable * cgstRate) / 100, sgst: Math.round(v.taxable * sgstRate) / 100 } : null
  const total = v.taxable + (tax ? tax.cgst + tax.sgst : 0)
  const terms = db.get('customers', v.customerId)?.b2b?.paymentTermsDays ?? 0
  db.update('invoices', v.id, { tax, status: v.paid >= total ? 'Paid' : v.paid > 0 ? 'Part paid' : 'Issued', issuedAt: nowIso(), dueAt: new Date(Date.now() + terms * 86_400_000).toISOString() })
  if (v.orderId) db.update('orders', v.orderId, { amount: total })
  audit('Financial', 'Invoice issued', v.code, { cityId: v.cityId, after: `₹${total}` })
}
export function recordPayment(v: Invoice, splits: Payment['splits']) {
  rule(v.status !== 'Draft', 'Issue the invoice before taking payment.')
  const amount = splits.reduce((s, x) => s + x.amount, 0)
  const due = invoiceDue(v)
  rule(amount > 0, 'Enter an amount.')
  rule(amount <= due, `Only ₹${due} is outstanding on this invoice.`)
  const prepaid = splits.filter((x) => x.method === 'Prepaid').reduce((s, x) => s + x.amount, 0)
  const customer = db.get('customers', v.customerId)!
  rule(prepaid <= customer.prepaidBalance, `Prepaid balance is ₹${customer.prepaidBalance}.`)
  rule(splits.every((x) => x.method === 'Cash' || x.method === 'Prepaid' || x.ref.trim()), 'Enter the reference for each UPI, card or online payment.')
  const paid = v.paid + amount
  db.insert('payments', { id: newId(), code: nextCode('payments', 'RCT'), invoiceId: v.id, customerId: v.customerId, cityId: v.cityId, locationId: v.locationId, amount, splits, receivedAt: nowIso(), receivedBy: currentEmployee().name })
  db.update('invoices', v.id, { paid, status: paid >= invoiceTotal(v) ? 'Paid' : 'Part paid' })
  if (v.orderId) db.update('orders', v.orderId, { paid })
  if (prepaid) prepaidTxn(v.customerId, 'Redeemed', -prepaid, v.code)
}
export function prepaidTxn(customerId: string, type: 'Top-up' | 'Redeemed' | 'Adjustment', amount: number, ref: string) {
  const c = db.get('customers', customerId)!
  rule(c.type === 'Retail', 'Prepaid balances are for retail customers.')
  const balanceAfter = c.prepaidBalance + amount
  rule(balanceAfter >= 0, 'The balance cannot go below zero.')
  db.update('customers', c.id, { prepaidBalance: balanceAfter })
  db.insert('prepaidTxns', { id: newId(), customerId, type, amount, balanceAfter, at: nowIso(), ref })
}
export function saveCreditTerms(customerId: string, terms: { creditLimit: number; paymentTermsDays: number; billingCycle: string }) {
  const c = db.get('customers', customerId)!
  db.update('customers', c.id, { b2b: { ...c.b2b!, ...terms } })
  audit('Financial', 'B2B credit terms changed', c.code, { before: `₹${c.b2b!.creditLimit}, ${c.b2b!.paymentTermsDays} days`, after: `₹${terms.creditLimit}, ${terms.paymentTermsDays} days` })
}

/* ---------- Expenses, refunds, credit notes ---------- */
export type ExpenseInput = Pick<Expense, 'locationId' | 'category' | 'description' | 'amount' | 'billAttached'>
export function raiseExpense(input: ExpenseInput) {
  const location = db.get('locations', input.locationId)!
  rule(input.category !== 'Local purchase' || input.billAttached, 'An emergency local purchase needs the supporting bill.')
  db.insert('expenses', { id: newId(), code: nextCode('expenses', 'EXP'), cityId: location.cityId, raisedBy: currentEmployee().name, raisedAt: nowIso(), status: 'Pending', decidedBy: '', decisionNote: '', ...input })
}
/** City Managers decide within the limit set by the Owner. Until a limit exists, everything goes to the Owner. */
export function decideExpense(e: Expense, approve: boolean, note: string) {
  const limit = db.all('company')[0].expenseApprovalLimit
  rule(approve || note.trim(), 'Enter a reason for rejecting.')
  if (!isOwner() && (limit === null || e.amount > limit)) {
    db.update('expenses', e.id, { status: 'Awaiting Owner', decisionNote: note })
    return 'escalated' as const
  }
  db.update('expenses', e.id, { status: approve ? 'Approved' : 'Rejected', decidedBy: currentEmployee().name, decisionNote: note })
  audit('Financial', `Expense ${approve ? 'approved' : 'rejected'}`, e.code, { before: e.status, after: approve ? 'Approved' : 'Rejected', reason: note, cityId: e.cityId })
  return approve ? ('approved' as const) : ('rejected' as const)
}
export type RefundInput = Pick<Refund, 'orderId' | 'kind' | 'amount' | 'reason'>
export function raiseRefund(input: RefundInput) {
  const order = db.get('orders', input.orderId)!
  rule(input.kind !== 'Refund' || input.amount <= order.paid, `Only ₹${order.paid} was paid on this order.`)
  db.insert('refunds', { id: newId(), code: nextCode('refunds', 'RF'), customerId: order.customerId, cityId: order.cityId, raisedBy: currentEmployee().name, raisedAt: nowIso(), status: 'Awaiting Owner', decisionNote: '', ...input })
}
export function decideRefund(r: Refund, approve: boolean, note: string) {
  rule(isOwner(), 'Refunds and compensation need Owner approval.')
  rule(approve || note.trim(), 'Enter a reason for rejecting.')
  db.update('refunds', r.id, { status: approve ? 'Approved' : 'Rejected', decisionNote: note })
  const invoice = db.all('invoices').find((v) => v.orderId === r.orderId)
  if (approve && invoice && r.kind === 'Refund') createCreditNote({ invoiceId: invoice.id, amount: r.amount, reason: r.reason })
  audit('Financial', `${r.kind} ${approve ? 'approved' : 'rejected'}`, r.code, { before: r.status, after: approve ? 'Approved' : 'Rejected', reason: note, cityId: r.cityId })
}
export function createCreditNote(input: Pick<CreditNote, 'invoiceId' | 'amount' | 'reason'>) {
  const v = db.get('invoices', input.invoiceId)!
  rule(v.status !== 'Draft', 'Credit notes apply to issued invoices only.')
  const credited = db.all('creditNotes').filter((c) => c.invoiceId === v.id).reduce((s, c) => s + c.amount, 0)
  rule(input.amount + credited <= invoiceTotal(v), 'Credit notes cannot exceed the invoice total.')
  db.insert('creditNotes', { id: newId(), code: nextCode('creditNotes', 'CN'), customerId: v.customerId, cityId: v.cityId, issuedAt: nowIso(), status: 'Draft', ...input })
}
export function issueCreditNote(c: CreditNote) {
  db.update('creditNotes', c.id, { status: 'Issued', issuedAt: nowIso() })
  audit('Financial', 'Credit note issued', c.code, { after: `₹${c.amount}`, cityId: c.cityId })
}

/* ---------- Cash ---------- */
export const expectedCash = (c: CashClosing) => c.opening + c.receipts + c.riderCash - c.expenses - c.transfers
export function closeCash(c: CashClosing, actual: number, transfers: number, note: string) {
  const expected = expectedCash({ ...c, transfers })
  rule(actual === expected || note.trim(), 'Explain the discrepancy before closing.')
  db.update('cashClosings', c.id, { actual, transfers, note, status: actual === expected ? 'Closed' : 'Discrepancy', closedBy: currentEmployee().name })
  audit('Financial', 'Daily cash closed', `${db.get('locations', c.locationId)!.name} ${c.date}`, { before: `₹${expected} expected`, after: `₹${actual} counted`, reason: note, cityId: c.cityId })
}

/* ---------- Inventory ---------- */
export type ItemInput = Omit<Item, 'id' | 'code'>
export function saveItem(input: ItemInput, id?: string) {
  if (id) db.update('items', id, input)
  else db.insert('items', { id: newId(), code: nextCode('items', 'ITM', 3), ...input })
}
export type SupplierInput = Omit<Supplier, 'id' | 'code' | 'payable'>
export function saveSupplier(input: SupplierInput, id?: string) {
  if (id) db.update('suppliers', id, input)
  else db.insert('suppliers', { id: newId(), code: nextCode('suppliers', 'SUP', 3), payable: 0, ...input })
}
const balance = (itemId: string, locationId: string) => db.all('stock').find((s) => s.itemId === itemId && s.locationId === locationId)
function moveStock(itemId: string, locationId: string, qty: number, type: StockMovement['type'], reason: string) {
  const row = balance(itemId, locationId)
  const next = (row?.qty ?? 0) + qty
  rule(next >= 0, `Only ${row?.qty ?? 0} in stock. Stock cannot go below zero.`)
  const cityId = db.get('locations', locationId)?.cityId ?? ''
  if (row) db.update('stock', row.id, { qty: next })
  else db.insert('stock', { id: newId(), itemId, locationId, cityId, qty: next, minQty: 0, unitCost: db.all('stock').find((s) => s.itemId === itemId)?.unitCost ?? 0 })
  db.insert('stockMovements', { id: newId(), code: nextCode('stockMovements', 'MV'), itemId, locationId, cityId, type, qty, at: nowIso(), by: currentEmployee().name, reason })
}
export function setMinimum(stockId: string, minQty: number) {
  db.update('stock', stockId, { minQty })
}
export function adjustStock(input: { itemId: string; locationId: string; type: 'Consumption' | 'Count correction' | 'Damaged' | 'Expired' | 'Missing'; qty: number; reason: string }) {
  rule(input.reason.trim(), 'Enter a reason.')
  rule(input.qty !== 0, 'Enter a quantity.')
  const signed = input.type === 'Count correction' ? input.qty : -Math.abs(input.qty)
  const before = balance(input.itemId, input.locationId)?.qty ?? 0
  moveStock(input.itemId, input.locationId, signed, input.type, input.reason)
  audit('Stock', input.type === 'Consumption' ? 'Consumption recorded' : 'Stock adjusted', db.get('items', input.itemId)!.code, { before: String(before), after: String(before + signed), reason: input.reason, cityId: db.get('locations', input.locationId)?.cityId ?? null })
}
export function savePurchaseOrder(input: Pick<PurchaseOrder, 'supplierId' | 'deliverTo' | 'expectedAt' | 'emergency' | 'reason'> & { lines: { itemId: string; qty: number; unitCost: number }[] }, place: boolean) {
  const location = db.get('locations', input.deliverTo)
  rule(location?.type !== 'Spoke', 'Spokes request stock from their Hub. They do not purchase from suppliers.')
  rule(!input.emergency || (location && input.reason.trim()), 'An emergency purchase is local: choose a Hub and enter the reason.')
  rule(input.lines.length, 'Add at least one item.')
  db.insert('purchaseOrders', { id: newId(), code: nextCode('purchaseOrders', 'PO'), cityId: location?.cityId ?? '', status: place ? 'Ordered' : 'Draft', orderedAt: nowIso(), ...input, lines: input.lines.map((l) => ({ ...l, received: 0 })) })
}
export const placeOrder = (po: PurchaseOrder) => db.update('purchaseOrders', po.id, { status: 'Ordered', orderedAt: nowIso() })
export function receiveGoods(po: PurchaseOrder, quantities: number[], supplierInvoice: string, note: string) {
  const units = quantities.reduce((a, b) => a + b, 0)
  rule(units > 0, 'Enter the quantity received.')
  rule(supplierInvoice.trim(), 'Enter the supplier invoice number.')
  rule(po.lines.every((l, i) => l.received + quantities[i] <= l.qty), 'Received quantity is above the ordered quantity.')
  const lines = po.lines.map((l, i) => ({ ...l, received: l.received + quantities[i] }))
  po.lines.forEach((l, i) => quantities[i] && moveStock(l.itemId, po.deliverTo, quantities[i], 'Goods receipt', po.code))
  db.update('purchaseOrders', po.id, { lines, status: lines.every((l) => l.received === l.qty) ? 'Received' : 'Part received' })
  db.insert('goodsReceipts', { id: newId(), code: nextCode('goodsReceipts', 'GRN'), poId: po.id, supplierId: po.supplierId, locationId: po.deliverTo, cityId: po.cityId, receivedAt: nowIso(), receivedBy: currentEmployee().name, units, supplierInvoice, note })
  const supplier = db.get('suppliers', po.supplierId)!
  db.update('suppliers', supplier.id, { payable: supplier.payable + po.lines.reduce((s, l, i) => s + l.unitCost * quantities[i], 0) })
}
/** Central Stores supplies Hubs; a Hub supplies only its own Spokes. */
export function requestStock(input: { itemId: string; qty: number; toId: string; note: string }) {
  const to = db.get('locations', input.toId)
  rule(to, 'Choose who needs the stock.')
  const fromId = to.type === 'Spoke' ? db.all('locations').find((l) => l.cityId === to.cityId && l.type === 'Hub')!.id : 'central'
  db.insert('stockTransfers', { id: newId(), code: nextCode('stockTransfers', to.type === 'Spoke' ? 'SR' : 'ST'), itemId: input.itemId, qty: input.qty, fromId, toId: to.id, cityId: to.cityId, status: 'Requested', requestedBy: currentEmployee().name, requestedAt: nowIso(), dispatchedAt: null, receivedAt: null, note: input.note })
}
export function advanceStockTransfer(t: StockTransfer, status: StockTransfer['status']) {
  if (status === 'Dispatched') moveStock(t.itemId, t.fromId, -t.qty, 'Transfer out', t.code)
  if (status === 'Received') moveStock(t.itemId, t.toId, t.qty, 'Transfer in', t.code)
  db.update('stockTransfers', t.id, { status, ...(status === 'Dispatched' ? { dispatchedAt: nowIso() } : status === 'Received' ? { receivedAt: nowIso() } : {}) })
}
