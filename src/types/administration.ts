export type CityStatus = 'Planned' | 'Setup in Progress' | 'Ready for Launch' | 'Active' | 'Temporarily Suspended' | 'Closed'
export type LocationType = 'Hub' | 'Spoke'

export interface City {
  id: string
  code: string
  name: string
  state: string
  status: CityStatus
  managerId: string | null
  pins: string[]
  launchDate: string | null
  notes: string
}

/** A Hub (processing, exactly one per city) or a Spoke (collection only). */
export interface Location {
  id: string
  code: string
  name: string
  type: LocationType
  cityId: string
  status: CityStatus
  address: string
  locality: string
  pin: string
  phone: string
  openedOn: string | null
}

export type RoleName =
  | 'Owner / Director'
  | 'City Manager'
  | 'Store Employee'
  | 'Production Employee'
  | 'Customer Care Agent'
  | 'Rider'

export type EmployeeStatus = 'Active' | 'Suspended' | 'Deactivated'

export interface Employee {
  id: string
  code: string
  name: string
  mobile: string
  email: string
  roles: RoleName[]
  /** null = company-wide */
  cityId: string | null
  /** null = every location in the assigned city */
  locationId: string | null
  status: EmployeeStatus
  joinedOn: string
  lastActiveAt: string | null
  mfaEnabled: boolean
  accessReviewed: boolean
  /** Rider profile. Populated only for the Rider role. */
  rider?: { vehicle: string; onDuty: boolean; workStartedAt: string | null; cashInHand: number; /** Last position from the rider's phone, only while on duty. */ position: { lat: number; lng: number; at: string } | null }
}

export const PERMISSION_ACTIONS = ['view', 'create', 'edit', 'approve', 'delete', 'export'] as const
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number]

export const PERMISSION_MODULES = [
  'Dashboard', 'Cities & locations', 'Employees', 'Roles & permissions', 'Company settings',
  'Customers', 'Enquiries', 'Pickups', 'Orders', 'Quotations',
  'Garments', 'Transfers', 'Production', 'Quality control',
  'Delivery', 'Billing', 'Expenses', 'Refunds', 'Inventory', 'Procurement',
  'Reports', 'SLA & notifications', 'Integrations', 'Security',
] as const
export type PermissionModule = (typeof PERMISSION_MODULES)[number]
export type AccessScope = 'Company' | 'Assigned city' | 'Assigned location' | 'Assigned tasks'

export interface RolePolicy {
  id: string
  role: RoleName
  responsibility: string
  scope: AccessScope
  permissions: Record<PermissionModule, PermissionAction[]>
}

export interface WorkingDay { id: string; day: string; closed: boolean; open: string; close: string }
/** Own hours of one city, Hub or Spoke. `id` is that city's or location's id. No record means the hours are inherited. */
export interface PlaceHours { id: string; days: WorkingDay[] }

export interface Holiday {
  id: string
  name: string
  date: string
  kind: 'Holiday' | 'Emergency closure'
  /** A city (covers its Hub and every Spoke), one Hub or Spoke, or null for every location. */
  placeId: string | null
  reason: string
}

/** A banner on the first screen of the customer app. `image` is a file name; `opens` is a screen, or empty. */
export interface Banner { id: string; title: string; body: string; button: string; colour: 'Blue' | 'Mint' | 'Amber' | 'Violet'; place: 'Top' | 'Spotlight'; tint: string | null; image: string | null; showText: boolean; opens: string; cityId: string | null; startsOn: string | null; endsOn: string | null; active: boolean }
export interface CompanySettings {
  id: string
  legalName: string
  brandName: string
  gstin: string
  registeredState: string
  address: string
  supportPhone: string
  supportEmail: string
  invoicePrefix: string
  creditNotePrefix: string
  /** Unset until the business confirms them. Never assume a value. */
  expenseApprovalLimit: number | null
  discountApprovalLimitPct: number | null
  cgstRate: number | null
  sgstRate: number | null
  pickupChargePolicy: string
  /** Customers see the price of each item in a quotation, not only the total. */
  showItemPrices: boolean
  /** Open days from the approval of a quotation to the promised date. Null: staff set the date themselves. */
  promiseDays: number | null
}
