import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { hashPassword, temporaryPassword } from '../auth/crypto.js'
import { Can, CurrentUser, PERMISSION_ACTIONS, PERMISSION_MODULES, ROLES, isCompanyWide, isOwner, ownerOnly, scopeOf, type Me, type RoleName } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import { phone } from './places.js'

const employee = z.object({
  name: z.string().trim().min(1, 'Required.').max(120), mobile: phone, email: z.email('Enter a valid email.').max(200), roles: z.array(z.enum(ROLES)).min(1, 'Choose at least one role.').transform((v) => [...new Set(v)]),
  cityId: z.string().min(1).nullable(), locationId: z.string().min(1).nullable(), joinedOn: z.iso.date('Enter a date.'), vehicle: z.string().trim().max(60).default(''),
})
const statusChange = z.object({ status: z.enum(['Active', 'Suspended', 'Deactivated']), reason: z.string().trim().min(1, 'Give a reason.').max(500) })
const permission = z.object({ module: z.enum(PERMISSION_MODULES), action: z.enum(PERMISSION_ACTIONS), on: z.boolean() })
type Input = z.infer<typeof employee>
interface Employee { id: string; code: string; name: string; roles: RoleName[]; cityId: string | null; locationId: string | null; status: string; accessReviewed: boolean }

const EMPLOYEE = `SELECT e.id, e.code, e.name, e.mobile, e.email, ARRAY(SELECT r.name FROM employee_roles er JOIN roles r ON r.id = er.role_id WHERE er.employee_id = e.id ORDER BY r.sort) AS roles,
  e.city_id AS "cityId", e.location_id AS "locationId", e.status, e.joined_on AS "joinedOn", e.last_active_at AS "lastActiveAt", e.mfa_secret IS NOT NULL AS "mfaEnabled", e.access_reviewed AS "accessReviewed",
  (SELECT json_build_object('vehicle', d.vehicle, 'onDuty', d.on_duty, 'workStartedAt', d.work_started_at, 'cashInHand', d.cash_in_hand) FROM riders d WHERE d.employee_id = e.id) AS rider FROM employees e`
const SCOPE = '($1::boolean OR (e.city_id = $2 AND ($3::text IS NULL OR e.location_id = $3)))'
/** These accounts reach a whole city or the company, so only the Owner may create or change them. */
const SENIOR: RoleName[] = ['Owner / Director', 'City Manager', 'Customer Care Agent']

@Injectable()
export class EmployeesService {
  constructor(@Inject(Db) private readonly db: Db) {}
  list = (me: Me) => this.db.many(`${EMPLOYEE} WHERE ${SCOPE} ORDER BY e.code`, scopeOf(me))
  async get(me: Me, id: string, sql: Sql = this.db, lock = '') {
    const e = await sql.one<Employee>(`${EMPLOYEE} WHERE ${SCOPE} AND e.id = $4 ${lock}`, [...scopeOf(me), id])
    if (!e) throw new NotFoundException('Employee not found.')
    return e
  }
  /** Loads and locks an employee this person is allowed to change. */
  private async editable(me: Me, id: string, sql: Sql) {
    const e = await this.get(me, id, sql, 'FOR UPDATE OF e')
    if (!isOwner(me) && e.roles.some((r) => SENIOR.includes(r))) throw new ForbiddenException('Only the Owner can change this account.')
    return e
  }

  async save(me: Me, input: Input, id?: string) {
    const roles = input.roles, manager = roles.includes('City Manager'), companyWide = roles.some((r) => r === 'Owner / Director' || r === 'Customer Care Agent')
    if (!isOwner(me) && roles.some((r) => SENIOR.includes(r))) throw new ForbiddenException('Only the Owner can give this role.')
    if (!isCompanyWide(me) && input.cityId !== me.cityId) throw new ForbiddenException('You can only assign employees to your own city.')
    rule(companyWide || input.cityId, 'Assign a city for this role.')
    rule(companyWide || manager || input.locationId, 'Assign a Hub or Spoke for this role.')
    const password = id ? '' : temporaryPassword(), hash = id ? '' : await hashPassword(password)
    const saved = await this.db.tx(async (sql) => {
      // City first, then employee: the same order as when a city is saved, so the two cannot deadlock.
      const city = input.cityId ? await sql.one<{ name: string; managerId: string | null }>('SELECT name, manager_id AS "managerId" FROM cities WHERE id = $1 FOR UPDATE', [input.cityId]) : undefined
      rule(!input.cityId || city, 'Choose a city.')
      const place = input.locationId ? await sql.one<{ type: string }>('SELECT type FROM locations WHERE id = $1 AND city_id = $2', [input.locationId, input.cityId]) : undefined
      rule(!input.locationId || place, 'Choose a Hub or Spoke in that city.')
      rule(!roles.includes('Production Employee') || place?.type !== 'Spoke', 'Production employees work at a Hub. Spokes are collection only.')
      const before = id ? await this.editable(me, id, sql) : undefined
      rule(!before || before.id !== me.id || (isOwner(me) && roles.includes('Owner / Director')), 'You cannot remove your own Owner role.')
      rule(!manager || before?.status !== 'Suspended' && before?.status !== 'Deactivated', 'Reinstate this employee before making them a City Manager.')
      if (manager) {
        rule(input.cityId, 'Assign a city for this role.')
        rule(!city!.managerId || city!.managerId === id, `${city!.name} already has a City Manager.`)
      }
      const managed = before && (await sql.one<{ id: string; name: string; status: string }>('SELECT id, name, status FROM cities WHERE manager_id = $1', [before.id]))
      if (managed && (!manager || managed.id !== input.cityId)) {
        rule(managed.status !== 'Active', `${managed.name} is active and needs a City Manager. Assign another one there first.`)
        await sql.many('UPDATE cities SET manager_id = NULL WHERE id = $1', [managed.id])
      }
      const moved = !!before && (before.cityId !== input.cityId || before.locationId !== input.locationId), v = [input.name, input.mobile, input.email, input.cityId, input.locationId, input.joinedOn]
      const employeeId = before?.id ?? (await sql.one<{ id: string }>('INSERT INTO employees (name, mobile, email, city_id, location_id, joined_on, password_hash) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id', [...v, hash]))!.id
      if (before) await sql.many('UPDATE employees SET name = $1, mobile = $2, email = $3, city_id = $4, location_id = $5, joined_on = $6, access_reviewed = access_reviewed AND NOT $7 WHERE id = $8', [...v, moved, employeeId])
      await sql.many('DELETE FROM employee_roles WHERE employee_id = $1', [employeeId])
      await sql.many('INSERT INTO employee_roles (employee_id, role_id) SELECT $1, id FROM roles WHERE name = ANY($2)', [employeeId, roles])
      if (roles.includes('Rider')) await sql.many('INSERT INTO riders (employee_id, vehicle) VALUES ($1, $2) ON CONFLICT (employee_id) DO UPDATE SET vehicle = EXCLUDED.vehicle', [employeeId, input.vehicle || 'Two-wheeler'])
      else {
        const cash = await sql.one<{ cash: number }>('DELETE FROM riders WHERE employee_id = $1 RETURNING cash_in_hand AS cash', [employeeId])
        rule(!cash?.cash, 'This rider still holds cash. Collect it before removing the Rider role.')
      }
      if (manager) await sql.many('UPDATE cities SET manager_id = $1 WHERE id = $2', [employeeId, input.cityId])
      await audit(sql, me, 'Employee', before ? (moved ? 'Employee transferred' : 'Employee updated') : 'Employee created', input.name, { before: before?.roles.join(', '), after: roles.join(', '), cityId: input.cityId })
      return this.get(me, employeeId, sql)
    })
    return id ? { employee: saved } : { employee: saved, temporaryPassword: password }
  }
  setStatus(me: Me, id: string, status: string, reason: string) {
    return this.db.tx(async (sql) => {
      const e = await this.editable(me, id, sql)
      rule(status === 'Active' || !e.roles.includes('Owner / Director'), 'The Owner account cannot be suspended here.')
      rule(status === 'Active' || e.id !== me.id, 'You cannot suspend your own account.')
      await sql.many('UPDATE employees SET status = $2 WHERE id = $1', [id, status])
      if (status !== 'Active') {
        await sql.many('UPDATE riders SET on_duty = false, work_started_at = NULL WHERE employee_id = $1', [id])
        await this.revoke(sql, id)
      }
      await audit(sql, me, 'Employee', `Employee ${status === 'Active' ? 'reinstated' : status.toLowerCase()}`, e.code, { before: e.status, after: status, reason, cityId: e.cityId })
      return this.get(me, id, sql)
    })
  }
  confirmReview(me: Me, id: string) {
    return this.db.tx(async (sql) => {
      const e = await this.editable(me, id, sql)
      await sql.many('UPDATE employees SET access_reviewed = true WHERE id = $1', [id])
      await audit(sql, me, 'Permission', 'Access reviewed after transfer', e.code, { cityId: e.cityId })
      return this.get(me, id, sql)
    })
  }
  /** Gives a new temporary password and signs the person out everywhere. MFA stays unless `mfa` is true (lost phone). */
  async resetAccess(me: Me, id: string, mfa: boolean) {
    const password = temporaryPassword(), hash = await hashPassword(password)
    await this.db.tx(async (sql) => {
      const e = await this.editable(me, id, sql)
      rule(e.id !== me.id, 'Use Change password for your own account.')
      await sql.many('UPDATE employees SET password_hash = $2, must_change_password = true, mfa_secret = CASE WHEN $3 THEN NULL ELSE mfa_secret END WHERE id = $1', [id, hash, mfa])
      await this.revoke(sql, id)
      await audit(sql, me, 'Security', mfa ? 'Password and MFA reset' : 'Password reset', e.code, { cityId: e.cityId })
    })
    return { temporaryPassword: password }
  }
  private async revoke(sql: Sql, id: string) {
    await sql.many('UPDATE sessions SET revoked_at = now() WHERE employee_id = $1 AND revoked_at IS NULL', [id])
    await sql.many('DELETE FROM mfa_challenges WHERE employee_id = $1', [id])
  }

  async roles() {
    const rows = await this.db.many<{ permissions: Record<string, string[]> }>(`SELECT r.id, r.name AS role, r.responsibility, r.scope, COALESCE((SELECT json_object_agg(m.module, m.actions) FROM (SELECT module, array_agg(action) AS actions FROM role_permissions WHERE role_id = r.id GROUP BY module) m), '{}') AS permissions FROM roles r ORDER BY r.sort`)
    return rows.map((r) => ({ ...r, permissions: Object.fromEntries(PERMISSION_MODULES.map((m) => [m, PERMISSION_ACTIONS.filter((a) => r.permissions[m]?.includes(a))])) }))
  }
  async setPermission(me: Me, roleId: string, { module, action, on }: z.infer<typeof permission>) {
    ownerOnly(me, 'Only the Owner can change what a role may do.')
    rule(roleId !== 'owner', 'The Owner keeps full company-wide authority.')
    await this.db.tx(async (sql) => {
      const role = await sql.one<{ name: string }>('SELECT name FROM roles WHERE id = $1 FOR UPDATE', [roleId])
      if (!role) throw new NotFoundException('Role not found.')
      // Every other action needs view, so they are switched on and off together.
      if (on) await sql.many('INSERT INTO role_permissions (role_id, module, action) SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING', [roleId, module, [...new Set(['view', action])]])
      else await sql.many(`DELETE FROM role_permissions WHERE role_id = $1 AND module = $2 AND ($3 = 'view' OR action = $3)`, [roleId, module, action])
      await audit(sql, me, 'Permission', 'Permission changed', `${role.name}: ${module}`, { before: `${action} ${on ? 'off' : 'on'}`, after: `${action} ${on ? 'on' : 'off'}` })
    })
    return (await this.roles()).find((r) => (r as unknown as { id: string }).id === roleId)
  }
}

const reset = z.object({ mfa: z.boolean().default(false) })
@Controller()
export class EmployeesController {
  constructor(@Inject(EmployeesService) private readonly employees: EmployeesService) {}
  @Can('Employees', 'view') @Get('employees')
  list(@CurrentUser() me: Me) { return this.employees.list(me) }
  @Can('Employees', 'view') @Get('employees/:id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.employees.get(me, id) }
  @Can('Employees', 'create') @Post('employees')
  create(@CurrentUser() me: Me, @Body(new Valid(employee)) b: Input) { return this.employees.save(me, b) }
  @Can('Employees', 'edit') @Put('employees/:id')
  update(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(employee)) b: Input) { return this.employees.save(me, b, id) }
  @Can('Employees', 'edit') @Post('employees/:id/status') @HttpCode(200)
  status(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(statusChange)) b: z.infer<typeof statusChange>) { return this.employees.setStatus(me, id, b.status, b.reason) }
  @Can('Employees', 'edit') @Post('employees/:id/access-review') @HttpCode(200)
  review(@CurrentUser() me: Me, @Param('id') id: string) { return this.employees.confirmReview(me, id) }
  @Can('Employees', 'edit') @Post('employees/:id/reset-access') @HttpCode(200)
  reset(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reset)) b: z.infer<typeof reset>) { return this.employees.resetAccess(me, id, b.mfa) }
  @Can('Roles & permissions', 'view') @Get('roles')
  roles() { return this.employees.roles() }
  @Can('Roles & permissions', 'edit') @Post('roles/:id/permissions') @HttpCode(200)
  permission(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(permission)) b: z.infer<typeof permission>) { return this.employees.setPermission(me, id, b) }
}
