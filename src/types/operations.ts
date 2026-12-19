export interface DeliveryAttempt { at: string; reason: string; by: string }

export interface Delivery {
  id: string
  code: string
  orderId: string
  customerId: string
  cityId: string
  hubId: string
  riderId: string | null
  scheduledAt: string
  status: 'To schedule' | 'Scheduled' | 'Out for delivery' | 'Delivered' | 'Failed attempt'
  attempts: DeliveryAttempt[]
  otpVerified: boolean
  receivedBy: string
  deliveredAt: string | null
}

export interface Invoice {
  id: string
  code: string
  orderId: string | null
  customerId: string
  cityId: string
  locationId: string
  kind: 'Retail' | 'B2B periodic'
  status: 'Draft' | 'Issued' | 'Part paid' | 'Paid' | 'Cancelled'
  issuedAt: string
  dueAt: string
  taxable: number
  /** Snapshot taken at issue. null = no approved GST rate was configured. */
  tax: { cgstRate: number; sgstRate: number; cgst: number; sgst: number } | null
  paid: number
}

export type PayMethod = 'Cash' | 'UPI' | 'Card' | 'Online' | 'Prepaid'
export interface Payment {
  id: string
  code: string
  invoiceId: string
  customerId: string
  cityId: string
  locationId: string
  amount: number
  splits: { method: PayMethod; amount: number; ref: string }[]
  receivedAt: string
  receivedBy: string
}

export interface PrepaidTxn { id: string; customerId: string; type: 'Top-up' | 'Redeemed' | 'Adjustment'; amount: number; balanceAfter: number; at: string; ref: string }

export interface Expense {
  id: string
  code: string
  cityId: string
  locationId: string
  category: string
  description: string
  amount: number
  billAttached: boolean
  raisedBy: string
  raisedAt: string
  status: 'Pending' | 'Awaiting Owner' | 'Approved' | 'Rejected'
  decidedBy: string
  decisionNote: string
}

export interface Refund {
  id: string
  code: string
  orderId: string
  customerId: string
  cityId: string
  kind: 'Refund' | 'Compensation'
  amount: number
  reason: string
  raisedBy: string
  raisedAt: string
  status: 'Awaiting Owner' | 'Approved' | 'Rejected'
  decisionNote: string
}

export interface CreditNote { id: string; code: string; invoiceId: string; customerId: string; cityId: string; amount: number; reason: string; issuedAt: string; status: 'Draft' | 'Issued' }

export interface CashClosing {
  id: string
  locationId: string
  cityId: string
  date: string
  opening: number
  receipts: number
  riderCash: number
  expenses: number
  transfers: number
  actual: number | null
  status: 'Open' | 'Closed' | 'Discrepancy'
  note: string
  closedBy: string
}

export interface Item { id: string; code: string; name: string; category: 'Detergent' | 'Chemical' | 'Packaging' | 'Consumable' | 'Spare'; unit: string; status: 'Active' | 'Inactive' }
export interface StockBalance { id: string; itemId: string; locationId: string; cityId: string; qty: number; minQty: number; unitCost: number }
export interface Supplier { id: string; code: string; name: string; contact: string; mobile: string; email: string; gstin: string; category: string; payable: number; status: 'Active' | 'Inactive' }

export interface PurchaseOrder {
  id: string
  code: string
  supplierId: string
  deliverTo: string
  cityId: string
  lines: { itemId: string; qty: number; unitCost: number; received: number }[]
  status: 'Draft' | 'Ordered' | 'Part received' | 'Received' | 'Cancelled'
  orderedAt: string
  expectedAt: string
  emergency: boolean
  reason: string
}

export interface GoodsReceipt { id: string; code: string; poId: string; supplierId: string; locationId: string; cityId: string; receivedAt: string; receivedBy: string; units: number; supplierInvoice: string; note: string }

export interface StockTransfer {
  id: string
  code: string
  itemId: string
  qty: number
  fromId: string
  toId: string
  cityId: string
  status: 'Requested' | 'Approved' | 'Dispatched' | 'Received' | 'Rejected'
  requestedBy: string
  requestedAt: string
  dispatchedAt: string | null
  receivedAt: string | null
  note: string
}

export interface StockMovement {
  id: string
  code: string
  itemId: string
  locationId: string
  cityId: string
  type: 'Goods receipt' | 'Transfer in' | 'Transfer out' | 'Consumption' | 'Count correction' | 'Damaged' | 'Expired' | 'Missing'
  qty: number
  at: string
  by: string
  reason: string
}
