/**
 * Single registry for every screen. Routes, sidebar, breadcrumbs, page titles,
 * global search and permission checks are all generated from this file.
 */
import { BarChart3, Building2, Shirt, Truck, Users, type LucideIcon } from 'lucide-react'
import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { PermissionModule } from '@/types'

type Loader = () => Promise<Record<string, unknown>>
const page = (load: Loader, name: string) => lazy(async () => ({ default: (await load())[name] as ComponentType }))

export interface NavItem {
  path: string
  label: string
  description: string
  module: PermissionModule
  element: LazyExoticComponent<ComponentType>
  /** Detail and form routes: reachable, but not listed in the sidebar. */
  parent?: string
}
export interface NavSection { label: string; items: NavItem[] }
export interface NavMilestone { id: string; label: string; icon: LucideIcon; sections: NavSection[] }

type Row = [path: string, label: string, name: string, description: string, module?: PermissionModule, parent?: string]
const section = (label: string, load: Loader, module: PermissionModule, rows: Row[]): NavSection => ({
  label, items: rows.map(([path, itemLabel, name, description, own, parent]) => ({ path, label: itemLabel, description, module: own ?? module, parent, element: page(load, name) })),
})

const locations: Loader = () => import('@/modules/foundation/locations')
const people: Loader = () => import('@/modules/foundation/people')
const companyPages: Loader = async () => ({ ...(await import('@/modules/foundation/company')), ...(await import('@/modules/foundation/banners')) })
const customers: Loader = () => import('@/modules/customers/customers')
const enquiries: Loader = async () => ({ ...(await import('@/modules/customers/enquiries')), ...(await import('@/modules/customers/complaints')) })
const pickups: Loader = () => import('@/modules/customers/pickups')
const orders: Loader = () => import('@/modules/customers/orders')
const quotations: Loader = () => import('@/modules/customers/quotations')
const intake: Loader = () => import('@/modules/production/intake')
const floor: Loader = () => import('@/modules/production/floor')
const quality: Loader = () => import('@/modules/production/quality')
const delivery: Loader = () => import('@/modules/operations/delivery')
const billing: Loader = () => import('@/modules/operations/billing')
const approvals: Loader = () => import('@/modules/operations/approvals')
const inventory: Loader = () => import('@/modules/operations/inventory')
const procurement: Loader = () => import('@/modules/operations/procurement')
const reports: Loader = () => import('@/modules/reports/reports')
const sla: Loader = () => import('@/modules/reports/sla')
const integrations: Loader = () => import('@/modules/reports/integrations')
const security: Loader = () => import('@/modules/reports/security')

export const DASHBOARD: NavItem = { path: '/', label: 'Dashboard', description: 'Live operational view of orders, dispatch, payments and pending work.', module: 'Dashboard', element: page(() => import('@/pages/Dashboard'), 'Dashboard') }

export const MILESTONES: NavMilestone[] = [
  {
    id: 'foundation', label: 'Foundation & administration', icon: Building2, sections: [
      section('Locations', locations, 'Cities & locations', [
        ['/cities', 'Cities', 'Cities', 'Every city Washinton operates in or is preparing to open.'],
        ['/cities/new', 'Add city', 'CityForm', 'A city is created together with its one Hub.', undefined, '/cities'],
        ['/cities/:id/edit', 'Edit city', 'CityForm', 'Update the city, its coverage and its Hub.', undefined, '/cities'],
        ['/hubs', 'Hubs', 'Hubs', 'One processing Hub per city. All garments are processed here.'],
        ['/spokes', 'Spokes', 'Spokes', 'Collection-only points that send garments to their city’s Hub.'],
        ['/locations/:id', 'Location details', 'LocationDetails', 'Status, people and activity at this location.', undefined, '/hubs'],
      ]),
      section('People', people, 'Employees', [
        ['/employees', 'Employees', 'Employees', 'Individual accounts, roles and city or location assignments.'],
        ['/employees/new', 'Add employee', 'EmployeeForm', 'Each person gets their own account. Shared logins are not allowed.', undefined, '/employees'],
        ['/employees/:id', 'Employee details', 'EmployeeDetails', 'Profile, access and activity.', undefined, '/employees'],
        ['/employees/:id/edit', 'Edit employee', 'EmployeeForm', 'Update roles and assignment.', undefined, '/employees'],
        ['/roles', 'Roles', 'Roles', 'The six predefined Washinton roles and who holds them.', 'Roles & permissions'],
        ['/permissions', 'Permissions', 'Permissions', 'What each role can do, by module and action, within its location scope.', 'Roles & permissions'],
      ]),
      section('Company', companyPages, 'Company settings', [
        ['/company', 'Company settings', 'CompanySettingsPage', 'Business identity, document numbering and approval limits.'],
        ['/working-hours', 'Working hours', 'WorkingHours', 'Company hours, with separate hours for any city, Hub or Spoke.'],
        ['/holidays', 'Holidays', 'Holidays', 'Holidays and emergency closures for the company, a city, a Hub or a Spoke.'],
        ['/banners', 'App banners', 'Banners', 'Offers and news on the first screen of the customer app.'],
      ]),
    ],
  },
  {
    id: 'customers', label: 'Customers, pickups & orders', icon: Users, sections: [
      section('Customers', customers, 'Customers', [
        ['/customers/dashboard', 'Customer dashboard', 'CustomerDashboard', 'Growth, repeat business and profiles that need attention.'],
        ['/customers', 'All customers', 'CustomerList', 'One profile per customer, shared by every city.'],
        ['/customers/retail', 'Individual & retail', 'RetailCustomers', 'Retail customers pay in full before release and may hold prepaid balances.'],
        ['/customers/b2b', 'B2B & corporate', 'B2BCustomers', 'Corporate accounts with agreed credit limits and payment terms.'],
        ['/customers/addresses', 'Addresses', 'CustomerAddresses', 'Saved addresses across cities and whether each one is covered.'],
        ['/customers/history', 'Customer history', 'CustomerHistory', 'Orders, invoices and payments for one customer across every city.'],
        ['/customers/new', 'Add customer', 'CustomerForm', 'Create one global profile. It works in every city.', undefined, '/customers'],
        ['/customers/:id', 'Customer profile', 'CustomerProfile', 'Profile, addresses and history.', undefined, '/customers'],
        ['/customers/:id/edit', 'Edit customer', 'CustomerForm', 'Update contact and account details.', undefined, '/customers'],
      ]),
      section('Enquiries & complaints', enquiries, 'Enquiries', [
        ['/enquiries', 'Enquiries', 'Enquiries', 'Interest only. An enquiry is not a pickup request or an order.'],
        ['/enquiries/follow-ups', 'Follow-ups', 'FollowUps', 'Enquiries waiting for a call back.'],
        ['/complaints', 'Complaints', 'Complaints', 'What customers report in their app. Your answer is shown to them there.'],
        ['/complaints/:id', 'Complaint', 'Complaints', 'What customers report in their app. Your answer is shown to them there.', undefined, '/complaints'],
      ]),
      section('Pickups', pickups, 'Pickups', [
        ['/pickups', 'Pickup requests', 'PickupRequests', 'Requests for collection. An order is created only after Hub intake.'],
        ['/pickups/assignment', 'Assignment', 'PickupAssignment', 'Give unassigned pickups to riders on duty.'],
        ['/pickups/tracking', 'Tracking', 'PickupTracking', 'Where each active pickup stands right now.'],
        ['/pickups/:id', 'Pickup details', 'PickupDetails', 'Request, rider and collection details.', undefined, '/pickups'],
      ]),
      section('Orders', orders, 'Orders', [
        ['/orders', 'Orders', 'Orders', 'Home pickups, Hub walk-ins and Spoke walk-ins.'],
        ['/orders/walk-in', 'Walk-in registration', 'WalkIn', 'Register garments handed over at a Hub or Spoke.'],
        ['/orders/timeline', 'Order timeline', 'OrderTimeline', 'Follow one order from intake to handover.'],
        ['/orders/:id', 'Order details', 'OrderDetails', 'Garments, quotation, payment and timeline.', undefined, '/orders'],
      ]),
      section('Quotations', quotations, 'Quotations', [
        ['/quotations', 'Quotations', 'Quotations', 'Final quotations prepared after Hub inspection.'],
        ['/quotations/approval', 'Quotation approval', 'QuotationApproval', 'Record the customer’s decision against the exact version sent.'],
      ]),
    ],
  },
  {
    id: 'production', label: 'Garments & production', icon: Shirt, sections: [
      section('Hub intake', intake, 'Garments', [
        ['/production/inward', 'Hub inward', 'HubInward', 'Everything arriving at the Hub from riders and Spokes.', 'Transfers'],
        ['/production/transfers', 'Hub & Spoke transfers', 'Transfers', 'Garments moving between Spokes and their city’s Hub.', 'Transfers'],
        ['/production/handover', 'Transfer handover', 'Handover', 'Both people acknowledge from their own account. Counts must match.', 'Transfers'],
        ['/production/bags', 'Bags', 'Bags', 'One Bag ID per collection, with the number of physical bags.'],
        ['/production/inspection', 'Garment inspection', 'Inspection', 'Record type, condition and photos before quoting.'],
        ['/production/garments', 'Garments', 'Garments', 'Every garment with its Order ID, stage and history.'],
        ['/production/garments/:id', 'Garment details', 'GarmentDetails', 'Identity, condition and progress.', undefined, '/production/garments'],
        ['/production/qr', 'Garment QR', 'GarmentQr', 'Labels are issued at the Hub after inspection and customer approval.'],
      ]),
      section('Production floor', floor, 'Production', [
        ['/production', 'Production dashboard', 'ProductionDashboard', 'Load, machine capacity and bottlenecks at the Hub.'],
        ['/production/stages', 'Production stages', 'StageBoard', 'Garments by stage, from sorting to ready.'],
        ['/production/batches', 'Washing batches', 'Batches', 'Group compatible garments from different orders into one wash.'],
        ['/production/machines', 'Machine register', 'Machines', 'Machines at each Hub and their rated capacity.'],
      ]),
      section('Quality & packing', quality, 'Quality control', [
        ['/production/qc', 'Quality control', 'QualityControl', 'Each garment is checked on its own.'],
        ['/production/reprocessing', 'Reprocessing', 'Reprocessing', 'Failed garments return to the floor with the same Garment ID.'],
        ['/production/packing', 'Folding & packing', 'Packing', 'Scan every garment, then confirm Ready.', 'Production'],
        ['/production/ready', 'Ready for dispatch', 'ReadyForDispatch', 'Packed orders waiting for delivery, return or collection.', 'Production'],
      ]),
    ],
  },
  {
    id: 'operations', label: 'Delivery, finance & inventory', icon: Truck, sections: [
      section('Delivery', delivery, 'Delivery', [
        ['/delivery', 'Delivery dashboard', 'DeliveryDashboard', 'Today’s deliveries, attempts and rider load.'],
        ['/delivery/assignments', 'Assignments', 'DeliveryAssignments', 'Assign or reassign riders to deliveries.'],
        ['/delivery/schedule', 'Scheduling', 'DeliverySchedule', 'Customer Care plans deliveries around hours and holidays.'],
        ['/delivery/tracking', 'Tracking', 'DeliveryTracking', 'Progress of every delivery on the road.'],
        ['/delivery/confirm', 'Confirmation & OTP', 'DeliveryConfirmation', 'Home delivery closes only with the customer’s OTP.'],
        ['/delivery/failed', 'Failed attempts', 'FailedDeliveries', 'Undelivered orders waiting to be rescheduled.'],
        ['/delivery/collection', 'Hub & Spoke collection', 'Collection', 'Verify the customer, record the collector and count garments.'],
        ['/delivery/riders', 'Riders', 'Riders', 'Duty status, workload and cash to hand over.'],
      ]),
      section('Billing', billing, 'Billing', [
        ['/finance', 'Finance dashboard', 'FinanceDashboard', 'Revenue, collections, receivables, liabilities and expenses, kept separate.'],
        ['/finance/invoices', 'Invoices', 'Invoices', 'Draft, issued and settled invoices.'],
        ['/finance/invoices/:id', 'Invoice details', 'InvoiceDetails', 'Invoice, tax snapshot and payments.', undefined, '/finance/invoices'],
        ['/finance/gst', 'GST billing', 'GstBilling', 'GST configuration and the tax recorded on each invoice.'],
        ['/finance/payments', 'Payments', 'Payments', 'Every receipt, by method and reference.'],
        ['/finance/online', 'Online payments', 'OnlinePayments', 'Payments customers made from a link or the app.'],
        ['/finance/split-payments', 'Partial & split payments', 'SplitPayments', 'Invoices paid in parts or by more than one method.'],
        ['/finance/receivables', 'Receivables', 'Receivables', 'Who owes what, and for how long.'],
        ['/finance/prepaid', 'Prepaid accounts', 'PrepaidAccounts', 'Retail balances. A liability until redeemed.'],
        ['/finance/credit', 'B2B credit', 'B2BCredit', 'Limits and terms. Overdue accounts are flagged, not blocked.'],
      ]),
      section('Expenses & approvals', approvals, 'Expenses', [
        ['/finance/expenses', 'Expenses', 'Expenses', 'Operating expenses and emergency local purchases.'],
        ['/finance/expense-approvals', 'Expense approvals', 'ExpenseApprovals', 'City Managers approve within their limit. The rest go to the Owner.'],
        ['/finance/refunds', 'Refund requests', 'Refunds', 'Refunds and compensation. Only the Owner can approve.', 'Refunds'],
        ['/finance/credit-notes', 'Credit notes', 'CreditNotes', 'Corrections to issued invoices, which are never rewritten.', 'Billing'],
        ['/finance/cash-closing', 'Daily cash closing', 'CashClosingPage', 'One closing per Hub and Spoke, every day.', 'Billing'],
      ]),
      section('Inventory', inventory, 'Inventory', [
        ['/inventory', 'Inventory dashboard', 'InventoryDashboard', 'Stock value, shortages and movement.'],
        ['/inventory/items', 'Items', 'Items', 'The central item register.'],
        ['/inventory/stock', 'Stock overview', 'StockOverview', 'Balances at Central Stores, Hubs and Spokes.'],
        ['/inventory/hub-stock', 'Hub stock', 'HubStock', 'What each Hub holds against its minimum.'],
        ['/inventory/adjustments', 'Stock adjustments', 'Adjustments', 'Record actual consumption and count corrections.'],
        ['/inventory/write-offs', 'Damaged, expired & missing', 'WriteOffs', 'Stock removed from use, with a reason.'],
        ['/inventory/movements', 'Movement history', 'Movements', 'The full audit trail behind every balance.'],
      ]),
      section('Procurement', procurement, 'Procurement', [
        ['/inventory/suppliers', 'Suppliers', 'Suppliers', 'Centrally managed supplier accounts.'],
        ['/inventory/purchase-orders', 'Purchase orders', 'PurchaseOrders', 'Central purchases and emergency local purchases.'],
        ['/inventory/goods-receipt', 'Goods receipt', 'GoodsReceiptPage', 'Record what arrived against each purchase order.'],
        ['/inventory/transfers', 'Stock transfers', 'StockTransfers', 'Central Stores to Hub, dispatched and received.', 'Inventory'],
        ['/inventory/spoke-requests', 'Spoke stock requests', 'SpokeRequests', 'Supplies requested by Spokes from their Hub.', 'Inventory'],
      ]),
    ],
  },
  {
    id: 'reports', label: 'Reports, SLA & security', icon: BarChart3, sections: [
      section('Reports', reports, 'Reports', [
        ['/reports', 'Company dashboard', 'CompanyReport', 'Consolidated performance across every city.'],
        ['/reports/cities', 'City-wise', 'CityReport', 'Compare cities side by side.'],
        ['/reports/hubs', 'Hub-wise', 'HubReport', 'Throughput and quality at each Hub.'],
        ['/reports/spokes', 'Spoke-wise', 'SpokeReport', 'Collection and returns at each Spoke.'],
        ['/reports/revenue', 'Revenue', 'RevenueReport', 'Order revenue by day, city, service and customer type.'],
        ['/reports/orders', 'Orders', 'OrderReport', 'Volumes, intake routes and fulfilment.'],
        ['/reports/customers', 'Customers', 'CustomerReport', 'Repeat business and highest-value customers.'],
        ['/reports/pickups', 'Pickups', 'PickupReport', 'Completed, failed and cancelled pickups.'],
        ['/reports/deliveries', 'Deliveries', 'DeliveryReport', 'Delivery outcomes and failed attempts.'],
        ['/reports/production', 'Production', 'ProductionReport', 'Garments by stage, service and QC result.'],
        ['/reports/inventory', 'Inventory', 'InventoryReport', 'Valuation, consumption and losses.'],
        ['/reports/finance', 'Finance', 'FinanceReport', 'Revenue, collections, liabilities and expenses by city.'],
        ['/reports/localities', 'Locality & PIN code', 'LocalityReport', 'Where demand comes from.'],
        ['/reports/expansion', 'Demand & expansion', 'ExpansionReport', 'Evidence for where the next Spoke could open.'],
        ['/reports/exports', 'Downloads', 'Exports', 'Full CSV files for any dates.'],
      ]),
      section('SLA & notifications', sla, 'SLA & notifications', [
        ['/sla', 'SLA dashboard', 'SlaDashboard', 'Time limits by stage and what is running late.'],
        ['/sla/pending', 'Pending work', 'PendingWork', 'Every open task with its age, owner, reason and next action.'],
        ['/sla/overdue', 'Overdue tasks', 'OverdueTasks', 'Work past its limit or scheduled time.'],
        ['/notifications', 'Notification centre', 'NotificationCentre', 'Alerts for you and your team.'],
        ['/notifications/history', 'Notification history', 'NotificationHistory', 'Every message with its channel, status and retries.'],
        ['/notifications/whatsapp', 'WhatsApp notifications', 'WhatsAppNotifications', 'Which events are sent on WhatsApp, and their wording.', 'Integrations'],
        ['/notifications/push', 'Push notifications', 'PushNotifications', 'Which events are sent as push notifications.', 'Integrations'],
      ]),
      section('Integrations', integrations, 'Integrations', [
        ['/integrations/whatsapp', 'WhatsApp Business', 'WhatsAppConfig', 'Washinton’s own business account and number.'],
        ['/integrations/payment', 'Payment gateway', 'PaymentConfig', 'One Washinton merchant account.'],
        ['/integrations/maps', 'Google Maps', 'MapsConfig', 'Directions for riders and the rider’s last position.'],
      ]),
      section('Security & system', security, 'Security', [
        ['/security', 'Security dashboard', 'SecurityDashboard', 'Sign-ins, MFA coverage and sensitive activity.'],
        ['/security/sessions', 'Logins & sessions', 'Sessions', 'Who is signed in, where, and recent sign-in attempts.'],
        ['/security/mfa', 'MFA settings', 'MfaSettings', 'Mandatory for Owner/Admin Panel accounts.'],
        ['/security/audit', 'Audit logs', 'AuditLogs', 'Who changed what, when and why.'],
        ['/security/permission-audit', 'Permission audit', 'PermissionAudit', 'Access each employee holds and reviews still due.'],
        ['/security/accounts', 'Accounts', 'Accounts', 'Suspend, reinstate or deactivate access.'],
        ['/security/backups', 'Backup & recovery', 'Backups', 'Backup status and recovery targets.'],
        ['/security/system', 'System configuration', 'SystemConfig', 'Rules built into the server.'],
      ]),
    ],
  },
]

export const ALL_ITEMS: NavItem[] = [DASHBOARD, ...MILESTONES.flatMap((m) => m.sections.flatMap((s) => s.items))]
