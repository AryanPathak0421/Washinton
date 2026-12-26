import type { CustomStage, Garment, Machine, Order, ProductionStage, Transfer, WashBatch } from '@/types'
import { groupBy } from '@/utils/metrics'
import { db, rule, save, saveOnce } from './store'

const garmentsOf = (orderId: string) => db.all('garments').filter((g) => g.orderId === orderId)
/** Garments held for clarification do not block the approved remainder. */
const eligible = (orderId: string) => garmentsOf(orderId).filter((g) => g.stage !== 'Held')

/* ---------- QR ---------- */
export const issueQr = async (order: Order) => (await save<unknown[]>('POST', `/orders/${order.id}/labels`)).length
/** A reprint keeps the same Garment ID. */
/** A garment stays "Ready" in the records. Once its order is delivered, people should read "Handed over". */
export const stageLabel = (g: Garment, order?: Order) => (g.stage === 'Ready' && order?.stage === 'Delivered' ? 'Handed over' : undefined)
export const reprintQr = (g: Garment) => save('POST', `/garments/${g.id}/reprint`)

/* ---------- Floor ---------- */
export const isFloorStage = (g: Garment) => ['Sorting', 'Washing', 'Drying', 'Finishing / Ironing'].includes(g.standardStage)
/** Sorted garments, including those in a section before washing, that are not in a batch yet. Steam Iron garments are not washed. */
export const awaitsBatch = (g: Garment) => g.standardStage === 'Sorting' && !g.batchId && g.service !== 'Steam Iron'
const NEXT: Partial<Record<string, ProductionStage>> = { Drying: 'Finishing / Ironing', 'Finishing / Ironing': 'QC' }
/** Garments that need no wash go straight from sorting to finishing. */
export const nextStage = (g: Garment): ProductionStage | undefined => (g.standardStage === 'Sorting' ? (g.service === 'Steam Iron' ? 'Finishing / Ironing' : undefined) : NEXT[g.standardStage])
/** The server moves garments together only if they stand in the same place, so that nobody moves one that has gone on already. */
async function move(list: Garment[], sectionId: string | null) {
  for (const [from, group] of groupBy(list, (g) => g.stage)) await save('POST', '/production/move', { garmentIds: group.map((g) => g.id), from, sectionId })
}
export async function advanceGarments(list: Garment[]) {
  const moving = list.filter(nextStage)
  rule(moving.length, 'Nothing here can move forward.')
  await move(moving, null)
  return moving.length
}

/* ---------- Custom sections ---------- */
export const canEnterSection = (g: Garment, s: CustomStage) => g.stage !== s.name && !g.batchId && g.standardStage === s.after && (!s.hubId || s.hubId === g.hubId)
export async function moveToSection(s: CustomStage, list: Garment[]) {
  rule(list.length && list.every((g) => canEnterSection(g, s)), `Only garments in ${s.after.toLowerCase()} that are not in a batch can move to ${s.name}.`)
  await move(list, s.id)
}
export const saveSection = (input: Omit<CustomStage, 'id'>, id?: string) => (id ? save('PUT', `/production/sections/${id}`, input) : save('POST', '/production/sections', input))
export const removeSection = (s: CustomStage) => save('DELETE', `/production/sections/${s.id}`)

/* ---------- Machines and batches ---------- */
export type MachineInput = Pick<Machine, 'code' | 'name' | 'type' | 'hubId' | 'capacityKg' | 'lastServiceOn'> & { maintenance: boolean }
export const saveMachine = (input: MachineInput, id?: string) => (id ? save('PUT', `/machines/${id}`, input) : save('POST', '/machines', input))

export const PROGRAMMES = ['Normal 40°', 'Delicate 30°', 'Whites 60°', 'Dry clean']
export const weightOf = (ids: string[]) => ids.reduce((s, id) => s + (db.get('garments', id)?.weightKg ?? 0), 0)
/** Care restrictions that do not suit a programme. */
export const incompatible = (g: Garment, programme: string) => (g.careRestriction === 'Cold wash only' && !programme.startsWith('Delicate')) || (g.careRestriction === 'Dry clean only' && programme !== 'Dry clean')
/** Dry cleaning runs only on a dry-clean unit, and washing only on a washer. */
export const suits = (m: Machine, programme: string) => m.type === (programme === 'Dry clean' ? 'Dry-clean unit' : 'Washer')
export const createBatch = (input: { machineId: string; programme: string; garmentIds: string[] }) => save('POST', '/batches', { ...input, machineId: input.machineId || null })
export const startBatch = (b: WashBatch) => save('POST', `/batches/${b.id}/start`)
export const completeBatch = (b: WashBatch) => save('POST', `/batches/${b.id}/complete`)
export const cancelBatch = (b: WashBatch) => save('POST', `/batches/${b.id}/cancel`)

/* ---------- QC and reprocessing ---------- */
export const MAX_QC_ATTEMPTS = 2
export const passQc = (g: Garment) => save('POST', `/garments/${g.id}/qc`, { passed: true })
/** Tells whether the City Manager must now decide. */
export async function failQc(g: Garment, reason: string) {
  rule(reason.trim(), 'Choose what failed.')
  await save('POST', `/garments/${g.id}/qc`, { passed: false, reason })
  return g.qcAttempts + 1 >= MAX_QC_ATTEMPTS
}
/** Same Garment ID goes back to the floor. After two failed attempts the City Manager decides. */
export const reprocess = (g: Garment, to: ProductionStage, note: string) => save('POST', `/garments/${g.id}/reprocess`, { to, note })

/* ---------- Packing ---------- */
export const scanForPacking = (orderId: string, code: string) => save('POST', `/orders/${orderId}/pack-scan`, { code: code.trim() })
export function packingState(orderId: string) {
  const list = eligible(orderId)
  const scanned = list.filter((g) => g.packScanned).length
  const qcPassed = list.filter((g) => g.qcStatus === 'Passed').length
  return { total: list.length, scanned, qcPassed, held: garmentsOf(orderId).length - list.length, ok: list.length > 0 && scanned === list.length && qcPassed === list.length }
}
/** Ready is a deliberate staff action once scans, QC and count all reconcile. */
export const markReady = (order: Order) => save('POST', `/orders/${order.id}/ready`)

/* ---------- Transfers and handover ---------- */
export const createTransfer = ({ locationId, ...input }: { kind: 'Spoke → Hub' | 'Hub → Spoke'; locationId: string; riderId: string; orderIds: string[]; scheduledAt: string }) => saveOnce('/transfers', { ...input, spokeId: locationId })
/** The signed-in person is the sender. Transfers leave with their counted bags. */
export const sendTransfer = (t: Transfer, bags: number) => save('POST', `/transfers/${t.id}/send`, { bags })
export const markArrived = (t: Transfer) => save('POST', `/transfers/${t.id}/arrive`)
/** The signed-in person is the receiver. Counts must match exactly, otherwise nothing is received. A rider's pickup becomes an order here. */
export const receiveTransfer = async (t: Transfer, bags: number, garmentCount: number, note: string) => (await (t.pickupId ? save<{ received: boolean }>('POST', `/pickups/${t.pickupId}/receive`, { bags, garmentCount, note }) : save<{ received: boolean }>('POST', `/transfers/${t.id}/receive`, { bags, note }))).received
export const cancelTransfer = (t: Transfer, reason: string) => save('POST', `/transfers/${t.id}/cancel`, { reason })
