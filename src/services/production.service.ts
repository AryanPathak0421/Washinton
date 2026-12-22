import { PRODUCTION_STAGES, type CustomStage, type Garment, type Order, type ProductionStage, type Transfer, type WashBatch } from '@/types'
import { addOrderEvent, insertOrder } from './customers.service'
import { audit, currentEmployee, isOwner } from './session'
import { db, newId, nextCode, nowIso, rule } from './store'

const garmentsOf = (orderId: string) => db.all('garments').filter((g) => g.orderId === orderId)
/** Garments held for clarification do not block the approved remainder. */
const eligible = (orderId: string) => garmentsOf(orderId).filter((g) => g.stage !== 'Held')

/* ---------- QR ---------- */
export const approvedQuote = (orderId: string) => db.all('quotations').find((q) => q.orderId === orderId && q.status === 'Approved')
export function issueQr(order: Order) {
  const list = eligible(order.id).filter((g) => !g.code)
  rule(list.length, 'Every approved garment already has a QR label.')
  rule(list.every((g) => g.inspected), 'Hub inspection is not complete for every garment.')
  rule(approvedQuote(order.id), 'The customer has not approved the quotation yet.')
  list.forEach((g) => {
    const n = g.id.split('-').pop()!.padStart(2, '0')
    db.update('garments', g.id, { code: `G-${order.id.slice(1)}-${n}`, qrPrints: 1, stage: 'Sorting', stageSince: nowIso() })
  })
  db.update('orders', order.id, { stage: 'In Production', timeline: [...addOrderEvent(order, 'Garment QR labels issued', `${list.length} labels`, true), { at: nowIso(), title: 'Processing started', by: currentEmployee().name }] })
  db.updateWhere('bags', (b) => b.sourceCode === order.code, { status: 'Emptied' })
  return list.length
}
/** A reprint keeps the same Garment ID. */
export function reprintQr(g: Garment) {
  rule(g.code, 'This garment has no QR label yet.')
  db.update('garments', g.id, { qrPrints: g.qrPrints + 1 })
  audit('Order', 'QR label reprinted', g.code, { cityId: g.cityId })
}

/* ---------- Floor ---------- */
/** A custom section counts as the standard stage it follows. */
const standardStage = (stage: string) => db.all('customStages').find((s) => s.name === stage)?.after ?? stage
export const isFloorStage = (stage: string) => ['Sorting', 'Washing', 'Drying', 'Finishing / Ironing'].includes(standardStage(stage))
/** Sorted garments, including those in a section before washing, that are not in a batch yet. */
export const awaitsBatch = (g: Garment) => standardStage(g.stage) === 'Sorting' && !g.batchId
function syncOrder(orderId: string) {
  const order = db.get('orders', orderId)!
  const list = eligible(orderId)
  if (!list.length || order.closedAt) return
  const stage = list.some((g) => isFloorStage(g.stage)) ? 'In Production' : list.some((g) => g.stage === 'QC') ? 'Quality Control' : list.some((g) => g.stage === 'Folding / Packing') ? 'Packing' : order.stage
  if (stage !== order.stage && !['Ready', 'Out for Delivery'].includes(order.stage)) db.update('orders', orderId, { stage, timeline: addOrderEvent(order, `Moved to ${stage.toLowerCase()}`, '', true) })
}
const NEXT: Partial<Record<ProductionStage, ProductionStage>> = { Drying: 'Finishing / Ironing', 'Finishing / Ironing': 'QC' }
/** Garments that need no wash go straight from sorting to finishing. */
export const nextStage = (g: Garment): ProductionStage | undefined => {
  const stage = standardStage(g.stage)
  return stage === 'Sorting' ? (g.service === 'Steam Iron' ? 'Finishing / Ironing' : undefined) : NEXT[stage as ProductionStage]
}
export function advanceGarments(list: Garment[]) {
  const moving = list.filter(nextStage)
  rule(moving.length, 'Nothing here can move forward.')
  moving.forEach((g) => db.update('garments', g.id, { stage: nextStage(g)!, stageSince: nowIso() }))
  new Set(moving.map((g) => g.orderId)).forEach(syncOrder)
  return moving.length
}

/* ---------- Custom sections ---------- */
export const canEnterSection = (g: Garment, s: CustomStage) => g.stage !== s.name && !g.batchId && standardStage(g.stage) === s.after && (!s.hubId || s.hubId === g.hubId)
export function moveToSection(s: CustomStage, list: Garment[]) {
  rule(list.length && list.every((g) => canEnterSection(g, s)), `Only garments in ${s.after.toLowerCase()} that are not in a batch can move to ${s.name}.`)
  list.forEach((g) => db.update('garments', g.id, { stage: s.name, stageSince: nowIso() }))
}
export function saveSection(input: Omit<CustomStage, 'id'>, id?: string) {
  const name = input.name.trim(), before = db.get('customStages', id), same = (v: string) => v.toLowerCase() === name.toLowerCase()
  rule(name && name.length <= 30, 'Use a name of up to 30 characters.')
  rule(![...PRODUCTION_STAGES, 'Inspection', 'Awaiting Approval', 'Held'].some(same) && !db.all('customStages').some((s) => s.id !== id && same(s.name)), `${name} already exists. Choose another name.`)
  rule(isOwner() || (input.hubId && (!before || before.hubId)), 'Only the Owner can manage a section for every Hub.')
  rule(!before || !input.hubId || db.all('garments').every((g) => g.stage !== before.name || g.hubId === input.hubId), 'Garments from another Hub are in this section. Move them on first.')
  const row = { ...input, name }
  if (before) {
    db.update('customStages', before.id, row)
    if (before.name !== name) db.updateWhere('garments', (g) => g.stage === before.name, { stage: name })
  } else db.insert('customStages', { id: newId(), ...row })
  audit('Configuration', before ? 'Production section updated' : 'Production section created', name, { before: before?.name ?? '', after: `After ${row.after.toLowerCase()}`, cityId: db.get('locations', row.hubId)?.cityId ?? null })
}
export function removeSection(s: CustomStage) {
  rule(isOwner() || s.hubId, 'Only the Owner can manage a section for every Hub.')
  const inside = db.all('garments').filter((g) => g.stage === s.name).length
  rule(!inside, `${s.name} still has ${inside} garment${inside === 1 ? '' : 's'}. Move them on first.`)
  db.remove('customStages', s.id)
  audit('Configuration', 'Production section removed', s.name, { cityId: db.get('locations', s.hubId)?.cityId ?? null })
}

/* ---------- Batches ---------- */
export const weightOf = (ids: string[]) => ids.reduce((s, id) => s + (db.get('garments', id)?.weightKg ?? 0), 0)
/** Care restrictions that must not be mixed with a hotter programme. */
export const incompatible = (g: Garment, programme: string) => g.careRestriction === 'Cold wash only' && !programme.startsWith('Delicate')
export function createBatch(input: { hubId: string; machineId: string; programme: string; garmentIds: string[] }) {
  const hub = db.get('locations', input.hubId)
  rule(hub?.type === 'Hub', 'Batches can only be created at a Hub.')
  rule(input.garmentIds.length, 'Select at least one garment.')
  const list = input.garmentIds.map((id) => db.get('garments', id)!)
  rule(list.every((g) => g.hubId === hub.id && awaitsBatch(g)), 'Only sorted garments at this Hub that are not in another batch can be added.')
  const clash = list.find((g) => incompatible(g, input.programme))
  rule(!clash, `${clash?.code} is marked “${clash?.careRestriction}” and does not suit this programme.`)
  const machine = db.get('machines', input.machineId)
  const kg = weightOf(input.garmentIds)
  if (machine) {
    rule(machine.status !== 'Maintenance', `${machine.name} is under maintenance.`)
    rule(kg <= machine.capacityKg, `Batch weight ${kg.toFixed(1)} kg is above ${machine.name}’s rated ${machine.capacityKg} kg.`)
  }
  const city = db.get('cities', hub.cityId)!
  const id = newId()
  db.insert('batches', { id, code: nextCode('batches', `WB-${city.code}`, 3), hubId: hub.id, cityId: city.id, machineId: machine?.id ?? null, garmentIds: input.garmentIds, programme: input.programme, status: 'Building', createdAt: nowIso(), startedAt: null, completedAt: null })
  input.garmentIds.forEach((g) => db.update('garments', g, { batchId: id }))
}
export function startBatch(b: WashBatch) {
  const machine = db.get('machines', b.machineId)
  rule(!machine || machine.status === 'Available', `${machine?.name} is ${machine?.status.toLowerCase()}.`)
  db.update('batches', b.id, { status: 'Running', startedAt: nowIso() })
  if (machine) db.update('machines', machine.id, { status: 'Running' })
  b.garmentIds.forEach((id) => db.update('garments', id, { stage: 'Washing', stageSince: nowIso() }))
}
export function completeBatch(b: WashBatch) {
  db.update('batches', b.id, { status: 'Completed', completedAt: nowIso() })
  if (b.machineId) db.update('machines', b.machineId, { status: 'Available' })
  b.garmentIds.forEach((id) => db.update('garments', id, { stage: 'Drying', batchId: null, stageSince: nowIso() }))
}
export function cancelBatch(b: WashBatch) {
  rule(b.status === 'Building', 'Only a batch that has not started can be cancelled.')
  b.garmentIds.forEach((id) => db.update('garments', id, { batchId: null }))
  db.remove('batches', b.id)
}

/* ---------- QC and reprocessing ---------- */
export const MAX_QC_ATTEMPTS = 2
export function passQc(g: Garment) {
  rule(g.stage === 'QC' && g.qcStatus !== 'Failed', 'This garment is not waiting for QC.')
  db.update('garments', g.id, { qcStatus: 'Passed', qcAttempts: g.qcAttempts + 1, stage: 'Folding / Packing', stageSince: nowIso() })
  syncOrder(g.orderId)
}
export function failQc(g: Garment, reason: string) {
  rule(reason.trim(), 'Choose what failed.')
  db.update('garments', g.id, { qcStatus: 'Failed', qcAttempts: g.qcAttempts + 1, qcReason: reason })
  return g.qcAttempts + 1 >= MAX_QC_ATTEMPTS
}
/** Same Garment ID goes back to the floor. After two failed attempts the City Manager decides. */
export function reprocess(g: Garment, to: ProductionStage, note: string) {
  const e = currentEmployee()
  rule(g.qcAttempts < MAX_QC_ATTEMPTS || e.roles.includes('City Manager') || e.roles.includes('Owner / Director'), 'Two QC attempts failed. The City Manager must decide the next step.')
  db.update('garments', g.id, { stage: to, qcStatus: 'Pending', qcReason: note || g.qcReason, stageSince: nowIso() })
  syncOrder(g.orderId)
}

/* ---------- Packing ---------- */
export function scanForPacking(orderId: string, code: string) {
  const g = garmentsOf(orderId).find((x) => x.code?.toLowerCase() === code.trim().toLowerCase())
  rule(g, `${code || 'That label'} does not belong to this order.`)
  rule(g.qcStatus === 'Passed', `${g.code} has not passed QC and cannot be packed.`)
  rule(!g.packScanned, `${g.code} is already scanned.`)
  db.update('garments', g.id, { packScanned: true })
}
export function packingState(orderId: string) {
  const list = eligible(orderId)
  const scanned = list.filter((g) => g.packScanned).length
  const qcPassed = list.filter((g) => g.qcStatus === 'Passed').length
  return { total: list.length, scanned, qcPassed, held: garmentsOf(orderId).length - list.length, ok: list.length > 0 && scanned === list.length && qcPassed === list.length }
}
/** Ready is a deliberate staff action once scans, QC and count all reconcile. */
export function markReady(order: Order) {
  const s = packingState(order.id)
  rule(s.ok, `Only ${s.scanned} of ${s.total} garments are scanned. Every garment must be scanned before Ready.`)
  db.updateWhere('garments', (g) => g.orderId === order.id && g.stage !== 'Held', { stage: 'Ready', stageSince: nowIso() })
  db.update('orders', order.id, { stage: 'Ready', timeline: addOrderEvent(order, 'Ready') })
  db.insert('invoices', { id: `i-${order.id}`, code: `INV-${order.id.slice(1)}`, orderId: order.id, customerId: order.customerId, cityId: order.cityId, locationId: order.hubId, kind: 'Retail', status: 'Draft', issuedAt: nowIso(), dueAt: nowIso(), taxable: order.amount, tax: null, paid: order.paid })
  if (order.fulfilment === 'Home Delivery') db.insert('deliveries', { id: `d-${order.id}`, code: `DL-${order.id.slice(1)}`, orderId: order.id, customerId: order.customerId, cityId: order.cityId, hubId: order.hubId, riderId: null, scheduledAt: nowIso(), status: 'To schedule', attempts: [], otpVerified: false, receivedBy: '', deliveredAt: null })
}

/* ---------- Transfers and handover ---------- */
export function createTransfer(input: { kind: 'Spoke → Hub' | 'Hub → Spoke'; locationId: string; riderId: string; orderIds: string[]; scheduledAt: string }) {
  const spoke = db.get('locations', input.locationId)
  rule(spoke?.type === 'Spoke', 'Choose a Spoke.')
  rule(input.orderIds.length, 'Select at least one order.')
  const hub = db.all('locations').find((l) => l.cityId === spoke.cityId && l.type === 'Hub')!
  const orders = input.orderIds.map((id) => db.get('orders', id)!)
  const inbound = input.kind === 'Spoke → Hub'
  db.insert('transfers', { id: newId(), code: nextCode('transfers', 'TR', 3), kind: input.kind, fromId: inbound ? spoke.id : hub.id, toId: inbound ? hub.id : spoke.id, cityId: spoke.cityId, riderId: input.riderId, refs: orders.map((o) => (inbound ? `BAG-${o.id.slice(1)}` : o.code)), orderIds: input.orderIds, expectedBags: orders.reduce((s, o) => s + (inbound ? o.bagCount : 1), 0), receivedBags: null, status: 'Scheduled', scheduledAt: input.scheduledAt, dispatchedAt: null, receivedAt: null, senderAck: null, receiverAck: null, note: '' })
}
/** Sender acknowledges from their own account. Transfers leave with their counted bags. */
export function acknowledgeSender(t: Transfer, employeeId: string, count: number) {
  rule(!t.senderAck, 'The sender has already acknowledged.')
  rule(employeeId, 'Choose who is handing over.')
  rule(count === t.expectedBags, `The expected count is ${t.expectedBags}. Resolve the difference before handing over.`)
  const leaving = t.status === 'Scheduled'
  db.update('transfers', t.id, { senderAck: { employeeId, at: nowIso(), count }, ...(leaving ? { status: 'In transit', dispatchedAt: nowIso() } : {}) })
  if (leaving && t.kind === 'Spoke → Hub') t.orderIds.forEach((id) => { const o = db.get('orders', id)!; db.update('orders', id, { stage: 'In Transit to Hub', timeline: addOrderEvent(o, 'Dispatched to Hub', t.code, true) }) })
  if (leaving) db.updateWhere('bags', (b) => t.refs.includes(b.code), { status: 'In transit' })
}
export const markArrived = (t: Transfer) => db.update('transfers', t.id, { status: 'Arrived' })
/** Counts must match exactly. A mismatch blocks completion; partial receipt is not allowed. */
export function acknowledgeReceiver(t: Transfer, employeeId: string, count: number, note: string) {
  rule(t.senderAck, 'The sender must acknowledge first.')
  rule(employeeId, 'Choose who is receiving.')
  rule(employeeId !== t.senderAck.employeeId, 'Sender and receiver must be two different people.')
  if (count !== t.expectedBags) {
    db.update('transfers', t.id, { status: 'Count mismatch', receivedBags: count, note })
    audit('Order', 'Handover blocked: count mismatch', t.code, { before: `${t.expectedBags} expected`, after: `${count} received`, reason: note, cityId: t.cityId })
    return false
  }
  db.update('transfers', t.id, { status: 'Completed', receivedBags: count, receivedAt: nowIso(), receiverAck: { employeeId, at: nowIso(), count }, note })
  if (t.kind === 'Rider pickup → Hub') {
    const pickup = db.all('pickups').find((p) => p.bagId && t.refs.includes(p.bagId))
    const address = db.get('addresses', pickup?.addressId)
    if (pickup && address) {
      const orderId = insertOrder({ customerId: pickup.customerId, cityId: pickup.cityId, receivingLocationId: pickup.hubId, intake: 'Home Pickup', fulfilment: 'Home Delivery', destinationId: address.id, services: pickup.services, garmentCount: Math.max(1, Math.round((pickup.estWeightKg ?? 1) / 0.5)), bagCount: count, weightKg: pickup.estWeightKg ?? 0, pickupId: pickup.id, locality: address.locality, pin: address.pin })
      db.update('pickups', pickup.id, { status: 'Handed over at Hub', orderId, timeline: [...pickup.timeline, { at: nowIso(), title: 'Handed over at Hub', by: currentEmployee().name }] })
    }
  } else t.orderIds.forEach((id) => {
    const o = db.get('orders', id)!
    db.update('orders', id, t.kind === 'Spoke → Hub' ? { stage: 'Inspection', timeline: addOrderEvent(o, 'Received at Hub', t.code, true) } : { timeline: addOrderEvent(o, 'Received at Spoke for collection', t.code) })
  })
  db.updateWhere('bags', (b) => t.refs.includes(b.code), { status: 'Received at Hub', locationId: t.toId })
  return true
}
