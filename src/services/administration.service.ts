import type { City, CityStatus, CompanySettings, Employee, EmployeeStatus, Holiday, Location, PermissionAction, PermissionModule, RoleName, WorkingDay } from '@/types'
import { audit } from './session'
import { db, newId, nextCode, nowIso, rule } from './store'

export interface CityInput { name: string; code: string; state: string; status: CityStatus; managerId: string; pins: string; notes: string; hubAddress: string; hubLocality: string; hubPin: string; hubPhone: string }

const parsePins = (v: string) => Array.from(new Set(v.split(/[\s,]+/).filter(Boolean)))

/** A city and its single Hub are created together, so a city can never have zero or two Hubs. */
export function saveCity(input: CityInput, id?: string) {
  const others = db.all('cities').filter((c) => c.id !== id)
  rule(!others.some((c) => c.name.toLowerCase() === input.name.toLowerCase()), `${input.name} already exists.`)
  rule(!others.some((c) => c.code === input.code), `City code ${input.code} is already in use.`)
  rule(!input.managerId || !others.some((c) => c.managerId === input.managerId), 'That City Manager already manages another city.')
  rule(input.status !== 'Active' || input.managerId, 'Assign a City Manager before making the city active.')
  const row = { name: input.name, code: input.code, state: input.state, status: input.status, managerId: input.managerId || null, pins: parsePins(input.pins), notes: input.notes }
  const hub = { name: `${input.name} Hub`, address: input.hubAddress, locality: input.hubLocality, pin: input.hubPin, phone: input.hubPhone }
  if (id) {
    const before = db.get('cities', id)!
    db.update('cities', id, { ...row, launchDate: before.launchDate ?? (row.status === 'Active' ? nowIso().slice(0, 10) : null) })
    db.updateWhere('locations', (l) => l.cityId === id && l.type === 'Hub', hub)
    audit('Location', 'City updated', row.name, { before: before.status, after: row.status, cityId: id })
    return id
  }
  const cityId = newId()
  db.insert('cities', { id: cityId, launchDate: row.status === 'Active' ? nowIso().slice(0, 10) : null, ...row })
  db.insert('locations', { id: newId(), code: `${row.code}-H`, type: 'Hub', cityId, status: row.status, openedOn: null, ...hub })
  audit('Location', 'City created with its Hub', row.name, { after: row.status, cityId })
  return cityId
}

export function setCityStatus(city: City, status: CityStatus, reason: string) {
  rule(status !== 'Active' || city.managerId, 'Assign a City Manager before making the city active.')
  db.update('cities', city.id, { status, launchDate: city.launchDate ?? (status === 'Active' ? nowIso().slice(0, 10) : null) })
  db.updateWhere('locations', (l) => l.cityId === city.id && l.type === 'Hub', { status })
  audit('Location', 'City status changed', city.name, { before: city.status, after: status, reason, cityId: city.id })
}

export type LocationInput = Pick<Location, 'name' | 'cityId' | 'status' | 'address' | 'locality' | 'pin' | 'phone'>
export function saveSpoke(input: LocationInput, id?: string) {
  const city = db.get('cities', input.cityId)
  rule(city, 'Choose a city.')
  rule(input.status !== 'Active' || city.status === 'Active', `${city.name} is not active yet, so its Spokes cannot be opened.`)
  if (id) db.update('locations', id, input)
  else {
    const n = db.all('locations').filter((l) => l.cityId === city.id && l.type === 'Spoke').length + 1
    db.insert('locations', { id: newId(), code: `${city.code}-S${n}`, type: 'Spoke', openedOn: input.status === 'Active' ? nowIso().slice(0, 10) : null, ...input })
  }
  audit('Location', id ? 'Spoke updated' : 'Spoke created', input.name, { after: input.status, cityId: city.id })
}
export function saveHub(id: string, input: Omit<LocationInput, 'cityId'>) {
  const hub = db.get('locations', id)!
  db.update('locations', id, input)
  audit('Location', 'Hub updated', input.name, { before: hub.status, after: input.status, cityId: hub.cityId })
}

export type EmployeeInput = Pick<Employee, 'name' | 'mobile' | 'email' | 'roles' | 'cityId' | 'locationId' | 'joinedOn'> & { vehicle: string }
export function saveEmployee({ vehicle, ...input }: EmployeeInput, id?: string) {
  const before = db.get('employees', id)
  rule(!db.all('employees').some((e) => e.id !== id && e.email.toLowerCase() === input.email.toLowerCase()), 'Each employee needs an individual account. This email is already in use.')
  const companyWide = input.roles.some((r) => r === 'Owner / Director' || r === 'Customer Care Agent')
  rule(companyWide || input.cityId, 'Assign a city for this role.')
  rule(companyWide || input.roles.includes('City Manager') || input.locationId, 'Assign a Hub or Spoke for this role.')
  const location = db.get('locations', input.locationId)
  rule(!input.roles.includes('Production Employee') || !location || location.type === 'Hub', 'Production employees work at a Hub. Spokes are collection only.')
  if (input.roles.includes('City Manager')) {
    const city = db.get('cities', input.cityId)!
    rule(!city.managerId || city.managerId === id, `${city.name} already has a City Manager.`)
  }
  const rider = input.roles.includes('Rider') ? { onDuty: false, workStartedAt: null, cashInHand: 0, ...before?.rider, vehicle: vehicle || 'Two-wheeler' } : undefined
  const moved = !!before && (before.cityId !== input.cityId || before.locationId !== input.locationId)
  const employeeId = id ?? newId()
  if (before) db.update('employees', before.id, { ...input, rider, accessReviewed: moved ? false : before.accessReviewed })
  else db.insert('employees', { id: employeeId, code: nextCode('employees', 'EMP', 3), status: 'Active', lastActiveAt: null, mfaEnabled: false, accessReviewed: true, ...input, rider })
  if (input.roles.includes('City Manager')) db.update('cities', input.cityId!, { managerId: employeeId })
  if (before?.roles.includes('City Manager') && (moved || !input.roles.includes('City Manager'))) db.updateWhere('cities', (c) => c.managerId === before.id && (c.id !== input.cityId || !input.roles.includes('City Manager')), { managerId: null })
  audit('Employee', before ? (moved ? 'Employee transferred' : 'Employee updated') : 'Employee created', input.name, { after: input.roles.join(', '), cityId: input.cityId })
  return { id: employeeId, moved }
}

export function setEmployeeStatus(e: Employee, status: EmployeeStatus, reason: string) {
  rule(!e.roles.includes('Owner / Director') || status === 'Active', 'The Owner account cannot be suspended here.')
  db.update('employees', e.id, { status, ...(e.rider && status !== 'Active' ? { rider: { ...e.rider, onDuty: false, workStartedAt: null } } : {}) })
  if (status !== 'Active') db.updateWhere('sessions', (s) => s.employeeId === e.id, { status: 'Revoked' })
  audit('Employee', `Employee ${status === 'Active' ? 'reinstated' : status.toLowerCase()}`, e.code, { before: e.status, after: status, reason, cityId: e.cityId })
}
export function confirmAccessReview(e: Employee) {
  db.update('employees', e.id, { accessReviewed: true })
  audit('Permission', 'Access reviewed after transfer', e.code, { cityId: e.cityId })
}

export function setPermission(role: RoleName, module: PermissionModule, action: PermissionAction, on: boolean) {
  rule(role !== 'Owner / Director', 'The Owner keeps full company-wide authority.')
  const policy = db.all('rolePolicies').find((p) => p.role === role)!
  const current = new Set(policy.permissions[module])
  if (on) { current.add(action); current.add('view') } else if (action === 'view') current.clear()
  else current.delete(action)
  db.update('rolePolicies', policy.id, { permissions: { ...policy.permissions, [module]: [...current] } })
  audit('Permission', 'Permission changed', `${role}: ${module}`, { before: `${action} ${on ? 'off' : 'on'}`, after: `${action} ${on ? 'on' : 'off'}` })
}

export function saveCompany(patch: Partial<CompanySettings>, what: string) {
  db.update('company', 'company', patch)
  audit('Configuration', `${what} updated`, 'Company settings')
}
const placeOf = (id: string) => db.get('cities', id) ?? db.get('locations', id)
const cityIdOf = (id: string) => db.get('locations', id)?.cityId ?? id
/** Saves the company hours (`placeId` null) or the own hours of one city, Hub or Spoke. */
export function saveWorkingHours(placeId: string | null, days: WorkingDay[]) {
  for (const d of days) rule(d.closed || (d.open && d.close && d.open < d.close), `${d.day}: closing time must be after opening time.`)
  if (!placeId) {
    days.forEach((d) => db.update('workingDays', d.id, d))
    audit('Configuration', 'Working hours updated', 'Company hours')
    return
  }
  const had = db.get('placeHours', placeId)
  if (had) db.update('placeHours', placeId, { days })
  else db.insert('placeHours', { id: placeId, days })
  audit('Configuration', 'Working hours updated', placeOf(placeId)!.name, { before: had ? 'Own hours' : 'Inherited', after: 'Own hours', cityId: cityIdOf(placeId) })
}
/** Drops the own hours of a place, so it follows its city or the company again. */
export function clearWorkingHours(placeId: string) {
  db.remove('placeHours', placeId)
  audit('Configuration', 'Working hours reset', placeOf(placeId)!.name, { before: 'Own hours', after: 'Inherited', cityId: cityIdOf(placeId) })
}
export function saveHoliday(input: Omit<Holiday, 'id'>, id?: string) {
  rule(input.kind !== 'Emergency closure' || (input.placeId && input.reason), 'An emergency closure needs a city, Hub or Spoke, and a reason.')
  if (id) db.update('holidays', id, input)
  else db.insert('holidays', { id: newId(), ...input })
  audit('Configuration', `${input.kind} saved`, input.name, { reason: input.reason, after: `${input.date}, ${input.placeId ? placeOf(input.placeId)!.name : 'every location'}`, cityId: input.placeId && cityIdOf(input.placeId) })
}
export function removeHoliday(h: Holiday) {
  db.remove('holidays', h.id)
  audit('Configuration', `${h.kind} removed`, h.name, { before: h.date, cityId: h.placeId && cityIdOf(h.placeId) })
}
