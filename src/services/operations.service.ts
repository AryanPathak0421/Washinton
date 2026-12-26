import type { CashClosing, CreditNote, Delivery, Expense, Invoice, Item, Order, Payment, PayMethod, PurchaseOrder, Refund, StockBalance, StockTransfer, Supplier } from '@/types'
import { db, rule, save, saveOnce } from './store'

/* ---------- Delivery ---------- */
/** Retail orders must be fully settled before goods leave Washinton. B2B follows credit terms and is never auto-blocked. */
export function releaseCheck(order: Order) {
  const due = Math.max(0, Math.round((order.amount - order.paid) * 100) / 100)
  if (db.get('customers', order.customerId)?.type === 'B2B') return { ok: true, due, message: due ? 'Released on approved B2B credit terms.' : 'Fully paid.' }
  return { ok: due === 0, due, message: due ? 'Retail orders must be fully paid before release.' : 'Fully paid.' }
}
export const scheduleDelivery = (d: Delivery, riderId: string, scheduledAt: string) => save('POST', `/deliveries/${d.id}/schedule`, { riderId, scheduledAt })
export const startDelivery = (d: Delivery) => save('POST', `/deliveries/${d.id}/start`)
/** Sends the OTP to the customer. With `readOut` the staff member sees it, to tell the customer on the phone, and cannot confirm the delivery. */
export const issueOtp = (d: Delivery, readOut: boolean) => save<{ sent: boolean; mobile: string; otp?: string }>('POST', `/deliveries/${d.id}/otp`, { readOut })
export const confirmDelivery = (d: Delivery, otp: string, receivedBy: string) => save('POST', `/deliveries/${d.id}/confirm`, { otp, receivedBy })
/** The order stays undelivered. Customer Care reschedules. */
export const failDelivery = (d: Delivery, reason: string) => save('POST', `/deliveries/${d.id}/fail`, { reason })
/** Hub/Spoke collection: OTP is not mandatory, but identity and count are recorded. */
export async function confirmCollection(order: Order, input: { mobileVerified: boolean; collector: string; count: number }) {
  rule(input.mobileVerified, 'Verify the registered mobile and order details first.')
  await save('POST', `/orders/${order.id}/collect`, input)
}
export const setDuty = (riderId: string, onDuty: boolean) => save('POST', `/riders/${riderId}/duty`, { onDuty })
export const receiveRiderCash = (riderId: string, amount: number, locationId: string | null) => save('POST', `/riders/${riderId}/cash`, { amount, locationId })

/* ---------- Billing ---------- */
export const invoiceTotal = (v: Invoice) => v.total
export const invoiceDue = (v: Invoice) => v.due
export const issueInvoice = (v: Invoice) => save('POST', `/invoices/${v.id}/issue`)
export const cancelInvoice = (v: Invoice) => save('POST', `/invoices/${v.id}/cancel`)
export const remindInvoice = (v: Invoice) => save('POST', `/invoices/${v.id}/remind`)
/** One invoice for every unbilled B2B order of a customer in a city. */
export const createPeriodicInvoice = (customerId: string, cityId: string) => save('POST', '/invoices/periodic', { customerId, cityId })
export const recordPayment = (v: Invoice, splits: Payment['splits'], locationId: string | null) => saveOnce(`/invoices/${v.id}/payments`, { splits, locationId, riderId: null })
export const topUp = (customerId: string, input: { amount: number; method: PayMethod; ref: string; locationId: string | null }) => saveOnce(`/customers/${customerId}/top-ups`, input)

/* ---------- Expenses, refunds, credit notes ---------- */
export type ExpenseInput = Pick<Expense, 'locationId' | 'category' | 'description' | 'amount' | 'billAttached' | 'paidFrom'>
export const raiseExpense = (input: ExpenseInput) => saveOnce('/expenses', input)
/** City Managers decide within the limit set by the Owner. Above it, or until a limit exists, the expense goes to the Owner. */
export async function decideExpense(e: Expense, approved: boolean, note: string) {
  const { status } = await save<{ status: Expense['status'] }>('POST', `/expenses/${e.id}/decide`, { approved, note })
  return status === 'Awaiting Owner' ? ('escalated' as const) : approved ? ('approved' as const) : ('rejected' as const)
}
export type RefundInput = Pick<Refund, 'orderId' | 'kind' | 'amount' | 'reason'>
export const raiseRefund = (input: RefundInput) => saveOnce('/refunds', input)
export const decideRefund = (r: Refund, approved: boolean, note: string) => save('POST', `/refunds/${r.id}/decide`, { approved, note })
/** Records how an approved refund was paid out. Only a prepaid refund changes a balance by itself. */
export const payRefund = (r: Refund, input: { method: PayMethod; ref: string; locationId: string | null }) => save('POST', `/refunds/${r.id}/pay`, input)
export const createCreditNote = (input: Pick<CreditNote, 'invoiceId' | 'amount' | 'reason'>) => save('POST', '/credit-notes', input)
export const issueCreditNote = (c: CreditNote) => save('POST', `/credit-notes/${c.id}/issue`)
export const cancelCreditNote = (c: CreditNote) => save('POST', `/credit-notes/${c.id}/cancel`)

/* ---------- Cash ---------- */
export const expectedCash = (c: CashClosing) => Math.round((c.opening + c.receipts + c.riderCash - c.expenses - c.refunds - c.transfers) * 100) / 100
export const closeCash = (c: CashClosing, actual: number, transfers: number, note: string) => save('POST', '/cash-closings', { locationId: c.locationId, actual, transfers, note })

/* ---------- Inventory ---------- */
export type ItemInput = Omit<Item, 'id' | 'code'>
export const saveItem = (input: ItemInput, id?: string) => (id ? save('PUT', `/items/${id}`, input) : save('POST', '/items', input))
export const setMinimum = (s: StockBalance, minQty: number) => save('PUT', '/stock/minimum', { itemId: s.itemId, placeId: s.locationId, minQty })
export const adjustStock = ({ locationId, ...input }: { itemId: string; locationId: string; type: 'Consumption' | 'Count correction' | 'Damaged' | 'Expired' | 'Missing'; qty: number; reason: string }) => saveOnce('/stock/adjustments', { ...input, placeId: locationId, qty: input.type === 'Count correction' ? input.qty : Math.abs(input.qty) })
/** Central Stores supplies Hubs; a Hub supplies only its own Spokes. */
export const requestStock = (input: { itemId: string; qty: number; toId: string; note: string }) => saveOnce('/stock/requests', input)
export const decideStockRequest = (t: StockTransfer, approved: boolean, note = '') => save('POST', `/stock/requests/${t.id}/decide`, { approved, note })
export const dispatchStock = (t: StockTransfer) => save('POST', `/stock/requests/${t.id}/dispatch`)
export const receiveStock = (t: StockTransfer) => save('POST', `/stock/requests/${t.id}/receive`)

/* ---------- Procurement ---------- */
export type SupplierInput = Omit<Supplier, 'id' | 'code' | 'payable'>
export const saveSupplier = (input: SupplierInput, id?: string) => (id ? save('PUT', `/suppliers/${id}`, input) : save('POST', '/suppliers', input))
/** Records a payment already made to a supplier. No money is moved from here. */
export const paySupplier = (id: string, amount: number, ref: string) => saveOnce(`/suppliers/${id}/payments`, { amount, ref })
export const savePurchaseOrder = ({ deliverTo, expectedAt, ...input }: Pick<PurchaseOrder, 'supplierId' | 'deliverTo' | 'expectedAt' | 'emergency' | 'reason'> & { lines: { itemId: string; qty: number; unitCost: number }[] }, place: boolean) => saveOnce('/purchase-orders', { ...input, placeId: deliverTo, expectedOn: expectedAt, place })
export const placeOrder = (po: PurchaseOrder) => save('POST', `/purchase-orders/${po.id}/place`)
export const cancelPurchase = (po: PurchaseOrder, reason: string) => save('POST', `/purchase-orders/${po.id}/cancel`, { reason })
export function receiveGoods(po: PurchaseOrder, quantities: number[], supplierInvoice: string, note: string) {
  const lines = po.lines.map((l, i) => ({ itemId: l.itemId, qty: quantities[i] })).filter((l) => l.qty > 0)
  rule(lines.length, 'Enter the quantity received.')
  return saveOnce(`/purchase-orders/${po.id}/receive`, { lines, supplierInvoice, note })
}
