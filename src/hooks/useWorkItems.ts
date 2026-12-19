import { useMemo } from 'react'
import { useLookup, useNow, usePlaceName, useScope, useScoped, useCollection } from './useData'

export type SlaState = 'On track' | 'Approaching limit' | 'Overdue' | 'No limit set'
export interface WorkItem {
  id: string
  stage: string
  ref: string
  link: string
  cityId: string
  locationId: string
  since: string
  dueAt: string | null
  responsible: string
  reason: string
  action: string
  orderId?: string
  state: SlaState
}
/**
 * Pending work with age, place, owner, reason and next action (Addendum §7).
 * Overdue compares against a configured SLA limit when one exists, otherwise the
 * record's own scheduled or promised time. Amber appears only once a warning window is set.
 */
export function useWorkItems() {
  const { now, refresh } = useNow()
  const { inScope } = useScope()
  const pickups = useScoped('pickups'), orders = useScoped('orders'), transfers = useScoped('transfers'), deliveries = useScoped('deliveries')
  const garments = useCollection('garments'), slaRules = useCollection('slaRules')
  const employee = useLookup('employees'), orderOf = useLookup('orders'), city = useLookup('cities')
  const place = usePlaceName()
  const items = useMemo(() => {
    const list: Omit<WorkItem, 'state'>[] = []
    const manager = (cityId: string) => employee(city(cityId)?.managerId)?.name ?? 'Unassigned'
    pickups.forEach((p) => {
      if (!['Requested', 'Assigned', 'On the way', 'Failed attempt'].includes(p.status)) return
      list.push({ id: `pk-${p.id}`, stage: 'Pickup', ref: p.code, link: `/pickups/${p.id}`, cityId: p.cityId, locationId: p.hubId, since: p.createdAt, dueAt: p.scheduledAt, responsible: employee(p.riderId)?.name ?? 'Customer Care', reason: p.status === 'Requested' ? 'No rider assigned' : p.status === 'Failed attempt' ? p.failReason : 'Waiting for collection', action: p.status === 'Requested' ? 'Assign a rider' : p.status === 'Failed attempt' ? 'Reschedule' : 'Collect garments' })
    })
    transfers.forEach((t) => {
      if (t.status === 'Completed') return
      const back = t.kind === 'Hub → Spoke'
      list.push({ id: `tr-${t.id}`, stage: back ? 'Spoke return' : 'Hub inward', ref: t.code, link: '/production/handover', cityId: t.cityId, locationId: back ? t.toId : t.toId, since: t.dispatchedAt ?? t.scheduledAt, dueAt: t.status === 'Scheduled' ? t.scheduledAt : null, responsible: employee(t.riderId)?.name ?? 'Unassigned', reason: t.status === 'Count mismatch' ? 'Bag count does not match' : t.status === 'Arrived' ? 'Waiting for count' : `${place(t.fromId)} to ${place(t.toId)}`, action: t.status === 'Arrived' ? 'Count and acknowledge' : t.status === 'Count mismatch' ? 'Resolve the count' : 'Complete transfer' })
    })
    const orderStages: Record<string, [string, string, string]> = { Inspection: ['Inspection', 'Garments not inspected', 'Inspect and quote'], 'Awaiting Approval': ['Quotation approval', 'Customer has not replied', 'Follow up with customer'], 'In Production': ['Production', 'Garments on the floor', 'Move to next stage'], 'Quality Control': ['QC', 'QC not complete', 'Check garments'], Packing: ['Packing', 'Packing scan not complete', 'Scan and pack'] }
    orders.forEach((o) => {
      const s = orderStages[o.stage]
      if (!s) return
      const failed = garments.some((g) => g.orderId === o.id && g.qcStatus === 'Failed')
      const since = o.timeline[o.timeline.length - 1]?.at ?? o.createdAt
      list.push({ id: `or-${o.id}`, stage: s[0], ref: o.code, link: `/orders/${o.id}`, orderId: o.id, cityId: o.cityId, locationId: o.hubId, since, dueAt: o.dueAt, responsible: s[0] === 'Quotation approval' ? 'Customer Care' : manager(o.cityId), reason: failed ? 'Garment failed QC' : s[1], action: failed ? 'Reprocess garment' : s[2] })
    })
    deliveries.forEach((d) => {
      if (d.status === 'Delivered') return
      const order = orderOf(d.orderId)
      list.push({ id: `dl-${d.id}`, stage: d.status === 'To schedule' ? 'Ready for dispatch' : 'Delivery', ref: order?.code ?? d.code, link: `/orders/${d.orderId}`, orderId: d.orderId, cityId: d.cityId, locationId: d.hubId, since: order?.timeline[order.timeline.length - 1]?.at ?? d.scheduledAt, dueAt: d.status === 'To schedule' ? (order?.dueAt ?? null) : d.scheduledAt, responsible: employee(d.riderId)?.name ?? 'Customer Care', reason: d.status === 'Failed attempt' ? d.attempts[d.attempts.length - 1]?.reason : d.status === 'To schedule' ? 'Not scheduled' : d.status, action: d.status === 'Failed attempt' ? 'Reschedule' : d.status === 'To schedule' ? 'Schedule and assign rider' : 'Deliver with OTP' })
    })
    return list.filter(inScope).map((i): WorkItem => {
      const r = slaRules.find((x) => x.stage === i.stage)
      const due = r?.targetMins ? new Date(new Date(i.since).getTime() + r.targetMins * 60_000).toISOString() : i.dueAt
      const left = due ? (new Date(due).getTime() - now) / 60_000 : null
      const state: SlaState = left === null ? 'No limit set' : left < 0 ? 'Overdue' : r?.warningMins && left <= r.warningMins ? 'Approaching limit' : 'On track'
      return { ...i, dueAt: due, state }
    }).sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'))
  }, [pickups, transfers, orders, deliveries, garments, slaRules, employee, orderOf, city, place, inScope, now])
  return { items, now, refresh }
}
