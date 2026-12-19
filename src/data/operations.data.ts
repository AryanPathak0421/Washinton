import type { CashClosing, CreditNote, Delivery, Expense, GoodsReceipt, Invoice, Item, Payment, PayMethod, PrepaidTxn, PurchaseOrder, Refund, StockBalance, StockMovement, StockTransfer, Supplier } from '@/types'
import { customers, orders } from './customers.data'
import { createRandom, dateOnly, daysAgo, demoMobile, hoursAgo, hoursAhead, pad, shift } from './seed-utils'

const r = createRandom(909)
const RIDERS: Record<string, string[]> = { koc: ['e11', 'e12'], tvm: ['e13'], koz: ['e14'] }
const DISPATCH_STAGES = ['Ready', 'Out for Delivery', 'Delivered']

/* ---------- Delivery ---------- */
export const deliveries: Delivery[] = orders.filter((o) => o.fulfilment === 'Home Delivery' && DISPATCH_STAGES.includes(o.stage)).slice(0, 46).map((o, i) => {
  const status: Delivery['status'] = o.stage === 'Out for Delivery' ? 'Out for delivery' : o.stage === 'Delivered' ? 'Delivered' : (['To schedule', 'Scheduled', 'Failed attempt', 'Scheduled'] as const)[i % 4]
  return {
    id: `d-${o.id}`, code: `DL-${o.id.slice(1)}`, orderId: o.id, customerId: o.customerId, cityId: o.cityId, hubId: o.hubId, riderId: status === 'To schedule' ? null : r.pick(RIDERS[o.cityId]),
    scheduledAt: o.closedAt ?? (status === 'Failed attempt' ? hoursAgo(3) : hoursAhead(i * 1.6 - 1)), status,
    attempts: status === 'Failed attempt' ? [{ at: hoursAgo(3), reason: 'Customer not available', by: 'Rider' }] : status === 'Delivered' && i % 11 === 7 ? [{ at: shift(o.closedAt!, -20), reason: 'Phone not answered', by: 'Rider' }] : [],
    otpVerified: status === 'Delivered', receivedBy: status === 'Delivered' ? 'Customer' : '', deliveredAt: o.closedAt,
  }
})

/* ---------- Finance ---------- */
export const invoices: Invoice[] = orders.filter((o) => DISPATCH_STAGES.includes(o.stage)).map((o, i): Invoice => {
  const customer = customers.find((c) => c.id === o.customerId)!
  const issuedAt = shift(o.createdAt, 43)
  return {
    id: `i-${o.id}`, code: `INV-${o.id.slice(1)}`, orderId: o.id, customerId: o.customerId, cityId: o.cityId, locationId: o.hubId, kind: 'Retail',
    status: o.paid >= o.amount ? 'Paid' : o.paid > 0 ? 'Part paid' : i < 4 ? 'Draft' : 'Issued', issuedAt, dueAt: shift(issuedAt, (customer.b2b?.paymentTermsDays ?? 0) * 24), taxable: o.amount, tax: null, paid: o.paid,
  }
})

export const payments: Payment[] = invoices.filter((v) => v.paid > 0).map((v, i) => {
  const order = orders.find((o) => o.id === v.orderId)!
  const method = r.pick<PayMethod>(['UPI', 'UPI', 'Cash', 'Card', 'Online'])
  const ref = `DEMO-${pad(5000 + i)}`
  const half = Math.round(v.paid / 20) * 10
  return {
    id: `pay-${v.id}`, code: `RCT-${v.id.slice(3)}`, invoiceId: v.id, customerId: v.customerId, cityId: v.cityId, locationId: order.fulfilment === 'Spoke Collection' ? order.destinationId : v.locationId, amount: v.paid,
    splits: i % 9 === 3 && half > 100 ? [{ method: 'Cash', amount: half, ref: '' }, { method: 'UPI', amount: v.paid - half, ref }] : [{ method, amount: v.paid, ref: method === 'Cash' ? '' : ref }],
    receivedAt: order.closedAt ?? hoursAgo(2 + i), receivedBy: 'Store desk',
  }
})

export const prepaidTxns: PrepaidTxn[] = customers.filter((c) => c.prepaidBalance > 0).flatMap((c, i): PrepaidTxn[] => {
  const used = 200 + i * 50
  return [
    { id: `pp-${c.id}-2`, customerId: c.id, type: 'Redeemed', amount: -used, balanceAfter: c.prepaidBalance, at: daysAgo(3 + i), ref: 'Order settlement' },
    { id: `pp-${c.id}-1`, customerId: c.id, type: 'Top-up', amount: c.prepaidBalance + used, balanceAfter: c.prepaidBalance + used, at: daysAgo(24 + i * 2), ref: `DEMO-TOP-${pad(i + 1)}` },
  ]
})

const EXPENSE_KINDS: [string, string][] = [['Utilities', 'Water tanker supply'], ['Fuel', 'Rider fuel reimbursement'], ['Maintenance', 'Washer belt replacement'], ['Local purchase', 'Emergency detergent, central delivery delayed'], ['Packaging', 'Garment covers'], ['Return cost', 'Unprocessed garments returned after quotation rejection'], ['Utilities', 'Electricity bill']]
const EXPENSE_SITES: [string, string][] = [['koc', 'koc-hub'], ['koc', 'koc-s1'], ['tvm', 'tvm-hub'], ['koz', 'koz-hub'], ['koc', 'koc-s2'], ['tvm', 'tvm-s1']]
export const expenses: Expense[] = Array.from({ length: 44 }, (_, i) => {
  const [category, description] = EXPENSE_KINDS[i % EXPENSE_KINDS.length]
  const [cityId, locationId] = EXPENSE_SITES[i % EXPENSE_SITES.length]
  const status = i < 4 ? 'Pending' : i < 7 ? 'Awaiting Owner' : i === 9 ? 'Rejected' : 'Approved'
  return {
    id: `x${i + 1}`, code: `EXP-${pad(480 - i)}`, cityId, locationId, category, description, amount: r.int(3, 48) * 50, billAttached: i % 5 !== 2, raisedBy: r.pick(['Nikhil Thomas', 'Lekha Pillai', 'Reshma Babu', 'Anjali Menon']), raisedAt: hoursAgo(4 + i * 46), status,
    decidedBy: status === 'Approved' || status === 'Rejected' ? 'Rohan Washinton' : '', decisionNote: status === 'Rejected' ? 'Bill missing. Resubmit with the bill.' : '',
  }
})

export const refunds: Refund[] = orders.filter((o) => o.stage === 'Delivered' && o.paid >= 400).slice(0, 6).map((o, i) => ({
  id: `rf${i + 1}`, code: `RF-${pad(60 - i)}`, orderId: o.id, customerId: o.customerId, cityId: o.cityId, kind: i % 3 === 1 ? 'Compensation' : 'Refund', amount: 100 + i * 60, reason: ['Button lost during finishing', 'Colour bleed on one garment', 'Charged twice for one service'][i % 3],
  raisedBy: r.pick(['Divya Krishnan', 'Anjali Menon']), raisedAt: hoursAgo(7 + i * 30), status: i < 3 ? 'Awaiting Owner' : i === 4 ? 'Rejected' : 'Approved', decisionNote: i === 4 ? 'No fault found after investigation.' : '',
}))
export const creditNotes: CreditNote[] = refunds.filter((x) => x.status === 'Approved').map((x, i) => ({ id: `cn${i + 1}`, code: `CN-${pad(30 - i)}`, invoiceId: `i-${x.orderId}`, customerId: x.customerId, cityId: x.cityId, amount: x.amount, reason: x.reason, issuedAt: shift(x.raisedAt, 5), status: i ? 'Issued' : 'Draft' }))

const CASH_SITES: [string, string][] = [['koc-hub', 'koc'], ['koc-s1', 'koc'], ['koc-s2', 'koc'], ['tvm-hub', 'tvm'], ['tvm-s1', 'tvm'], ['koz-hub', 'koz']]
export const cashClosings: CashClosing[] = [0, 1, 2, 3, 4].flatMap((d) => CASH_SITES.map(([locationId, cityId], k): CashClosing => {
  const receipts = r.int(8, 60) * 50
  const riderCash = locationId.endsWith('hub') ? r.int(4, 30) * 50 : 0
  const spent = r.int(0, 8) * 50
  const moved = d === 0 ? 0 : 1500
  const short = d === 1 && k === 2 ? 150 : 0
  return {
    id: `cc-${d}-${locationId}`, locationId, cityId, date: dateOnly(daysAgo(d)), opening: 2000, receipts, riderCash, expenses: spent, transfers: moved, actual: d === 0 ? null : 2000 + receipts + riderCash - spent - moved - short,
    status: d === 0 ? 'Open' : short ? 'Discrepancy' : 'Closed', note: short ? 'Short by one receipt. Under review.' : '', closedBy: d === 0 ? '' : 'Store desk',
  }
}))

/* ---------- Inventory ---------- */
/** Central stores is a stock location, not an operating location. */
export const CENTRAL_STORES = { id: 'central', name: 'Central Stores' }

const ITEM_SEEDS: [string, Item['category'], string, number, number][] = [
  ['Liquid detergent', 'Detergent', 'L', 180, 20], ['Powder detergent', 'Detergent', 'kg', 110, 20], ['Fabric softener', 'Chemical', 'L', 140, 20], ['Stain remover', 'Chemical', 'L', 260, 8], ['Dry-clean solvent', 'Chemical', 'L', 420, 12], ['Garment cover', 'Packaging', 'pcs', 4, 200],
  ['Packing label roll', 'Packaging', 'roll', 320, 8], ['QR tag roll', 'Consumable', 'roll', 450, 8], ['Hanger', 'Packaging', 'pcs', 6, 200], ['Collection bag', 'Packaging', 'pcs', 35, 60], ['Dryer filter', 'Spare', 'pcs', 900, 2], ['Iron sole plate', 'Spare', 'pcs', 1600, 2],
]
export const items: Item[] = ITEM_SEEDS.map(([name, category, unit], i) => ({ id: `it${i + 1}`, code: `ITM-${pad(i + 1, 3)}`, name, category, unit, status: 'Active' }))

const STOCK_SITES: [string, string][] = [['central', ''], ['koc-hub', 'koc'], ['tvm-hub', 'tvm'], ['koz-hub', 'koz'], ['koc-s1', 'koc'], ['koc-s2', 'koc'], ['tvm-s1', 'tvm']]
const isSpoke = (id: string) => id.includes('-s')
export const stock: StockBalance[] = items.flatMap((item, i) =>
  STOCK_SITES.filter(([l]) => !isSpoke(l) || ['Packaging', 'Consumable'].includes(item.category)).map(([locationId, cityId], k): StockBalance => {
    const [, , , unitCost, base] = ITEM_SEEDS[i]
    const minQty = locationId === 'central' ? base * 2 : isSpoke(locationId) ? Math.max(1, Math.round(base / 4)) : base
    const low = (i * 3 + k * 5) % 11 === 0
    return { id: `st-${item.id}-${locationId}`, itemId: item.id, locationId, cityId, qty: low ? Math.floor(minQty * 0.5) : minQty + r.int(1, 9) * Math.max(1, Math.round(minQty / 5)), minQty, unitCost }
  }))

const SUPPLIER_SEEDS: [string, string, string, number][] = [['Coastal Chemicals', 'Biju Nair', 'Detergent & chemicals', 18400], ['Malabar Packaging', 'Sana Majeed', 'Packaging', 6200], ['Precision Laundry Spares', 'George Kurien', 'Spares', 0], ['LabelWorks', 'Anitha S', 'Labels & tags', 3900]]
export const suppliers: Supplier[] = SUPPLIER_SEEDS.map(([name, contact, category, payable], i) => ({ id: `sup${i + 1}`, code: `SUP-${pad(i + 1, 3)}`, name, contact, category, payable, mobile: demoMobile(1000 + i), email: `sales@${name.toLowerCase().replace(/[^a-z]/g, '')}.example.com`, gstin: `DEMO-GSTIN-S${i + 1}`, status: 'Active' }))

export const purchaseOrders: PurchaseOrder[] = [
  { id: 'po5', code: 'PO-0092', supplierId: 'sup3', deliverTo: 'central', cityId: '', lines: [{ itemId: 'it11', qty: 6, unitCost: 900, received: 0 }], status: 'Draft', orderedAt: hoursAgo(6), expectedAt: daysAgo(-8), emergency: false, reason: '' },
  { id: 'po1', code: 'PO-0091', supplierId: 'sup1', deliverTo: 'central', cityId: '', lines: [{ itemId: 'it1', qty: 80, unitCost: 180, received: 0 }, { itemId: 'it3', qty: 40, unitCost: 140, received: 0 }], status: 'Ordered', orderedAt: daysAgo(2), expectedAt: daysAgo(-3), emergency: false, reason: '' },
  { id: 'po2', code: 'PO-0090', supplierId: 'sup2', deliverTo: 'central', cityId: '', lines: [{ itemId: 'it6', qty: 1000, unitCost: 4, received: 600 }], status: 'Part received', orderedAt: daysAgo(6), expectedAt: daysAgo(1), emergency: false, reason: '' },
  { id: 'po3', code: 'PO-0089', supplierId: 'sup1', deliverTo: 'koc-hub', cityId: 'koc', lines: [{ itemId: 'it2', qty: 10, unitCost: 125, received: 10 }], status: 'Received', orderedAt: daysAgo(9), expectedAt: daysAgo(9), emergency: true, reason: 'Central replenishment delayed. Bill attached.' },
  { id: 'po4', code: 'PO-0088', supplierId: 'sup4', deliverTo: 'central', cityId: '', lines: [{ itemId: 'it7', qty: 20, unitCost: 320, received: 20 }, { itemId: 'it8', qty: 20, unitCost: 450, received: 20 }], status: 'Received', orderedAt: daysAgo(16), expectedAt: daysAgo(11), emergency: false, reason: '' },
]
export const goodsReceipts: GoodsReceipt[] = [
  { id: 'gr1', code: 'GRN-0061', poId: 'po2', supplierId: 'sup2', locationId: 'central', cityId: '', receivedAt: daysAgo(1.2), receivedBy: 'Rohan Washinton', units: 600, supplierInvoice: 'DEMO-SI-311', note: 'Balance promised in the next delivery.' },
  { id: 'gr2', code: 'GRN-0060', poId: 'po3', supplierId: 'sup1', locationId: 'koc-hub', cityId: 'koc', receivedAt: daysAgo(9), receivedBy: 'Anjali Menon', units: 10, supplierInvoice: 'DEMO-SI-298', note: 'Emergency local purchase.' },
  { id: 'gr3', code: 'GRN-0059', poId: 'po4', supplierId: 'sup4', locationId: 'central', cityId: '', receivedAt: daysAgo(11), receivedBy: 'Rohan Washinton', units: 40, supplierInvoice: 'DEMO-SI-287', note: '' },
]

const move = (n: number, itemId: string, qty: number, fromId: string, toId: string, cityId: string, status: StockTransfer['status'], h: number): StockTransfer => ({
  id: `sx${n}`, code: `${isSpoke(toId) ? 'SR' : 'ST'}-${pad(n)}`, itemId, qty, fromId, toId, cityId, status, requestedBy: isSpoke(toId) ? 'Spoke desk' : 'City Manager', requestedAt: hoursAgo(h),
  dispatchedAt: status === 'Dispatched' || status === 'Received' ? hoursAgo(h - 4) : null, receivedAt: status === 'Received' ? hoursAgo(h - 8) : null, note: '',
})
export const stockTransfers: StockTransfer[] = [
  move(48, 'it10', 10, 'koc-hub', 'koc-s1', 'koc', 'Requested', 5), move(47, 'it1', 15, 'central', 'tvm-hub', 'tvm', 'Requested', 9), move(46, 'it6', 60, 'koc-hub', 'koc-s2', 'koc', 'Approved', 20), move(45, 'it3', 15, 'central', 'koz-hub', 'koz', 'Dispatched', 28),
  move(44, 'it9', 50, 'tvm-hub', 'tvm-s1', 'tvm', 'Dispatched', 31), move(43, 'it1', 30, 'central', 'koc-hub', 'koc', 'Received', 80), move(42, 'it8', 4, 'central', 'koc-hub', 'koc', 'Received', 120), move(41, 'it7', 2, 'koc-hub', 'koc-s1', 'koc', 'Received', 160),
]

const MOVE_TYPES: StockMovement['type'][] = ['Consumption', 'Consumption', 'Transfer in', 'Transfer out', 'Consumption', 'Damaged', 'Goods receipt', 'Count correction', 'Expired', 'Consumption', 'Missing']
const MOVE_REASON: Record<StockMovement['type'], string> = { Consumption: 'Actual consumption recorded', Damaged: 'Container leaked in storage', Expired: 'Past use-by date', Missing: 'Not found at physical count', 'Count correction': 'Physical count difference', 'Goods receipt': 'Supplier delivery', 'Transfer in': 'Replenishment received', 'Transfer out': 'Replenishment dispatched' }
export const stockMovements: StockMovement[] = Array.from({ length: 48 }, (_, i): StockMovement => {
  const type = MOVE_TYPES[i % MOVE_TYPES.length]
  const locationId = type === 'Goods receipt' || type === 'Transfer out' ? 'central' : ['koc-hub', 'tvm-hub', 'koz-hub'][i % 3]
  const item = items[(i * 5) % items.length]
  const qty = item.category === 'Spare' ? 1 : r.int(1, 8)
  return { id: `mv${i + 1}`, code: `MV-${pad(900 - i)}`, itemId: item.id, locationId, cityId: locationId === 'central' ? '' : locationId.slice(0, 3), type, qty: type === 'Goods receipt' || type === 'Transfer in' ? qty : -qty, at: hoursAgo(2 + i * 13), by: r.pick(['Meera Joseph', 'Gokul Sankar', 'Haris Koya', 'Rohan Washinton']), reason: MOVE_REASON[type] }
})
