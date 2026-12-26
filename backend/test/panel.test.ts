/** The one answer the web panel is built from: complete for the Owner, and never more than a person may see. */
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { call, db, labelled, ok, refused, start, stop, who } from './support.js'

before(start)
after(stop)
const data = async (token: string) => (await ok('GET', '/panel/data', token)).data

test('the Owner gets every collection', async () => {
  await labelled()
  const r = await ok('GET', '/panel/data', who.owner), d = r.data
  assert.equal(r.me.roles[0], 'Owner / Director')
  assert.equal(d.workingDays.length, 7)
  assert.equal(d.rolePolicies.length, 6)
  for (const k of ['cities', 'locations', 'employees', 'customers', 'addresses', 'orders', 'quotations', 'garments', 'bags', 'pickups', 'deliveries', 'items', 'stock', 'slaRules', 'notificationRules', 'auditLogs', 'sessions', 'loginEvents', 'cashClosings', 'transfers']) assert.ok(d[k].length > 0, k)
  for (const o of d.orders) assert.ok(o.destinationId && o.timeline.length, o.code)
  for (const [k, rows] of Object.entries<any[]>(d)) assert.equal(new Set(rows.map((x) => x.id)).size, rows.length, `${k} ids are unique`)
  // No row may have a field that holds a secret, at any depth.
  const names = new Set<string>()
  JSON.stringify(d, (k, v) => (names.add(k), v))
  assert.deepEqual([...names].filter((k) => /password|secret|hash|token|^otp$/i.test(k)), [])
})
test('a manager sees one city, and a store one location', async () => {
  const m = await data(who.manager), s = await data(who.spoke)
  for (const k of ['cities', 'orders', 'pickups', 'garments', 'deliveries', 'invoices', 'expenses']) for (const x of m[k]) assert.equal(k === 'cities' ? x.id : x.cityId, 'koc', k)
  for (const o of s.orders) assert.ok([o.receivingLocationId, o.destinationId, o.locationId].includes('koc-s1'), o.code)
  assert.equal(s.machines.length, 0)
  assert.equal(s.auditLogs.length, 0)
  assert.equal(s.employees.find((e: any) => e.id === 'e2').mobile, '')
})
test('production staff see names but no contact details or balances', async () => {
  const d = await data(who.production)
  assert.ok(d.customers.length > 0)
  for (const c of d.customers) assert.deepEqual([c.mobile, c.email, c.prepaidBalance, c.b2b], ['', '', 0, null])
  for (const k of ['invoices', 'payments', 'quotations', 'expenses', 'suppliers']) assert.equal(d[k].length, 0, k)
})
test('the staff app gets names of its own city, and riders only where trips are planned', async () => {
  const s = await ok('GET', '/staff/places', who.spoke), p = await ok('GET', '/staff/places', who.production)
  assert.deepEqual(s.cities.map((c: any) => c.id), ['koc'])
  for (const l of s.locations) assert.equal(l.cityId, 'koc')
  assert.ok(s.riders.some((r: any) => r.id === 'e11'))
  assert.deepEqual(Object.keys(s.riders[0]).sort(), ['cityId', 'id', 'name', 'onDuty'])
  assert.deepEqual([p.riders, (await ok('GET', '/staff/places', who.rider)).riders], [[], []])
  assert.equal((await call('GET', '/staff/places')).status, 401)
})
test('a rider sees only their own tasks', async () => {
  const d = await data(who.rider), id = (await ok('GET', '/auth/me', who.rider)).id
  for (const k of ['pickups', 'deliveries', 'transfers']) for (const x of d[k]) assert.equal(x.riderId, id, k)
  const customers = new Set([...d.pickups, ...d.orders].map((x: any) => x.customerId))
  for (const c of d.customers) assert.ok(customers.has(c.id))
  for (const k of ['garments', 'invoices', 'workItems', 'enquiries', 'rolePolicies']) assert.equal(d[k].length, 0, k)
  for (const n of d.notifications) assert.ok(n.mine)
})
test('a file made in the panel is written to the audit log', async () => {
  const file = { name: 'Orders', module: 'Orders', rows: 3, filters: 'Kochi' }
  assert.equal((await call('POST', '/exports/log', who.owner, file)).status, 204)
  await refused(403, 'POST', '/exports/log', who.rider, file)
  assert.ok(await db.one(`SELECT 1 FROM audit_logs WHERE area = 'Export' AND entity = 'Orders' AND after = '3 rows'`))
})
test('sessions can be revoked, but not the one in use', async () => {
  await refused(403, 'DELETE', '/employees/e11/sessions', who.manager)
  const own = (await data(who.owner)).sessions.find((s: any) => s.current)
  await refused(404, 'DELETE', `/sessions/${own.id}`, who.owner)
  await ok('DELETE', '/employees/e11/sessions', who.owner)
  assert.equal((await call('GET', '/auth/me', who.rider)).status, 401)
  assert.ok(await db.one(`SELECT 1 FROM audit_logs WHERE action = 'Sessions revoked'`))
})
