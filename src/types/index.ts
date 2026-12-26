import type { Banner, City, CompanySettings, Employee, Holiday, Location, PlaceHours, RolePolicy, WorkingDay } from './administration'
import type { Address, Complaint, Customer, Enquiry, Order, PickupRequest, Quotation } from './customers'
import type { CashClosing, CreditNote, Delivery, Expense, GoodsReceipt, Invoice, Item, Payment, PrepaidTxn, PurchaseOrder, Refund, StockBalance, StockMovement, StockTransfer, Supplier } from './operations'
import type { AppNotification, AuditLog, LoginEvent, NotificationRule, Session, SlaRule, WorkItem } from './platform'
import type { Bag, CustomStage, Garment, Machine, Transfer, WashBatch } from './production'

export * from './administration'
export * from './customers'
export * from './production'
export * from './operations'
export * from './platform'

/** Every collection held by the client store, as GET /api/panel/data sends it. */
export interface Collections {
  cities: City
  locations: Location
  employees: Employee
  rolePolicies: RolePolicy
  workingDays: WorkingDay
  placeHours: PlaceHours
  holidays: Holiday
  banners: Banner
  company: CompanySettings
  customers: Customer
  addresses: Address
  enquiries: Enquiry
  complaints: Complaint
  pickups: PickupRequest
  orders: Order
  quotations: Quotation
  garments: Garment
  bags: Bag
  transfers: Transfer
  machines: Machine
  customStages: CustomStage
  batches: WashBatch
  deliveries: Delivery
  invoices: Invoice
  payments: Payment
  prepaidTxns: PrepaidTxn
  expenses: Expense
  refunds: Refund
  creditNotes: CreditNote
  cashClosings: CashClosing
  items: Item
  stock: StockBalance
  suppliers: Supplier
  purchaseOrders: PurchaseOrder
  goodsReceipts: GoodsReceipt
  stockTransfers: StockTransfer
  stockMovements: StockMovement
  notifications: AppNotification
  notificationRules: NotificationRule
  auditLogs: AuditLog
  sessions: Session
  loginEvents: LoginEvent
  slaRules: SlaRule
  workItems: WorkItem
}
export type CollectionKey = keyof Collections
export type Dataset = { [K in CollectionKey]: Collections[K][] }
