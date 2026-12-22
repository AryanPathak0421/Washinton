/**
 * Demonstration dataset. Every record here is fictional and exists only to
 * present the interface. To go live, replace the calls inside services/store.ts
 * with REST requests; no page imports from this folder.
 */
import type { Dataset } from '@/types'
import * as a from './administration.data'
import * as c from './customers.data'
import * as o from './operations.data'
import * as x from './platform.data'
import * as p from './production.data'

export const seedDataset: Dataset = {
  cities: a.cities, locations: a.locations, employees: a.employees, rolePolicies: a.rolePolicies, workingDays: a.workingDays, placeHours: [], holidays: a.holidays, company: a.company,
  customers: c.customers, addresses: c.addresses, enquiries: c.enquiries, pickups: c.pickups, orders: c.orders, quotations: c.quotations,
  garments: p.garments, bags: p.bags, transfers: p.transfers, machines: p.machines, customStages: [], batches: p.batches,
  deliveries: o.deliveries, invoices: o.invoices, payments: o.payments, prepaidTxns: o.prepaidTxns, expenses: o.expenses, refunds: o.refunds, creditNotes: o.creditNotes, cashClosings: o.cashClosings,
  items: o.items, stock: o.stock, suppliers: o.suppliers, purchaseOrders: o.purchaseOrders, goodsReceipts: o.goodsReceipts, stockTransfers: o.stockTransfers, stockMovements: o.stockMovements,
  notifications: x.notifications, notificationRules: x.notificationRules, auditLogs: x.auditLogs, sessions: x.sessions, loginEvents: x.loginEvents, backups: x.backups, slaRules: x.slaRules, integrations: x.integrations, systemSettings: x.systemSettings, exportJobs: x.exportJobs,
}
