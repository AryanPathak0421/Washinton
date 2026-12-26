import { ForbiddenException, SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common'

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
export const ROLES = ['Owner / Director', 'City Manager', 'Store Employee', 'Production Employee', 'Customer Care Agent', 'Rider'] as const
export type RoleName = (typeof ROLES)[number]

/** The signed-in employee, loaded fresh on every request so that access changes apply at once. */
export interface Me {
  id: string
  name: string
  email: string
  roles: RoleName[]
  cityId: string | null
  locationId: string | null
  permissions: Partial<Record<PermissionModule, PermissionAction[]>>
  mustChangePassword: boolean
  sessionId: string
  /** Set only when a customer acts for themselves. `id` is then empty, because they are not an employee. */
  customerId?: string
}
/** The signed-in customer of the customer app. */
export interface Customer { id: string; name: string; mobile: string; type: 'Retail' | 'B2B'; sessionId: string }
/**
 * Lets a customer use the same services as staff. It is not limited to a place, so first check that the record belongs to this customer.
 * It has no permissions and never comes from a staff route.
 */
export const asMe = (c: Pick<Customer, 'id' | 'name'>, name = c.name): Me => ({ id: '', customerId: c.id, name, email: '', roles: [], cityId: null, locationId: null, permissions: {}, mustChangePassword: false, sessionId: '' })
export const isOwner = (me: Me) => me.roles.includes('Owner / Director')
export const isCompanyWide = (me: Me) => isOwner(me) || me.roles.includes('Customer Care Agent') || !!me.customerId
export const can = (me: Me, module: PermissionModule, action: PermissionAction) => !!me.permissions[module]?.includes(action)
/** Limits rows to the places this person works in: [sees everything, city, location]. A missing city matches nothing. */
export const scopeOf = (me: Me): [boolean, string | null, string | null] => [isCompanyWide(me), me.cityId, me.roles.includes('City Manager') ? null : me.locationId]
/** Stops a change to another city, even if the role was given permission for the action itself. */
export function inCity(me: Me, cityId: string | undefined) {
  if (!isCompanyWide(me) && (!cityId || cityId !== me.cityId)) throw new ForbiddenException('You can only change your own city.')
}
/** A person whose only role is Rider sees nothing but the tasks given to them. */
export const isRiderOnly = (me: Me) => me.roles.length > 0 && me.roles.every((r) => r === 'Rider')
export const isManager = (me: Me) => isOwner(me) || me.roles.includes('City Manager')
/** Stops work at a place this person is not assigned to. */
export function atPlace(me: Me, cityId: string, locationId: string) {
  const [all, city, location] = scopeOf(me)
  if (!all && (city !== cityId || (location && location !== locationId))) throw new ForbiddenException('You can only do this at your own location.')
}
export function ownerOnly(me: Me, message = 'Only the Owner can do this.') {
  if (!isOwner(me)) throw new ForbiddenException(message)
}

export const PUBLIC = 'public', NEEDS = 'needs', BEFORE_PASSWORD_CHANGE = 'beforePasswordChange', CUSTOMER = 'customer'
/** No sign-in needed. Every other route needs one. */
export const Public = () => SetMetadata(PUBLIC, true)
/** Needs a customer's sign-in. Staff tokens do not work here, and customer tokens work nowhere else. */
export const ForCustomer = () => SetMetadata(CUSTOMER, true)
export const CurrentCustomer = createParamDecorator((_: unknown, ctx: ExecutionContext): Customer => ctx.switchToHttp().getRequest().customer)
export const Can = (module: PermissionModule, action: PermissionAction) => SetMetadata(NEEDS, [module, action])
/** Usable while a temporary password still has to be changed. */
export const BeforePasswordChange = () => SetMetadata(BEFORE_PASSWORD_CHANGE, true)
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): Me => ctx.switchToHttp().getRequest().me)
