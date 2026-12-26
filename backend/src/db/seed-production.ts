/** Demo machines, one order in washing and one waiting for its rider. */
import { DeliveriesService } from '../logistics/deliveries.js'
import { BatchesService } from '../production/batches.js'
import { FloorService } from '../production/floor.js'
import { InspectionService } from '../sales/inspection.js'
import { OrdersService } from '../sales/orders.js'
import { QuotationsService } from '../sales/quotations.js'
import type { Db } from './db.js'
import { PIXEL, actor, shared } from './seed-sales.js'

const MACHINES: [string, string, string, string, number, boolean?][] = [
  ['KOC-W1', 'Washer 1', 'Washer', 'koc', 25], ['KOC-W2', 'Washer 2', 'Washer', 'koc', 15], ['KOC-D1', 'Dryer 1', 'Dryer', 'koc', 25], ['KOC-DC1', 'Dry-clean unit 1', 'Dry-clean unit', 'koc', 12], ['KOC-I1', 'Iron station 1', 'Iron station', 'koc', 10],
  ['TVM-W1', 'Washer 1', 'Washer', 'tvm', 18], ['TVM-D1', 'Dryer 1', 'Dryer', 'tvm', 18], ['TVM-W2', 'Washer 2', 'Washer', 'tvm', 12, true], ['KOZ-W1', 'Washer 1', 'Washer', 'koz', 15], ['KOZ-D1', 'Dryer 1', 'Dryer', 'koz', 15],
]

/** Returns false, and changes nothing, if there are machines already or this is not the demo database. */
export function seedProduction(database: Db) {
  return database.tx(async (sql) => {
    const customer = await sql.one<{ id: string; address: string }>(`SELECT c.id, a.id AS address FROM customers c JOIN addresses a ON a.customer_id = c.id AND a.is_default WHERE c.mobile_key = '9000001004' AND c.type = 'B2B' AND a.city_id = 'koc'`)
    if (!customer || (await sql.one('SELECT 1 FROM machines LIMIT 1'))) return false
    for (const [code, name, type, city, kg, maintenance] of MACHINES) await sql.many(`INSERT INTO machines (code, name, type, hub_id, city_id, capacity_kg, maintenance) VALUES ($1, $2, $3, $4::text || '-hub', $4, $5, $6)`, [code, name, type, city, kg, maintenance ?? false])
    const db = shared(sql), hub = await actor(sql, 'e5'), worker = await actor(sql, 'e8'), manager = await actor(sql, 'e2')
    const orders = new OrdersService(db), inspection = new InspectionService(db, orders), quotations = new QuotationsService(db, orders), floor = new FloorService(db, orders), batches = new BatchesService(db, floor), deliveries = new DeliveriesService(db, orders)
    const later = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()
    const labelled = async (n: number, service: 'Wash & Iron' | 'Steam Iron') => {
      const o = await orders.walkIn(hub, { customerId: customer.id, locationId: 'koc-hub', services: [service], garmentCount: n, bagCount: 1, weightKg: n * 0.5, deliveryAddressId: customer.address, dueAt: later(48) })
      for (const g of await inspection.garments(hub, o.id)) {
        await inspection.addPhoto(hub, g.id, PIXEL)
        await inspection.inspect(hub, g.id, { type: 'Curtain', colour: 'Cream', service, weightKg: 0.5, condition: 'No visible damage', careRestriction: '' })
      }
      const q = await quotations.save(hub, { orderId: o.id, lines: [{ garment: 'Curtain', service, qty: n, amount: n * 80 }], changeReason: '' })
      await quotations.send(hub, q.id); await quotations.decide(hub, q.id, { approved: true, channel: 'Customer Care (verbal)', note: '' })
      const garments = await floor.issueLabels(hub, o.id) as { id: string; code: string }[]
      return { id: o.id, garments, ids: garments.map((g) => g.id) }
    }
    const washing = await labelled(4, 'Wash & Iron'), machine = await sql.one<{ id: string }>(`SELECT id FROM machines WHERE code = 'KOC-W1'`)
    await batches.start(worker, (await batches.create(worker, { garmentIds: washing.ids, programme: 'Normal 40°', machineId: machine!.id })).id)
    const done = await labelled(2, 'Steam Iron')
    await floor.move(worker, { garmentIds: done.ids, from: 'Sorting', sectionId: null }); await floor.move(worker, { garmentIds: done.ids, from: 'Finishing / Ironing', sectionId: null })
    for (const g of done.garments) { await floor.checkQuality(worker, g.id, { passed: true }); await floor.scan(worker, done.id, g.code) }
    await floor.ready(worker, done.id)
    await deliveries.schedule(manager, (await sql.one<{ id: string }>('SELECT id FROM deliveries WHERE order_id = $1', [done.id]))!.id, { riderId: 'e11', scheduledAt: later(4) })
    return true
  })
}
