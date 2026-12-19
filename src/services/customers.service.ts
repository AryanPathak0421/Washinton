import type { Address, ApprovalChannel, Customer, CustomerStatus, Enquiry, Fulfilment, Garment, Order, OrderStage, PickupRequest, PickupStatus, Quotation, QuotationLine, TimelineEvent } from '@/types'
import { audit, currentEmployee, isOwner } from './session'
import { db, newId, nextCode, nowIso, rule } from './store'

/* ---------- Coverage ---------- */
export interface Coverage { ok: boolean; message: string }
/** Pickup and home delivery need an active city that covers the PIN code. Hub walk-ins never call this. */
export function checkCoverage(address: Pick<Address, 'cityId' | 'pin'>): Coverage {
  const city = db.get('cities', address.cityId)
  if (!city) return { ok: false, message: 'This address is outside every Washinton city.' }
  if (city.status !== 'Active') return { ok: false, message: `${city.name} is not open for service yet. The address can stay saved.` }
  if (!city.pins.includes(address.pin)) return { ok: false, message: `PIN ${address.pin} is outside ${city.name}’s service coverage.` }
  return { ok: true, message: `Covered by ${city.name} Hub.` }
}
export const hubOf = (cityId: string) => db.all('locations').find((l) => l.cityId === cityId && l.type === 'Hub')!
/** Eligible Spoke with the same PIN, otherwise none: the request falls back to the Hub, never an arbitrary Spoke. */
export const suggestSpoke = (cityId: string, pin: string) => db.all('locations').find((l) => l.cityId === cityId && l.type === 'Spoke' && l.status === 'Active' && l.pin === pin) ?? null

/* ---------- Customers ---------- */
export type CustomerInput = Pick<Customer, 'name' | 'type' | 'mobile' | 'altMobile' | 'email' | 'source' | 'whatsappConsent'> & { b2b?: Customer['b2b'] }
const digits = (v: string) => v.replace(/\D/g, '')
export function saveCustomer(input: CustomerInput, id?: string) {
  const clash = db.all('customers').find((c) => c.id !== id && digits(c.mobile) === digits(input.mobile))
  rule(!clash, `${clash?.name} already uses this mobile number. One profile works across every city.`)
  if (id) { db.update('customers', id, input); audit('Customer', 'Customer updated', input.name); return id }
  const row = db.insert('customers', { id: newId(), code: nextCode('customers', 'CUS'), status: 'Active', flagReason: '', createdAt: nowIso(), prepaidBalance: 0, loyaltyPoints: 0, ...input })
  audit('Customer', 'Customer created', row.code)
  return row.id
}
export function setCustomerStatus(c: Customer, status: CustomerStatus, reason: string) {
  rule(reason.trim(), 'Enter a reason.')
  rule(status !== 'Blacklisted' || isOwner(), 'Blacklisting is company-wide and needs Owner authorisation.')
  rule(!(c.status === 'Blacklisted' && status === 'Active') || isOwner(), 'Only the Owner can reinstate a blacklisted customer.')
  db.update('customers', c.id, { status, flagReason: status === 'Active' ? '' : reason })
  audit('Customer', status === 'Active' ? 'Customer reinstated' : status === 'Blacklisted' ? 'Customer blacklisted' : 'Customer flagged for review', c.code, { before: c.status, after: status, reason })
}
export type AddressInput = Omit<Address, 'id'>
export function saveAddress(input: AddressInput, id?: string) {
  const rowId = id ?? newId()
  const first = !db.all('addresses').some((a) => a.customerId === input.customerId && a.id !== id)
  const isDefault = input.isDefault || first
  if (isDefault) db.updateWhere('addresses', (a) => a.customerId === input.customerId, { isDefault: false })
  if (id) db.update('addresses', id, { ...input, isDefault })
  else db.insert('addresses', { id: rowId, ...input, isDefault })
  return rowId
}
export function removeAddress(a: Address) {
  rule(!a.isDefault, 'Choose another default address first.')
  rule(!db.all('pickups').some((p) => p.addressId === a.id && !p.orderId && !['Cancelled', 'Failed attempt'].includes(p.status)), 'This address has an open pickup request.')
  db.remove('addresses', a.id)
}

/* ---------- Enquiries ---------- */
export type EnquiryInput = Pick<Enquiry, 'name' | 'mobile' | 'email' | 'cityId' | 'locality' | 'pin' | 'services' | 'source' | 'notes'>
export function saveEnquiry(input: EnquiryInput, id?: string) {
  if (id) db.update('enquiries', id, input)
  else db.insert('enquiries', { id: newId(), code: nextCode('enquiries', 'ENQ'), status: 'New', createdAt: nowIso(), nextFollowUpAt: null, followUps: [], ...input })
}
export function addFollowUp(e: Enquiry, note: string, nextAt: string | null, close: boolean) {
  db.update('enquiries', e.id, { status: close ? 'Closed' : 'Follow-up', nextFollowUpAt: close ? null : nextAt, followUps: [{ at: nowIso(), by: currentEmployee().name, note, nextAt }, ...e.followUps] })
}
/** Turns an enquiry into a customer profile. It does not create a pickup request or an order. */
export function convertEnquiry(e: Enquiry) {
  const existing = db.all('customers').find((c) => digits(c.mobile) === digits(e.mobile))
  const id = existing?.id ?? saveCustomer({ name: e.name, type: 'Retail', mobile: e.mobile, altMobile: '', email: e.email, source: 'Customer Care', whatsappConsent: false })
  if (!existing) saveAddress({ customerId: id, label: 'Home', line: 'To be confirmed', locality: e.locality, pin: e.pin, cityId: e.cityId, isDefault: true })
  db.update('enquiries', e.id, { status: 'Converted', nextFollowUpAt: null })
  return id
}

/* ---------- Pickup requests ---------- */
const event = (title: string, note = '', internal = false): TimelineEvent => ({ at: nowIso(), title, by: currentEmployee().name, note, internal })
export interface PickupInput { customerId: string; addressId: string; services: string[]; scheduledAt: string; source: PickupRequest['source'] }
export function createPickup(input: PickupInput) {
  const customer = db.get('customers', input.customerId)
  const address = db.get('addresses', input.addressId)
  rule(customer && address, 'Choose a customer and one of their addresses.')
  rule(customer.status !== 'Blacklisted', 'This customer is blacklisted. New pickup requests stay blocked until the Owner reinstates them.')
  const coverage = checkCoverage(address)
  rule(coverage.ok, coverage.message)
  const city = db.get('cities', address.cityId)!
  const row = db.insert('pickups', { id: newId(), code: nextCode('pickups', `PU-${city.code}`), cityId: city.id, hubId: hubOf(city.id).id, spokeId: suggestSpoke(city.id, address.pin)?.id ?? null, status: 'Requested', createdAt: nowIso(), riderId: null, orderId: null, bagId: null, estWeightKg: null, estAmount: null, failReason: '', timeline: [event('Pickup requested')], ...input })
  return row.id
}
export function assignPickup(p: PickupRequest, riderId: string, scheduledAt: string) {
  rule(['Requested', 'Assigned', 'Failed attempt'].includes(p.status), 'This pickup can no longer be reassigned.')
  const rider = db.get('employees', riderId)
  rule(rider?.status === 'Active' && rider.cityId === p.cityId, 'Choose an active rider from the pickup’s city.')
  db.update('pickups', p.id, { riderId, scheduledAt, status: 'Assigned', failReason: '', timeline: [...p.timeline, event(p.riderId ? 'Rider reassigned' : 'Rider assigned', rider.name)] })
}
export function advancePickup(p: PickupRequest, status: PickupStatus, opts: { reason?: string; weight?: number; estimate?: number; bags?: number } = {}) {
  const patch: Partial<PickupRequest> = { status, timeline: [...p.timeline, event({ 'On the way': 'Rider on the way', 'Picked up': 'Picked up and weighed', 'Failed attempt': 'Attempt failed', Cancelled: 'Pickup cancelled' }[status as string] ?? status, opts.reason)] }
  if (status === 'Failed attempt' || status === 'Cancelled') { rule(opts.reason, 'Choose a reason.'); patch.failReason = opts.reason }
  if (status === 'Picked up') {
    rule(opts.weight && opts.weight > 0, 'Enter the collected weight.')
    const bagId = nextCode('bags', 'BAG')
    Object.assign(patch, { bagId, estWeightKg: opts.weight, estAmount: opts.estimate ?? null })
    db.insert('bags', { id: bagId, code: bagId, customerId: p.customerId, sourceCode: p.code, cityId: p.cityId, locationId: p.hubId, physicalBags: opts.bags ?? 1, weightKg: opts.weight, createdBy: 'Rider', createdAt: nowIso(), status: 'Collected' })
    db.insert('transfers', { id: newId(), code: nextCode('transfers', 'TR', 3), kind: 'Rider pickup → Hub', fromId: p.addressId, toId: p.hubId, cityId: p.cityId, riderId: p.riderId!, refs: [bagId], orderIds: [], expectedBags: opts.bags ?? 1, receivedBags: null, status: 'Arrived', scheduledAt: nowIso(), dispatchedAt: nowIso(), receivedAt: null, senderAck: null, receiverAck: null, note: '' })
  }
  db.update('pickups', p.id, patch)
}

/* ---------- Orders ---------- */
export const PRODUCTION_STARTED: OrderStage[] = ['In Production', 'Quality Control', 'Packing', 'Ready', 'Out for Delivery', 'Delivered']
export const addOrderEvent = (order: Order, title: string, note = '', internal = false) => [...order.timeline, event(title, note, internal)]

interface NewOrder { customerId: string; cityId: string; receivingLocationId: string; intake: Order['intake']; fulfilment: Fulfilment; destinationId: string; services: string[]; garmentCount: number; bagCount: number; weightKg: number; pickupId?: string; locality: string; pin: string; dueAt?: string | null }
/** Order ID series is separate from the Pickup Request ID series. */
export function insertOrder(input: NewOrder) {
  const city = db.get('cities', input.cityId)!
  const hub = hubOf(input.cityId)
  const n = db.all('orders').reduce((m, o) => Math.max(m, Number(o.code.split('-')[2])), 0) + 1
  const atSpoke = input.intake === 'Spoke Walk-in'
  const id = `o${n}`
  db.insert('orders', { ...input, id, code: `WL-${city.code}-${n}`, hubId: hub.id, pickupId: input.pickupId ?? null, stage: atSpoke ? 'Received at Spoke' : 'Inspection', amount: 0, paid: 0, createdAt: nowIso(), dueAt: input.dueAt ?? null, closedAt: null, cancelRequest: '', linkedOrderId: null, timeline: [event(atSpoke ? 'Received at Spoke' : 'Received at Hub')] })
  for (let k = 0; k < input.garmentCount; k++) {
    db.insert('garments', { id: `g-${id}-${k + 1}`, code: null, orderId: id, hubId: hub.id, cityId: city.id, type: 'Unspecified', colour: '', service: input.services[k % input.services.length], weightKg: Math.round((input.weightKg / input.garmentCount) * 100) / 100, stage: 'Inspection', condition: '', careRestriction: '', photoCount: 0, inspected: false, batchId: null, qcStatus: 'Pending', qcAttempts: 0, qcReason: '', packScanned: false, qrPrints: 0, stageSince: nowIso() })
  }
  if (input.intake !== 'Home Pickup') {
    const bag = `BAG-${n}`
    db.insert('bags', { id: bag, code: bag, customerId: input.customerId, sourceCode: `WL-${city.code}-${n}`, cityId: city.id, locationId: input.receivingLocationId, physicalBags: input.bagCount, weightKg: input.weightKg, createdBy: currentEmployee().name, createdAt: nowIso(), status: atSpoke ? 'At Spoke' : 'Received at Hub' })
  }
  return id
}
export interface WalkInInput { customerId: string; locationId: string; services: string[]; garmentCount: number; bagCount: number; weightKg: number; homeDelivery: boolean; addressId: string; dueAt: string | null }
export function registerWalkIn(input: WalkInInput) {
  const location = db.get('locations', input.locationId)
  rule(location?.status === 'Active', 'Choose an active Hub or Spoke.')
  const address = db.get('addresses', input.addressId)
  // Walk-in intake is never blocked by coverage. Only the optional home delivery is checked.
  if (input.homeDelivery) {
    rule(address, 'Choose a delivery address.')
    const coverage = checkCoverage(address)
    rule(coverage.ok, coverage.message)
    rule(address.cityId === location.cityId, 'The delivery address is in a different city. Choose an address in this city.')
  }
  const hub = location.type === 'Hub'
  return insertOrder({ customerId: input.customerId, cityId: location.cityId, receivingLocationId: location.id, intake: hub ? 'Hub Walk-in' : 'Spoke Walk-in', fulfilment: input.homeDelivery ? 'Home Delivery' : hub ? 'Hub Collection' : 'Spoke Collection', destinationId: input.homeDelivery ? input.addressId : location.id, services: input.services, garmentCount: input.garmentCount, bagCount: input.bagCount, weightKg: input.weightKg, locality: address?.locality ?? location.locality, pin: address?.pin ?? location.pin, dueAt: input.dueAt })
}
export function changeFulfilment(order: Order, fulfilment: Fulfilment, destinationId: string, confirmed: boolean) {
  rule(!order.closedAt, 'This order is closed.')
  rule(confirmed, 'Record the customer’s confirmation first.')
  const e = currentEmployee()
  rule(order.stage !== 'Out for Delivery' || isOwner(e) || e.roles.includes('City Manager'), 'The order is already dispatched. A manager must approve this change.')
  if (fulfilment === 'Home Delivery') {
    const address = db.get('addresses', destinationId)
    rule(address, 'Choose a delivery address.')
    const coverage = checkCoverage(address)
    rule(coverage.ok, coverage.message)
    rule(address.cityId === order.cityId, 'The delivery address is in a different city.')
  }
  const destination = fulfilment === 'Hub Collection' ? order.hubId : destinationId
  rule(destination, 'Choose a destination.')
  db.update('orders', order.id, { fulfilment, destinationId: destination, timeline: addOrderEvent(order, 'Fulfilment changed', `${order.fulfilment} to ${fulfilment}`) })
  audit('Order', 'Fulfilment changed', order.code, { before: order.fulfilment, after: fulfilment, reason: 'Customer confirmed', cityId: order.cityId })
}
/** Once any garment is in production the whole order is non-cancellable; the request is still recorded. */
export function requestCancellation(order: Order, reason: string) {
  rule(reason.trim(), 'Enter the customer’s reason.')
  const locked = PRODUCTION_STARTED.includes(order.stage)
  db.update('orders', order.id, locked
    ? { cancelRequest: `${reason} Declined: garments already in production.`, timeline: addOrderEvent(order, 'Cancellation declined', reason) }
    : { cancelRequest: reason, stage: 'Cancelled', closedAt: nowIso(), timeline: addOrderEvent(order, 'Order cancelled', reason) })
  audit('Order', locked ? 'Cancellation declined' : 'Order cancelled', order.code, { reason, cityId: order.cityId })
  return !locked
}

/* ---------- Quotations ---------- */
export function saveQuotation(order: Order, lines: QuotationLine[], changeReason: string) {
  rule(['Inspection', 'Awaiting Approval'].includes(order.stage), 'Quotations are prepared after Hub inspection and before production.')
  rule(db.all('garments').filter((g) => g.orderId === order.id).every((g) => g.inspected), 'Finish inspecting every garment before quoting.')
  const prior = db.all('quotations').filter((q) => q.orderId === order.id)
  db.updateWhere('quotations', (q) => q.orderId === order.id && ['Draft', 'Sent'].includes(q.status), { status: 'Superseded' })
  const version = prior.reduce((m, q) => Math.max(m, q.version), 0) + 1
  const total = lines.reduce((s, l) => s + l.amount, 0)
  const pickup = db.get('pickups', order.pickupId)
  const row = db.insert('quotations', { id: newId(), code: `QT-${order.id.slice(1)}-V${version}`, orderId: order.id, customerId: order.customerId, cityId: order.cityId, version, status: 'Draft', lines, total, riderEstimate: pickup?.estAmount ?? null, changeReason, createdAt: nowIso(), decidedAt: null, channel: null, recordedBy: '' })
  return row.id
}
export function sendQuotation(q: Quotation) {
  rule(q.status === 'Draft', 'Only a draft can be sent.')
  const order = db.get('orders', q.orderId)!
  db.update('quotations', q.id, { status: 'Sent' })
  db.update('orders', order.id, { stage: 'Awaiting Approval', amount: q.total, timeline: addOrderEvent(order, 'Quotation sent', `Version ${q.version}`) })
  db.updateWhere('garments', (g) => g.orderId === order.id && g.stage === 'Inspection', { stage: 'Awaiting Approval', stageSince: nowIso() })
}
/** Approval is recorded against the exact version and the channel used. */
export function decideQuotation(q: Quotation, approved: boolean, channel: ApprovalChannel, note = '') {
  rule(q.status === 'Sent', 'Only the version sent to the customer can be decided.')
  const order = db.get('orders', q.orderId)!
  db.update('quotations', q.id, { status: approved ? 'Approved' : 'Rejected', decidedAt: nowIso(), channel, recordedBy: channel === 'Customer Care (verbal)' ? currentEmployee().name : '' })
  if (approved) db.update('orders', order.id, { amount: q.total, timeline: addOrderEvent(order, 'Quotation approved', `Version ${q.version} via ${channel}`) })
  else {
    db.update('orders', order.id, { stage: 'Returned Unprocessed', closedAt: nowIso(), timeline: addOrderEvent(order, 'Quotation rejected. Garments return unprocessed at Washinton’s cost', note) })
  }
  audit('Order', `Quotation ${approved ? 'approved' : 'rejected'}`, q.code, { after: channel, reason: note, cityId: q.cityId })
}

/* ---------- Inspection ---------- */
export function inspectGarment(g: Garment, patch: Pick<Garment, 'type' | 'colour' | 'service' | 'weightKg' | 'condition' | 'careRestriction' | 'photoCount'>) {
  rule(patch.photoCount > 0, 'Capture at least one condition photo.')
  db.update('garments', g.id, { ...patch, inspected: true })
}
export function holdGarment(g: Garment, reason: string) {
  rule(reason.trim(), 'Enter what needs clarification.')
  rule(!g.code, 'This garment is already in production.')
  db.update('garments', g.id, { stage: 'Held', condition: reason, stageSince: nowIso() })
}
export function releaseHold(g: Garment) {
  const order = db.get('orders', g.orderId)!
  if (order.closedAt) {
    // Approved after closure: a linked supplementary order, never a change to the closed one.
    const id = insertOrder({ customerId: order.customerId, cityId: order.cityId, receivingLocationId: order.hubId, intake: 'Hub Walk-in', fulfilment: order.fulfilment, destinationId: order.destinationId, services: [g.service], garmentCount: 1, bagCount: 1, weightKg: g.weightKg, locality: order.locality, pin: order.pin })
    db.update('orders', id, { linkedOrderId: order.id })
    db.remove('garments', g.id)
    return id
  }
  db.update('garments', g.id, { stage: 'Awaiting Approval', stageSince: nowIso() })
  return null
}
