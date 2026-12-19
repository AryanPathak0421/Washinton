import type { City, CompanySettings, Employee, Holiday, Location, PermissionAction, PermissionModule, RoleName, RolePolicy, WorkingDay } from '@/types'
import { PERMISSION_ACTIONS, PERMISSION_MODULES } from '@/types'
import { dateOnly, daysAgo, demoMobile, hoursAgo } from './seed-utils'

export const cities: City[] = [
  { id: 'koc', code: 'KOC', name: 'Kochi', state: 'Kerala', status: 'Active', managerId: 'e2', pins: ['682016', '682020', '682024', '682030', '682001', '682036'], launchDate: dateOnly(daysAgo(310)), notes: 'Launch city.' },
  { id: 'tvm', code: 'TVM', name: 'Thiruvananthapuram', state: 'Kerala', status: 'Active', managerId: 'e3', pins: ['695001', '695003', '695011', '695582'], launchDate: dateOnly(daysAgo(150)), notes: '' },
  { id: 'koz', code: 'KOZ', name: 'Kozhikode', state: 'Kerala', status: 'Active', managerId: 'e4', pins: ['673001', '673004', '673016'], launchDate: dateOnly(daysAgo(95)), notes: 'Operating from the Hub only. No Spokes opened yet.' },
  { id: 'tcr', code: 'TCR', name: 'Thrissur', state: 'Kerala', status: 'Setup in Progress', managerId: null, pins: ['680001', '680005'], launchDate: null, notes: 'Hub fit-out under way.' },
]

const loc = (id: string, code: string, name: string, type: Location['type'], cityId: string, status: Location['status'], address: string, locality: string, pin: string, n: number, opened: number | null): Location =>
  ({ id, code, name, type, cityId, status, address, locality, pin, phone: demoMobile(100 + n), openedOn: opened === null ? null : dateOnly(daysAgo(opened)) })

export const locations: Location[] = [
  loc('koc-hub', 'KOC-H', 'Kochi Hub', 'Hub', 'koc', 'Active', 'Plot 14, Industrial Estate Road', 'Kalamassery', '682036', 1, 310),
  loc('koc-s1', 'KOC-S1', 'Kakkanad Spoke', 'Spoke', 'koc', 'Active', 'Shop 3, Seaport Link Road', 'Kakkanad', '682030', 2, 180),
  loc('koc-s2', 'KOC-S2', 'Edappally Spoke', 'Spoke', 'koc', 'Active', 'Ground Floor, Bypass Arcade', 'Edappally', '682024', 3, 120),
  loc('koc-s3', 'KOC-S3', 'Fort Kochi Spoke', 'Spoke', 'koc', 'Setup in Progress', 'Unit 2, Harbour Lane', 'Fort Kochi', '682001', 4, null),
  loc('tvm-hub', 'TVM-H', 'Thiruvananthapuram Hub', 'Hub', 'tvm', 'Active', 'Shed 6, Service Road', 'Kazhakuttam', '695582', 5, 150),
  loc('tvm-s1', 'TVM-S1', 'Kowdiar Spoke', 'Spoke', 'tvm', 'Active', 'Shop 11, Avenue Row', 'Kowdiar', '695003', 6, 60),
  loc('koz-hub', 'KOZ-H', 'Kozhikode Hub', 'Hub', 'koz', 'Active', 'Building 9, Mini Bypass Road', 'Nadakkavu', '673004', 7, 95),
  loc('tcr-hub', 'TCR-H', 'Thrissur Hub', 'Hub', 'tcr', 'Setup in Progress', 'Godown 2, Ring Road East', 'Ayyanthole', '680001', 8, null),
]

type Seed = [id: string, name: string, roles: RoleName[], cityId: string | null, locationId: string | null, vehicle?: string]
const staff: Seed[] = [
  ['e1', 'Rohan Washinton', ['Owner / Director'], null, null],
  ['e2', 'Anjali Menon', ['City Manager'], 'koc', null],
  ['e3', 'Vishnu Prasad', ['City Manager'], 'tvm', null],
  ['e4', 'Fathima Rasheed', ['City Manager'], 'koz', null],
  ['e5', 'Nikhil Thomas', ['Store Employee'], 'koc', 'koc-hub'],
  ['e6', 'Sreelakshmi Nair', ['Store Employee'], 'koc', 'koc-s1'],
  ['e7', 'Arjun Das', ['Store Employee'], 'koc', 'koc-s2'],
  ['e8', 'Meera Joseph', ['Production Employee'], 'koc', 'koc-hub'],
  ['e9', 'Suresh Kumar', ['Production Employee'], 'koc', 'koc-hub'],
  ['e10', 'Divya Krishnan', ['Customer Care Agent'], null, null],
  ['e11', 'Jibin Mathew', ['Rider'], 'koc', 'koc-hub', 'Two-wheeler'],
  ['e12', 'Shameer Ali', ['Rider'], 'koc', 'koc-hub', 'Van'],
  ['e13', 'Akhil Raj', ['Rider'], 'tvm', 'tvm-hub', 'Two-wheeler'],
  ['e14', 'Nazeer Hussain', ['Rider'], 'koz', 'koz-hub', 'Two-wheeler'],
  ['e15', 'Lekha Pillai', ['Store Employee', 'Production Employee'], 'tvm', 'tvm-hub'],
  ['e16', 'Gokul Sankar', ['Production Employee'], 'tvm', 'tvm-hub'],
  ['e17', 'Aparna Suresh', ['Store Employee'], 'tvm', 'tvm-s1'],
  ['e18', 'Haris Koya', ['Production Employee'], 'koz', 'koz-hub'],
  ['e19', 'Reshma Babu', ['Store Employee'], 'koz', 'koz-hub'],
  ['e20', 'Tony Varghese', ['Rider'], 'koc', 'koc-hub', 'Two-wheeler'],
]
const RIDER_CASH: Record<string, number> = { e11: 1840, e12: 620, e13: 950 }
const OFF_DUTY = ['e14', 'e20']

export const employees: Employee[] = staff.map(([id, name, roles, cityId, locationId, vehicle], i) => ({
  id, name, roles, cityId, locationId,
  code: `EMP-${String(i + 1).padStart(3, '0')}`,
  mobile: demoMobile(200 + i),
  email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
  status: id === 'e20' ? 'Suspended' : 'Active',
  joinedOn: dateOnly(daysAgo(300 - i * 11)),
  lastActiveAt: id === 'e20' ? hoursAgo(190) : hoursAgo(0.2 + i * 0.35),
  mfaEnabled: i < 4 || i % 3 === 0,
  accessReviewed: id !== 'e17',
  ...(vehicle ? { rider: { vehicle, onDuty: !OFF_DUTY.includes(id), workStartedAt: OFF_DUTY.includes(id) ? null : hoursAgo(4.5), cashInHand: RIDER_CASH[id] ?? 0 } } : {}),
}))

const all = [...PERMISSION_ACTIONS]
const V: PermissionAction[] = ['view']
const VCE: PermissionAction[] = ['view', 'create', 'edit']
const VCEX: PermissionAction[] = [...VCE, 'export']
const VCEAX: PermissionAction[] = [...VCE, 'approve', 'export']

function matrix(grants: Partial<Record<PermissionModule, PermissionAction[]>>) {
  return Object.fromEntries(PERMISSION_MODULES.map((m) => [m, [...(grants[m] ?? [])]])) as RolePolicy['permissions']
}

/** Working draft. The final role-permission matrix is an open item in BRD v2 §9. */
export const rolePolicies: RolePolicy[] = [
  { id: 'owner', role: 'Owner / Director', responsibility: 'Company-wide control and final authority.', scope: 'Company', permissions: matrix(Object.fromEntries(PERMISSION_MODULES.map((m) => [m, all]))) },
  {
    id: 'manager', role: 'City Manager', responsibility: "One per city. Manages that city's Hub, all Spokes, staff and daily operations.", scope: 'Assigned city',
    permissions: matrix({
      Dashboard: ['view', 'export'], 'Cities & locations': V, Employees: ['view', 'edit'], Customers: VCEX, Enquiries: VCEX, Pickups: VCEAX, Orders: VCEAX, Quotations: VCEAX,
      Garments: VCEX, Transfers: VCEAX, Production: VCEAX, 'Quality control': VCEAX, Delivery: VCEAX, Billing: VCEX, Expenses: VCEAX, Refunds: ['view', 'create'],
      Inventory: VCEAX, Procurement: VCE, Reports: ['view', 'export'], 'SLA & notifications': V,
    }),
  },
  {
    id: 'store', role: 'Store Employee', responsibility: 'Customer reception, order entry, billing and permitted store tasks.', scope: 'Assigned location',
    permissions: matrix({ Dashboard: V, Customers: VCE, Enquiries: VCE, Pickups: V, Orders: VCE, Quotations: VCE, Garments: VCE, Transfers: VCE, Delivery: VCE, Billing: VCE, Expenses: ['view', 'create'], Refunds: ['view', 'create'], Inventory: ['view', 'create'], 'SLA & notifications': V }),
  },
  {
    id: 'production', role: 'Production Employee', responsibility: 'Inspection, processing, QC, packing and permitted production tasks.', scope: 'Assigned location',
    permissions: matrix({ Dashboard: V, Orders: V, Garments: VCE, Transfers: V, Production: VCE, 'Quality control': VCE, Inventory: ['view', 'create'], 'SLA & notifications': V }),
  },
  {
    id: 'care', role: 'Customer Care Agent', responsibility: 'Enquiries, customer communication and pickup coordination.', scope: 'Company',
    permissions: matrix({ Dashboard: V, Customers: VCE, Enquiries: VCE, Pickups: VCE, Orders: V, Quotations: ['view', 'edit'], Delivery: VCE, Refunds: ['view', 'create'], 'SLA & notifications': V }),
  },
  { id: 'rider', role: 'Rider', responsibility: 'Assigned pickups, transfers and deliveries, with minimum necessary customer data.', scope: 'Assigned tasks', permissions: matrix({ Pickups: ['view', 'edit'], Transfers: ['view', 'edit'], Delivery: ['view', 'edit'] }) },
]

export const workingDays: WorkingDay[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => ({ id: day, day, closed: day === 'Sunday', open: '09:00', close: day === 'Saturday' ? '17:00' : '19:00' }))

const year = new Date().getFullYear()
export const holidays: Holiday[] = [
  { id: 'h1', name: 'Christmas Day', date: `${year}-12-25`, kind: 'Company holiday', locationId: null, reason: '' },
  { id: 'h2', name: 'Republic Day', date: `${year + 1}-01-26`, kind: 'Company holiday', locationId: null, reason: '' },
  { id: 'h3', name: 'Independence Day', date: `${year + 1}-08-15`, kind: 'Company holiday', locationId: null, reason: '' },
  { id: 'h4', name: 'Power maintenance', date: dateOnly(daysAgo(-9)), kind: 'Emergency closure', locationId: 'koc-s2', reason: 'Scheduled supply shutdown notified by the building.' },
]

export const company: CompanySettings[] = [{
  id: 'company', legalName: 'Washinton Laundry', brandName: 'Washinton', gstin: '', registeredState: 'Kerala', address: 'Plot 14, Industrial Estate Road, Kalamassery, Kochi 682036',
  supportPhone: demoMobile(1), supportEmail: 'care@example.com', invoicePrefix: 'INV', creditNotePrefix: 'CN',
  expenseApprovalLimit: null, discountApprovalLimitPct: null, cgstRate: null, sgstRate: null, pickupChargePolicy: '',
}]
