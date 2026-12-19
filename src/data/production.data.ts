import type { Bag, Garment, GarmentStage, Machine, Transfer, WashBatch } from '@/types'
import { GARMENT_TYPES, orders, pickups, quotations } from './customers.data'
import { createRandom, dateOnly, daysAgo, hoursAgo, hoursAhead, pad, shift } from './seed-utils'

const r = createRandom(77)
const COLOURS = ['White', 'Navy', 'Maroon', 'Beige', 'Black', 'Sky blue', 'Green', 'Grey']
const FLOOR: GarmentStage[] = ['Sorting', 'Washing', 'Washing', 'Drying', 'Finishing / Ironing']
/** Garment-level records are seeded for open orders and the latest closed ones. */
const WITH_GARMENTS = 57

type MachineSeed = [string, string, string, Machine['type'], string, number, Machine['status']]
const machineSeeds: MachineSeed[] = [
  ['m1', 'KOC-W1', 'Washer 1', 'Washer', 'koc', 25, 'Available'], ['m2', 'KOC-W2', 'Washer 2', 'Washer', 'koc', 15, 'Available'], ['m3', 'KOC-D1', 'Dryer 1', 'Dryer', 'koc', 25, 'Running'],
  ['m4', 'KOC-DC1', 'Dry-clean unit 1', 'Dry-clean unit', 'koc', 12, 'Available'], ['m5', 'KOC-I1', 'Iron station 1', 'Iron station', 'koc', 10, 'Running'],
  ['m6', 'TVM-W1', 'Washer 1', 'Washer', 'tvm', 18, 'Available'], ['m7', 'TVM-D1', 'Dryer 1', 'Dryer', 'tvm', 18, 'Available'], ['m8', 'TVM-W2', 'Washer 2', 'Washer', 'tvm', 12, 'Maintenance'],
  ['m9', 'KOZ-W1', 'Washer 1', 'Washer', 'koz', 15, 'Available'], ['m10', 'KOZ-D1', 'Dryer 1', 'Dryer', 'koz', 15, 'Available'],
]
export const machines: Machine[] = machineSeeds.map(([id, code, name, type, cityId, capacityKg, status], i) => ({ id, code, name, type, cityId, hubId: `${cityId}-hub`, capacityKg, status, lastServiceOn: dateOnly(daysAgo(12 + i * 6)) }))

export const garments: Garment[] = []
/** Cycles floor stages per city so every Hub has work at each stage. */
const floorTurn: Record<string, number> = {}
orders.slice(0, WITH_GARMENTS).forEach((o, oi) => {
  const turn = o.stage === 'In Production' ? (floorTurn[o.cityId] = (floorTurn[o.cityId] ?? -1) + 1) : 0
  // Garment records follow the quoted lines so counts, types and services agree.
  const quoted = (quotations.find((q) => q.orderId === o.id)?.lines ?? []).flatMap((l) => Array.from({ length: l.qty }, () => l))
  for (let k = 0; k < o.garmentCount; k++) {
    let stage: GarmentStage
    switch (o.stage) {
      case 'Received at Spoke': case 'In Transit to Hub': case 'Inspection': stage = 'Inspection'; break
      case 'Awaiting Approval': case 'Returned Unprocessed': stage = 'Awaiting Approval'; break
      case 'In Production': stage = oi % 5 === 2 && k === 0 ? 'Held' : FLOOR[turn % FLOOR.length]; break
      case 'Quality Control': stage = 'QC'; break
      case 'Packing': stage = 'Folding / Packing'; break
      default: stage = 'Ready'
    }
    const coded = !['Inspection', 'Awaiting Approval', 'Held'].includes(stage)
    const failed = stage === 'QC' && k === 0 && oi % 2 === 0
    const passed = stage === 'Folding / Packing' || stage === 'Ready'
    garments.push({
      id: `g-${o.id}-${k + 1}`, code: coded ? `G-${o.id.slice(1)}-${pad(k + 1, 2)}` : null, orderId: o.id, hubId: o.hubId, cityId: o.cityId, type: quoted[k]?.garment ?? GARMENT_TYPES[(oi + k * 2) % GARMENT_TYPES.length], colour: r.pick(COLOURS),
      service: quoted[k]?.service ?? o.services[k % o.services.length], weightKg: Math.round((o.weightKg / o.garmentCount) * 100) / 100, stage,
      condition: stage === 'Held' ? 'Torn seam. Customer clarification needed.' : k % 6 === 3 ? 'Light stain on cuff' : 'No visible damage', careRestriction: k % 5 === 1 ? 'Cold wash only' : k % 7 === 4 ? 'Do not tumble dry' : '',
      photoCount: stage === 'Inspection' ? k % 2 : 2, inspected: stage !== 'Inspection' || (o.stage === 'Inspection' && k % 2 === 0), batchId: null,
      qcStatus: failed ? 'Failed' : passed ? 'Passed' : 'Pending', qcAttempts: failed ? (oi % 4 === 0 ? 2 : 1) : passed ? 1 : 0, qcReason: failed ? 'Stain still visible' : '',
      packScanned: stage === 'Ready' || (stage === 'Folding / Packing' && k < 2), qrPrints: coded ? 1 : 0, stageSince: hoursAgo(1 + ((oi * 3 + k) % 14)),
    })
  }
})

export const batches: WashBatch[] = []
for (const cityId of ['koc', 'tvm', 'koz']) {
  const inCity = garments.filter((g) => g.cityId === cityId)
  const washer = machines.find((m) => m.cityId === cityId && m.type === 'Washer')!
  const picked: string[] = []
  let kg = 0
  for (const g of inCity.filter((x) => x.stage === 'Washing')) {
    if (kg + g.weightKg > washer.capacityKg) continue
    kg += g.weightKg
    g.batchId = `wb-${cityId}`
    picked.push(g.id)
  }
  if (picked.length) {
    batches.push({ id: `wb-${cityId}`, code: `WB-${cityId.toUpperCase()}-118`, hubId: `${cityId}-hub`, cityId, machineId: washer.id, garmentIds: picked, programme: 'Normal 40°', status: 'Running', createdAt: hoursAgo(1.4), startedAt: hoursAgo(0.7), completedAt: null })
    washer.status = 'Running'
  }
  const done = inCity.filter((g) => ['Drying', 'Finishing / Ironing', 'QC'].includes(g.stage)).slice(0, 14)
  if (done.length) batches.push({ id: `wb-${cityId}-old`, code: `WB-${cityId.toUpperCase()}-117`, hubId: `${cityId}-hub`, cityId, machineId: washer.id, garmentIds: done.map((g) => g.id), programme: 'Delicate 30°', status: 'Completed', createdAt: hoursAgo(9), startedAt: hoursAgo(8), completedAt: hoursAgo(7) })
}

export const bags: Bag[] = [
  ...pickups.filter((p) => p.status === 'Picked up').map((p): Bag => ({ id: p.bagId!, code: p.bagId!, customerId: p.customerId, sourceCode: p.code, cityId: p.cityId, locationId: p.hubId, physicalBags: 2, weightKg: p.estWeightKg!, createdBy: 'Rider', createdAt: p.scheduledAt, status: 'Collected' })),
  ...orders.slice(0, WITH_GARMENTS).map((o): Bag => ({
    id: `BAG-${o.id.slice(1)}`, code: `BAG-${o.id.slice(1)}`, customerId: o.customerId, sourceCode: o.code, cityId: o.cityId, locationId: o.stage === 'Received at Spoke' ? o.receivingLocationId : o.hubId, physicalBags: o.bagCount, weightKg: o.weightKg, createdBy: o.intake === 'Home Pickup' ? 'Rider' : 'Store desk', createdAt: o.createdAt,
    status: o.stage === 'Received at Spoke' ? 'At Spoke' : o.stage === 'In Transit to Hub' ? 'In transit' : o.stage === 'Inspection' ? 'Received at Hub' : 'Emptied',
  })),
]

const RIDER: Record<string, string> = { koc: 'e12', tvm: 'e13', koz: 'e14' }
const DESK: Record<string, string> = { 'koc-hub': 'e5', 'koc-s1': 'e6', 'koc-s2': 'e7', 'tvm-hub': 'e15', 'tvm-s1': 'e17', 'koz-hub': 'e19' }
export const transfers: Transfer[] = []
let seq = 340
const addTransfer = (row: Omit<Transfer, 'id' | 'code'>) => { transfers.push({ id: `t${seq}`, code: `TR-${seq}`, ...row }); seq-- }

orders.filter((o) => o.stage === 'In Transit to Hub').forEach((o, i) => {
  const at = hoursAgo(1.5 + i)
  addTransfer({ kind: 'Spoke → Hub', fromId: o.receivingLocationId, toId: o.hubId, cityId: o.cityId, riderId: RIDER[o.cityId], refs: [`BAG-${o.id.slice(1)}`], orderIds: [o.id], expectedBags: o.bagCount, receivedBags: null, status: i ? 'Arrived' : 'In transit', scheduledAt: at, dispatchedAt: at, receivedAt: null, senderAck: { employeeId: DESK[o.receivingLocationId], at, count: o.bagCount }, receiverAck: null, note: '' })
})
pickups.filter((p) => p.status === 'Picked up').forEach((p) => {
  addTransfer({ kind: 'Rider pickup → Hub', fromId: p.addressId, toId: p.hubId, cityId: p.cityId, riderId: p.riderId!, refs: [p.bagId!], orderIds: [], expectedBags: 2, receivedBags: null, status: 'Arrived', scheduledAt: p.scheduledAt, dispatchedAt: p.scheduledAt, receivedAt: null, senderAck: null, receiverAck: null, note: '' })
})
orders.filter((o) => o.stage === 'Ready' && o.fulfilment === 'Spoke Collection').forEach((o) => {
  addTransfer({ kind: 'Hub → Spoke', fromId: o.hubId, toId: o.destinationId, cityId: o.cityId, riderId: RIDER[o.cityId], refs: [o.code], orderIds: [o.id], expectedBags: 1, receivedBags: null, status: 'Scheduled', scheduledAt: hoursAhead(2), dispatchedAt: null, receivedAt: null, senderAck: null, receiverAck: null, note: '' })
})
orders.filter((o) => o.intake === 'Spoke Walk-in' && !['Received at Spoke', 'In Transit to Hub'].includes(o.stage)).slice(0, 14).forEach((o) => {
  const out = shift(o.createdAt, 2), back = shift(o.createdAt, 3.2)
  addTransfer({ kind: 'Spoke → Hub', fromId: o.receivingLocationId, toId: o.hubId, cityId: o.cityId, riderId: RIDER[o.cityId], refs: [`BAG-${o.id.slice(1)}`], orderIds: [o.id], expectedBags: o.bagCount, receivedBags: o.bagCount, status: 'Completed', scheduledAt: out, dispatchedAt: out, receivedAt: back, senderAck: { employeeId: DESK[o.receivingLocationId], at: out, count: o.bagCount }, receiverAck: { employeeId: DESK[o.hubId], at: back, count: o.bagCount }, note: '' })
})
