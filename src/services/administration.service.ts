import type { Banner, City, CityStatus, CompanySettings, Employee, EmployeeStatus, Holiday, Location, PermissionAction, PermissionModule, WorkingDay } from '@/types'
import { API } from './api'
import { rule, save } from './store'

export interface CityInput { name: string; code: string; state: string; status: CityStatus; managerId: string; pins: string; notes: string; hubAddress: string; hubLocality: string; hubPin: string; hubPhone: string }
const parsePins = (v: string) => Array.from(new Set(v.split(/[\s,]+/).filter(Boolean)))

/** A city and its single Hub are created together, so a city can never have zero or two Hubs. */
export function saveCity(input: CityInput, id?: string) {
  const body = { name: input.name, code: input.code, state: input.state, status: input.status, managerId: input.managerId || null, pins: parsePins(input.pins), notes: input.notes, hub: { address: input.hubAddress, locality: input.hubLocality, pin: input.hubPin, phone: input.hubPhone } }
  return id ? save('PUT', `/cities/${id}`, body) : save('POST', '/cities', body)
}
export const setCityStatus = (city: City, status: CityStatus, reason: string) => save('POST', `/cities/${city.id}/status`, { status, reason })

export type LocationInput = Pick<Location, 'name' | 'cityId' | 'status' | 'address' | 'locality' | 'pin' | 'phone'>
export const saveSpoke = (input: LocationInput, id?: string) => (id ? save('PUT', `/spokes/${id}`, input) : save('POST', '/spokes', input))
export const saveHub = (id: string, input: Omit<LocationInput, 'cityId'>) => save('PUT', `/hubs/${id}`, input)

export type EmployeeInput = Pick<Employee, 'name' | 'mobile' | 'email' | 'roles' | 'cityId' | 'locationId' | 'joinedOn'> & { vehicle: string }
/** A new account comes back with a temporary password. It is shown once and cannot be read again. */
export const saveEmployee = (input: EmployeeInput, id?: string) => save<{ employee: { id: string }; temporaryPassword?: string }>(id ? 'PUT' : 'POST', id ? `/employees/${id}` : '/employees', input)
export const setEmployeeStatus = (e: Employee, status: EmployeeStatus, reason: string) => save('POST', `/employees/${e.id}/status`, { status, reason })
export const confirmAccessReview = (e: Employee) => save('POST', `/employees/${e.id}/access-review`)
/** Signs the person out everywhere and gives them a temporary password. With `mfa`, they also set up their authenticator again. */
export const resetAccess = async (e: Employee, mfa: boolean) => (await save<{ temporaryPassword: string }>('POST', `/employees/${e.id}/reset-access`, { mfa })).temporaryPassword
export const setPermission = (roleId: string, module: PermissionModule, action: PermissionAction, on: boolean) => save('POST', `/roles/${roleId}/permissions`, { module, action, on })

export const saveCompany = (patch: Partial<CompanySettings>) => save('PATCH', '/company', patch)
/** Saves the company hours (`placeId` null) or the own hours of one city, Hub or Spoke. */
export async function saveWorkingHours(placeId: string | null, days: WorkingDay[]) {
  for (const d of days) rule(d.closed || (d.open && d.close && d.open < d.close), `${d.day}: closing time must be after opening time.`)
  await save('PUT', placeId ? `/working-hours/${placeId}` : '/working-hours', { days: days.map(({ day, closed, open, close }) => ({ day, closed, open, close })) })
}
/** Drops the own hours of a place, so it follows its city or the company again. */
export const clearWorkingHours = (placeId: string) => save('DELETE', `/working-hours/${placeId}`)
export const saveHoliday = (input: Omit<Holiday, 'id'>, id?: string) => (id ? save('PUT', `/holidays/${id}`, input) : save('POST', '/holidays', input))
export const removeHoliday = (h: Holiday) => save('DELETE', `/holidays/${h.id}`)

export const saveBanner = (input: Omit<Banner, 'id' | 'image'>, id?: string) => save<Banner>(id ? 'PUT' : 'POST', id ? `/banners/${id}` : '/banners', input)
export const removeBanner = (b: Banner) => save('DELETE', `/banners/${b.id}`)
export const orderBanners = (ids: string[]) => save('PUT', '/banners/order', { ids })
export const bannerPicture = { save: (id: string, picture: Blob) => save('POST', `/banners/${id}/picture`, picture), remove: (id: string) => save('DELETE', `/banners/${id}/picture`), url: (image: string) => `${API}/customer/banners/${image}` }
