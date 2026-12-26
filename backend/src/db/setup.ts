/** What a new system needs before anyone can sign in: the roles, company settings, working hours and the first Owner. No demo data. */
import { hashPassword, temporaryPassword } from '../auth/crypto.js'
import { PERMISSION_ACTIONS, PERMISSION_MODULES, type PermissionAction, type PermissionModule } from '../common/access.js'
import { audit } from '../common/audit.js'
import type { Db, Sql } from './db.js'

const V: PermissionAction[] = ['view'], VC: PermissionAction[] = ['view', 'create'], VCE: PermissionAction[] = [...VC, 'edit'], VCEX: PermissionAction[] = [...VCE, 'export'], VCEAX: PermissionAction[] = [...VCEX, 'approve'], VE: PermissionAction[] = ['view', 'edit'], VX: PermissionAction[] = ['view', 'export']
type Grants = Partial<Record<PermissionModule, PermissionAction[]>>
/** Working draft. The final role-permission matrix is still to be confirmed. */
const ROLES: [string, string, string, string, Grants][] = [
  ['owner', 'Owner / Director', 'Company-wide control and final authority.', 'Company', Object.fromEntries(PERMISSION_MODULES.map((m) => [m, [...PERMISSION_ACTIONS]]))],
  ['manager', 'City Manager', "One per city. Manages that city's Hub, all Spokes, staff and daily operations.", 'Assigned city', { Dashboard: VX, 'Cities & locations': V, Employees: VE, Customers: VCEX, Enquiries: VCEX, Pickups: VCEAX, Orders: VCEAX, Quotations: VCEAX, Garments: VCEX, Transfers: VCEAX, Production: VCEAX, 'Quality control': VCEAX, Delivery: VCEAX, Billing: VCEX, Expenses: VCEAX, Refunds: VC, Inventory: VCEAX, Procurement: VCE, Reports: VX, 'SLA & notifications': V }],
  ['store', 'Store Employee', 'Customer reception, order entry, billing and permitted store tasks.', 'Assigned location', { Dashboard: V, Customers: VCE, Enquiries: VCE, Pickups: V, Orders: VCE, Quotations: VCE, Garments: VCE, Transfers: VCE, Delivery: VCE, Billing: VCE, Expenses: VC, Refunds: VC, Inventory: VC, 'SLA & notifications': V }],
  ['production', 'Production Employee', 'Inspection, processing, QC, packing and permitted production tasks.', 'Assigned location', { Dashboard: V, Orders: V, Garments: VCE, Transfers: V, Production: VCE, 'Quality control': VCE, Inventory: VC, 'SLA & notifications': V }],
  ['care', 'Customer Care Agent', 'Enquiries, customer communication and pickup coordination.', 'Company', { Dashboard: V, Customers: VCE, Enquiries: VCE, Pickups: VCE, Orders: V, Quotations: VE, Delivery: VCE, Refunds: VC, 'SLA & notifications': V }],
  ['rider', 'Rider', 'Assigned pickups, transfers and deliveries, with minimum necessary customer data.', 'Assigned tasks', { Pickups: VE, Transfers: VE, Delivery: VE }],
]

export async function addRoles(sql: Sql) {
  for (const [i, [id, name, responsibility, scope, grants]] of ROLES.entries()) {
    await sql.many('INSERT INTO roles (id, name, responsibility, scope, sort) VALUES ($1, $2, $3, $4, $5)', [id, name, responsibility, scope, i])
    for (const [module, actions] of Object.entries(grants)) await sql.many('INSERT INTO role_permissions (role_id, module, action) SELECT $1, $2, unnest($3::text[])', [id, module, actions])
  }
}
/** Monday to Friday 9 to 7, Saturday to 5, Sunday closed. Changed later in the panel. */
export const addHours = (sql: Sql) => sql.many(`INSERT INTO working_hours (weekday, closed, open, close) SELECT d, d = 7, '09:00', CASE WHEN d = 6 THEN time '17:00' ELSE time '19:00' END FROM generate_series(1, 7) d`)

export interface FirstOwner { name: string; email: string; mobile: string; company?: string }
/** Returns the temporary password, which is shown once. Refuses if there already is an Owner. */
export async function createOwner(db: Db, o: FirstOwner) {
  if (!o.name?.trim() || !/^\S+@\S+\.\S+$/.test(o.email ?? '') || (o.mobile ?? '').replace(/\D/g, '').length < 10) throw new Error('Give --name "Full name" --email owner@company.com --mobile 9876543210, and --company "Legal name" for a new system.')
  const password = temporaryPassword(), hash = await hashPassword(password)
  await db.tx(async (sql) => {
    await sql.many('SELECT pg_advisory_xact_lock(727003)')
    if (await sql.one(`SELECT 1 FROM employee_roles WHERE role_id = 'owner'`)) throw new Error('There already is an Owner. They can reset access for others in the panel.')
    if (!(await sql.one('SELECT 1 FROM roles LIMIT 1'))) await addRoles(sql)
    if (!(await sql.one('SELECT 1 FROM working_hours LIMIT 1'))) await addHours(sql)
    await sql.many(`INSERT INTO company_settings (legal_name, brand_name, invoice_prefix, credit_note_prefix) VALUES ($1, 'Washinton', 'INV', 'CN') ON CONFLICT DO NOTHING`, [o.company?.trim() || 'Washinton Laundry'])
    const e = (await sql.one<{ id: string; code: string }>('INSERT INTO employees (name, mobile, email, joined_on, password_hash) VALUES ($1, $2, $3, current_date, $4) RETURNING id, code', [o.name.trim(), o.mobile.trim(), o.email.trim(), hash]))!
    await sql.many(`INSERT INTO employee_roles (employee_id, role_id) VALUES ($1, 'owner')`, [e.id])
    await audit(sql, { id: e.id, name: 'System setup' }, 'Employee', 'First Owner created', e.code)
  })
  return password
}
