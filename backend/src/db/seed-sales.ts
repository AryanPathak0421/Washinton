/** A few customers, enquiries, pickups and orders in different states. Built with the real services, so every record follows the rules. */
import type { Me } from '../common/access.js'
import { CustomersService } from '../sales/customers.js'
import { EnquiriesService } from '../sales/enquiries.js'
import { InspectionService } from '../sales/inspection.js'
import { OrdersService } from '../sales/orders.js'
import { PickupsService } from '../sales/pickups.js'
import { QuotationsService } from '../sales/quotations.js'
import type { Db, Sql } from './db.js'

/** [name, mobile ending, type, label, line, locality, pin, city] */
const PEOPLE: [string, number, 'Retail' | 'B2B', 'Home' | 'Office', string, string, string, string][] = [
  ['Aswathy Nair', 1001, 'Retail', 'Home', 'Flat 4B, Lake View', 'Kakkanad', '682030', 'koc'], ['Rahul Varma', 1002, 'Retail', 'Home', 'House 21, Temple Road', 'Edappally', '682024', 'koc'],
  ['Maria George', 1003, 'Retail', 'Home', '7 Marine Walk', 'Ernakulam', '682016', 'koc'], ['Backwater Residency', 1004, 'B2B', 'Office', '12 Beach Road', 'Fort Kochi', '682001', 'koc'],
  ['Deepak Menon', 1005, 'Retail', 'Home', '3 Palace Lane', 'Kowdiar', '695003', 'tvm'], ['Safiya Rahman', 1006, 'Retail', 'Home', '18 Mini Bypass', 'Nadakkavu', '673004', 'koz'],
]
export const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

/** The services open their own transactions. Through this they all share one, so demo data is added whole or not at all. */
export const shared = (sql: Sql) => ({ many: sql.many.bind(sql), one: sql.one.bind(sql), tx: (work: (s: Sql) => unknown) => work(sql) }) as unknown as Db
export const actor = async (sql: Sql, id: string) => (await sql.one<Me>(`SELECT e.id, e.name, e.email, e.city_id AS "cityId", e.location_id AS "locationId", ARRAY(SELECT r.name FROM employee_roles x JOIN roles r ON r.id = x.role_id WHERE x.employee_id = e.id) AS roles FROM employees e WHERE e.id = $1`, [id]))!

/** Returns false, and changes nothing, if there are customers already. */
export function seedSales(database: Db) {
  return database.tx(async (sql) => {
    if (await sql.one('SELECT 1 FROM customers LIMIT 1')) return false
    const db = shared(sql), as = (id: string) => actor(sql, id)
    const care = await as('e10'), manager = await as('e2'), hub = await as('e5'), spoke = await as('e6'), rider = await as('e11')
    const customers = new CustomersService(db), enquiries = new EnquiriesService(db, customers), orders = new OrdersService(db), pickups = new PickupsService(db, orders), inspection = new InspectionService(db, orders), quotations = new QuotationsService(db, orders)
    const later = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()

    const who: { id: string; address: string }[] = []
    for (const [name, n, type, label, line, locality, pin, cityId] of PEOPLE) {
      const c = await customers.save(care, { name, type, mobile: `+91 90000 0${n}`, altMobile: '', email: '', source: 'Customer Care', whatsappConsent: true, ...(type === 'B2B' && { b2b: { gstin: '', contactPerson: 'Front office' } }) })
      const a = await customers.saveAddress(c.id, { label, line, locality, pin, cityId, isDefault: true })
      who.push({ id: c.id, address: a.addresses[0]!.id as string })
    }
    await enquiries.save(care, { name: 'Joel Mathew', mobile: '+91 90000 02001', email: '', cityId: 'koc', locality: 'Kakkanad', pin: '682030', services: ['Dry Clean'], source: 'Phone call', notes: 'Asked about suit cleaning.' })
    const asked = await enquiries.save(care, { name: 'Neethu Paul', mobile: '+91 90000 02002', email: '', cityId: 'tvm', locality: 'Kowdiar', pin: '695003', services: ['Wash & Iron'], source: 'WhatsApp', notes: '' })
    await enquiries.followUp(care, asked.id, { note: 'Wants a weekly pickup. Call again.', nextAt: later(24), close: false })

    const request = (i: number, h: number) => pickups.create(care, { customerId: who[i]!.id, addressId: who[i]!.address, services: ['Wash & Iron'], scheduledAt: later(h), source: 'Customer Care' })
    await request(0, 5); await request(4, 6); await request(5, 26)
    await pickups.assign(manager, (await request(1, 3)).id, rider.id, later(3))
    const done = await request(2, 1)
    await pickups.assign(manager, done.id, rider.id, later(1)); await pickups.start(rider, done.id); await pickups.collect(rider, done.id, { weightKg: 3.5, bags: 1, estimate: 450 })
    await pickups.receive(hub, done.id, { bags: 1, garmentCount: 4, note: '' })

    const walkIn = (me: Me, i: number, locationId: string, garmentCount: number, deliveryAddressId: string | null = null) => orders.walkIn(me, { customerId: who[i]!.id, locationId, services: ['Wash & Iron'], garmentCount, bagCount: 1, weightKg: garmentCount * 0.4, deliveryAddressId, dueAt: later(72) })
    await walkIn(spoke, 0, 'koc-s1', 5)
    const quoted = await walkIn(hub, 3, 'koc-hub', 2, who[3]!.address)
    for (const g of await inspection.garments(hub, quoted.id)) {
      await inspection.addPhoto(hub, g.id, PIXEL)
      await inspection.inspect(hub, g.id, { type: 'Bedsheet', colour: 'White', service: 'Wash & Iron', weightKg: 0.8, condition: 'No visible damage', careRestriction: '' })
    }
    await quotations.send(hub, (await quotations.save(hub, { orderId: quoted.id, lines: [{ garment: 'Bedsheet', service: 'Wash & Iron', qty: 2, amount: 240 }], changeReason: '' })).id)
    return true
  })
}
