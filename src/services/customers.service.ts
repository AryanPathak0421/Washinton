import type { Address, ApprovalChannel, Complaint, Customer, CustomerStatus, Enquiry, Fulfilment, Garment, Order, OrderStage, PickupRequest, Quotation, QuotationLine } from '@/types'
import { call } from './api'
import { db, rule, save, saveOnce } from './store'

type Saved = { id: string }

/* ---------- Coverage ---------- */
export interface Coverage { ok: boolean; message: string }
/** Pickup and home delivery need an active city that covers the PIN code. Hub walk-ins never call this. */
export function checkCoverage(address: Pick<Address, 'cityId' | 'pin'>): Coverage {
  const city = db.get('cities', address.cityId)
  if (!city) return { ok: false, message: 'This address is outside the cities you can see.' }
  if (city.status !== 'Active') return { ok: false, message: `${city.name} is not open for service yet. The address can stay saved.` }
  if (!city.pins.includes(address.pin)) return { ok: false, message: `PIN ${address.pin} is outside ${city.name}’s service coverage.` }
  return { ok: true, message: `Covered by ${city.name} Hub.` }
}
export const hubOf = (cityId: string) => db.all('locations').find((l) => l.cityId === cityId && l.type === 'Hub')!
/** Eligible Spoke with the same PIN, otherwise none: the request falls back to the Hub, never an arbitrary Spoke. */
export const suggestSpoke = (cityId: string, pin: string) => db.all('locations').find((l) => l.cityId === cityId && l.type === 'Spoke' && l.status === 'Active' && l.pin === pin) ?? null

/* ---------- Customers ---------- */
export type CustomerInput = Pick<Customer, 'name' | 'type' | 'mobile' | 'altMobile' | 'email' | 'source' | 'whatsappConsent'> & { b2b?: { gstin: string; contactPerson: string } }
export const saveCustomer = async (input: CustomerInput, id?: string) => (await (id ? save<Saved>('PUT', `/customers/${id}`, input) : save<Saved>('POST', '/customers', input))).id
export const setCustomerStatus = (c: Customer, status: CustomerStatus, reason: string) => save('POST', `/customers/${c.id}/status`, { status, reason })
export const saveCreditTerms = (customerId: string, terms: { creditLimit: number; paymentTermsDays: number; billingCycle: string }) => save('PUT', `/customers/${customerId}/credit-terms`, terms)
export type AddressInput = Omit<Address, 'id' | 'removed' | 'lat' | 'lng'> & { lat?: number | null; lng?: number | null }
export const saveAddress = ({ customerId, lat, lng, ...rest }: AddressInput, id?: string, input = { ...rest, ...(lat != null && lng != null && { lat, lng }) }) => (id ? save('PUT', `/customers/${customerId}/addresses/${id}`, input) : save('POST', `/customers/${customerId}/addresses`, input))
export const removeAddress = (a: Address) => save('DELETE', `/customers/${a.customerId}/addresses/${a.id}`)

/* ---------- Enquiries ---------- */
export type EnquiryInput = Pick<Enquiry, 'name' | 'mobile' | 'email' | 'cityId' | 'locality' | 'pin' | 'services' | 'source' | 'notes'>
export const saveEnquiry = (input: EnquiryInput, id?: string) => (id ? save('PUT', `/enquiries/${id}`, input) : save('POST', '/enquiries', input))
export const addFollowUp = (e: Enquiry, note: string, nextAt: string | null, close: boolean) => save('POST', `/enquiries/${e.id}/follow-ups`, { note, nextAt, close })
/** Turns an enquiry into a customer profile. It does not create a pickup request or an order. */
export const convertEnquiry = async (e: Enquiry) => (await save<{ customerId: string }>('POST', `/enquiries/${e.id}/convert`)).customerId

/* ---------- Complaints ---------- */
export const replyToComplaint = (c: Complaint, text: string, action: string) => save('POST', `/complaints/${c.id}/reply`, { text, action })

/* ---------- Pickup requests ---------- */
export interface PickupInput { customerId: string; addressId: string; services: string[]; scheduledAt: string; source: PickupRequest['source'] }
export const createPickup = async (input: PickupInput) => (await saveOnce<Saved>('/pickups', input)).id
export const assignPickup = (p: PickupRequest, riderId: string, scheduledAt: string) => save('POST', `/pickups/${p.id}/assign`, { riderId, scheduledAt })
export const startPickup = (p: PickupRequest) => save('POST', `/pickups/${p.id}/start`)
export const collectPickup = (p: PickupRequest, input: { weightKg: number; bags: number; estimate: number | null }) => save('POST', `/pickups/${p.id}/collect`, input)
export const failPickup = (p: PickupRequest, reason: string) => save('POST', `/pickups/${p.id}/fail`, { reason })
export const cancelPickup = (p: PickupRequest, reason: string) => save('POST', `/pickups/${p.id}/cancel`, { reason })

/* ---------- Orders ---------- */
export const PRODUCTION_STARTED: OrderStage[] = ['In Production', 'Quality Control', 'Packing', 'Ready', 'Out for Delivery', 'Delivered']
export interface WalkInInput { customerId: string; locationId: string; services: string[]; garmentCount: number; bagCount: number; weightKg: number; homeDelivery: boolean; addressId: string; dueAt: string | null }
export async function registerWalkIn({ homeDelivery, addressId, ...input }: WalkInInput) {
  rule(!homeDelivery || addressId, 'Choose a delivery address.')
  return (await saveOnce<Saved>('/orders/walk-in', { ...input, deliveryAddressId: homeDelivery ? addressId : null })).id
}
export async function changeFulfilment(order: Order, fulfilment: Fulfilment, destinationId: string, confirmed: boolean) {
  rule(confirmed, 'Record the customer’s confirmation first.')
  await save('POST', `/orders/${order.id}/fulfilment`, { fulfilment, destinationId: fulfilment === 'Hub Collection' ? null : destinationId, customerConfirmed: true })
}
/** Once any garment is in production the whole order is non-cancellable; the request is still recorded. */
export const requestCancellation = async (order: Order, reason: string) => (await save<{ cancelled: boolean }>('POST', `/orders/${order.id}/cancel`, { reason })).cancelled

/* ---------- Quotations ---------- */
export const saveQuotation = async (order: Order, lines: QuotationLine[], changeReason: string) => (await save<Saved>('POST', '/quotations', { orderId: order.id, lines, changeReason })).id
export const sendQuotation = (id: string) => save('POST', `/quotations/${id}/send`)
/** Approval is recorded against the exact version and the channel used. */
export const decideQuotation = (q: Quotation, approved: boolean, channel: ApprovalChannel, note = '') => save('POST', `/quotations/${q.id}/decide`, { approved, channel, note })

/* ---------- Inspection ---------- */
export const setGarmentCount = (order: Order, garmentCount: number) => save('PUT', `/orders/${order.id}/garment-count`, { garmentCount })
const sent = new WeakSet<Blob>()
/** Photos go first, because the server accepts an inspection only with a photo. A photo already sent is not sent twice. */
export async function inspectGarment(g: Garment, input: Pick<Garment, 'type' | 'colour' | 'service' | 'weightKg' | 'condition' | 'careRestriction'>, photos: Blob[]) {
  rule(g.photos.length + photos.length > 0, 'Capture at least one condition photo.')
  for (const p of photos) if (!sent.has(p)) { await call('POST', `/garments/${g.id}/photos`, p); sent.add(p) }
  await save('POST', `/garments/${g.id}/inspect`, input)
}
export const holdGarment = (g: Garment, reason: string) => save('POST', `/garments/${g.id}/hold`, { reason })
/** If the order closed meanwhile, the garment goes on in a linked order. Returns that order's id. */
export const releaseHold = async (g: Garment) => (await save<{ linkedOrderId: string | null }>('POST', `/garments/${g.id}/release`)).linkedOrderId
