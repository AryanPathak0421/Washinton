/** Runs the real API against TEST_DATABASE_URL, which is wiped first. */
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { INestApplication } from '@nestjs/common'
import { createApp } from '../src/app.js'
import { mfaCode } from '../src/auth/crypto.js'
import { Db } from '../src/db/db.js'
import { migrate } from '../src/db/migrate.js'
import { seed } from '../src/db/seed.js'

const PASSWORD = 'test-password-1', url = process.env.TEST_DATABASE_URL
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database ending in _test.')
process.env.DATABASE_URL = url
let app: INestApplication, db: Db, base: string, owner: string, manager: string, store: string, rider: string
interface Reply { status: number; body: any }
async function call(method: string, path: string, token?: string, body?: unknown): Promise<Reply> {
  const r = await fetch(`${base}/api${path}`, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body === undefined ? undefined : JSON.stringify(body) }), text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}
const login = (email: string, password = PASSWORD) => call('POST', '/auth/login', undefined, { email, password })
const step = () => Math.floor(Date.now() / 30_000)
const person = (o: object = {}) => ({ name: 'New Person', mobile: '+91 90000 00999', email: 'new.person@example.com', roles: ['Store Employee'], cityId: 'koc', locationId: 'koc-s1', joinedOn: '2026-01-05', ...o })
const week = (open = '10:00', close = '18:00') => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => ({ day, closed: day === 'Sunday', open, close }))
const newCity = (o: object = {}) => ({ name: 'Kannur', code: 'KNR', state: 'Kerala', status: 'Planned', managerId: null, pins: ['670001', '670001'], notes: '', hub: { address: '1 Road', locality: 'Town', pin: '670001', phone: '+91 90000 00500' }, ...o })
let ownerSecret = '', usedStep = 0

before(async () => {
  db = new Db(url)
  await db.many('DROP SCHEMA public CASCADE'); await db.many('CREATE SCHEMA public')
  assert.deepEqual(await migrate(db), ['001_foundation.sql', '002_customers_orders.sql', '003_production_delivery.sql', '004_billing.sql', '005_stock_notifications_reports.sql', '006_customer_app.sql', '007_customer_requests.sql', '008_promised_date.sql', '009_banners.sql', '010_banner_places.sql'])
  assert.deepEqual(await migrate(db), [])
  assert.equal(await seed(db, PASSWORD), true)
  assert.equal(await seed(db, PASSWORD), false)
  app = await createApp(true)
  await app.listen(0, '127.0.0.1')
  base = await app.getUrl()
  const first = (await login('rohan.washinton@example.com')).body
  assert.equal(first.status, 'mfa-setup'); assert.equal(first.token, undefined)
  ownerSecret = first.secret
  usedStep = step() - 1
  owner = (await call('POST', '/auth/mfa', undefined, { challenge: first.challenge, code: mfaCode(ownerSecret, usedStep) })).body.token
  ;[manager, store, rider] = await Promise.all(['anjali.menon', 'sreelakshmi.nair', 'jibin.mathew'].map(async (n) => (await login(`${n}@example.com`)).body.token))
  assert.ok(owner && manager && store && rider)
})
after(async () => { await app?.close(); await db?.onApplicationShutdown() })

test('authenticator codes match the RFC 6238 example', () => { assert.equal(mfaCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), '287082') })
test('nothing but health and sign-in is open without a token', async () => {
  assert.equal((await call('GET', '/health')).status, 200)
  for (const p of ['/auth/me', '/cities', '/employees', '/company', '/holidays', '/audit-logs', '/roles']) assert.equal((await call('GET', p)).status, 401, p)
  assert.equal((await call('GET', '/auth/me', 'nonsense')).status, 401)
})
test('the Owner needs a fresh MFA code on every sign-in', async () => {
  const next = (await login('rohan.washinton@example.com')).body
  assert.equal(next.status, 'mfa'); assert.equal(next.secret, undefined)
  const send = (code: string) => call('POST', '/auth/mfa', undefined, { challenge: next.challenge, code })
  assert.equal((await send(mfaCode(ownerSecret, usedStep))).status, 401, 'a used code is refused')
  assert.equal((await send(mfaCode(ownerSecret, step() + 1))).status, 200)
  assert.equal((await send(mfaCode(ownerSecret, step()))).status, 401, 'a finished challenge is refused')
})
test('wrong passwords give one message, then lock the account', async () => {
  const unknown = await login('nobody@example.com', 'x'), e = 'suresh.kumar@example.com', wrong = await login(e, 'x')
  assert.deepEqual([wrong.status, wrong.body.message], [401, unknown.body.message])
  for (let i = 0; i < 4; i++) await login(e, 'x')
  assert.equal((await login(e)).status, 429)
  assert.equal((await login('tony.varghese@example.com')).status, 401, 'suspended')
})
test('people only see their own places', async () => {
  const ids = async (t: string, p: string) => (await call('GET', p, t)).body.map((r: { id: string }) => r.id).sort()
  assert.equal((await ids(owner, '/cities')).length, 4)
  assert.deepEqual(await ids(manager, '/cities'), ['koc'])
  assert.deepEqual(await ids(manager, '/locations'), ['koc-hub', 'koc-s1', 'koc-s2', 'koc-s3'])
  assert.deepEqual(await ids(store, '/locations'), ['koc-s1'])
  assert.equal((await call('GET', '/locations/tvm-hub', manager)).status, 404)
  assert.equal((await call('GET', '/employees/e13', manager)).status, 404)
  assert.equal((await call('GET', '/employees', store)).status, 403)
  assert.equal((await call('GET', '/company', manager)).status, 403)
  assert.equal(JSON.stringify((await call('GET', '/employees', owner)).body).includes('hash'), false)
})
test('a city is created with one Hub, and needs a manager to be active', async () => {
  assert.equal((await call('POST', '/cities', manager, newCity())).status, 403)
  assert.equal((await call('POST', '/cities', owner, newCity({ status: 'Active' }))).status, 422)
  assert.equal((await call('POST', '/cities', owner, newCity({ managerId: 'e2' }))).status, 422, 'already manages Kochi')
  assert.equal((await call('POST', '/cities', owner, newCity({ name: 'kochi' }))).status, 409)
  const made = await call('POST', '/cities', owner, newCity())
  assert.equal(made.status, 201); assert.deepEqual(made.body.pins, ['670001'])
  const hubs = (await call('GET', '/locations', owner)).body.filter((l: { cityId: string }) => l.cityId === made.body.id)
  assert.deepEqual(hubs.map((h: { code: string; type: string }) => [h.code, h.type]), [['KNR-H', 'Hub']])
  assert.equal((await call('POST', '/cities', owner, newCity({ name: 'X', code: '1', hub: {} }))).status, 400)
})
test('Spokes get their own code, even when two are added at once', async () => {
  const body = { cityId: 'koc', name: 'Aluva Spoke', status: 'Active', address: '1', locality: 'Aluva', pin: '683101', phone: '+91 90000 00501' }
  const made = await Promise.all([call('POST', '/spokes', owner, body), call('POST', '/spokes', owner, body)])
  assert.deepEqual(made.map((r) => r.body.code).sort(), ['KOC-S4', 'KOC-S5'])
  assert.equal((await call('POST', '/spokes', owner, { ...body, cityId: 'tcr' })).status, 422)
})
test('replacing a City Manager moves access to the new one', async () => {
  assert.equal((await call('PUT', '/employees/e4', owner, person({ name: 'Fathima Rasheed', email: 'fathima.rasheed@example.com', roles: ['City Manager'], cityId: 'tcr', locationId: null }))).status, 422, 'Kozhikode is active')
  const made = await call('POST', '/employees', owner, person({ name: 'Second Manager', email: 'second@example.com', roles: ['City Manager'], cityId: 'tcr', locationId: null }))
  assert.equal(made.status, 201)
  assert.equal((await call('GET', '/cities', owner)).body.find((c: { id: string }) => c.id === 'tcr').managerId, made.body.employee.id)
  assert.equal((await call('POST', '/employees', owner, person({ email: 'third@example.com', roles: ['City Manager'], cityId: 'tcr', locationId: null }))).status, 422)
  const r = await call('PUT', '/cities/tcr', owner, newCity({ name: 'Thrissur', code: 'TCR', managerId: null }))
  assert.equal(r.status, 200)
  assert.equal((await call('GET', `/employees/${made.body.employee.id}`, owner)).body.cityId, null)
})
test('a City Manager cannot raise access or reach another city', async () => {
  const put = (id: string, b: object) => call('PUT', `/employees/${id}`, manager, b)
  const e6 = person({ name: 'Sreelakshmi Nair', email: 'sreelakshmi.nair@example.com' })
  assert.equal((await put('e6', { ...e6, roles: ['Owner / Director'] })).status, 403)
  assert.equal((await put('e6', { ...e6, cityId: 'tvm', locationId: 'tvm-s1' })).status, 403)
  assert.equal((await put('e2', { ...e6, email: 'anjali.menon@example.com' })).status, 403, 'own senior account')
  assert.equal((await put('e6', e6)).status, 200)
  assert.equal((await call('POST', '/employees/e1/reset-access', manager, {})).status, 404)
  assert.equal((await call('POST', '/roles/manager/permissions', owner, { module: 'Cities & locations', action: 'edit', on: true })).status, 200)
  assert.equal((await call('POST', '/cities/tvm/status', manager, { status: 'Closed', reason: 'x' })).status, 403)
  assert.equal((await call('POST', '/roles/manager/permissions', owner, { module: 'Roles & permissions', action: 'edit', on: true })).status, 200)
  assert.equal((await call('POST', '/roles/manager/permissions', manager, { module: 'Refunds', action: 'approve', on: true })).status, 403)
  assert.equal((await call('POST', '/roles/owner/permissions', owner, { module: 'Refunds', action: 'view', on: false })).status, 422)
  const off = await call('POST', '/roles/manager/permissions', owner, { module: 'Roles & permissions', action: 'view', on: false })
  assert.deepEqual(off.body.permissions['Roles & permissions'], [])
})
test('a new employee must change the temporary password, and suspension signs them out', async () => {
  assert.equal((await call('POST', '/employees', owner, person({ roles: ['Production Employee'] }))).status, 422, 'Spokes do not process')
  assert.equal((await call('POST', '/employees', owner, person({ email: 'ARJUN.DAS@example.com' }))).status, 409)
  const made = (await call('POST', '/employees', owner, person())).body, id = made.employee.id
  assert.match(made.employee.code, /^EMP-\d{3}$/)
  const first = (await login('new.person@example.com', made.temporaryPassword)).body.token
  assert.equal((await call('GET', '/locations', first)).status, 403)
  assert.equal((await call('GET', '/auth/me', first)).body.mustChangePassword, true)
  assert.equal((await call('POST', '/auth/change-password', first, { currentPassword: 'wrong', newPassword: 'another-password' })).status, 422)
  assert.equal((await call('POST', '/auth/change-password', first, { currentPassword: made.temporaryPassword, newPassword: 'another-password' })).status, 204)
  assert.equal((await call('GET', '/locations', first)).status, 200)
  assert.equal((await call('POST', `/employees/${id}/status`, manager, { status: 'Suspended', reason: 'Test' })).status, 200)
  assert.equal((await call('GET', '/auth/me', first)).status, 401)
  assert.equal((await call('POST', '/employees/e1/status', owner, { status: 'Suspended', reason: 'Test' })).status, 422)
  const second = (await login('jibin.mathew@example.com')).body.token
  assert.equal((await call('POST', '/auth/logout', second)).status, 204)
  assert.equal((await call('GET', '/auth/me', second)).status, 401)
  assert.equal((await call('GET', '/auth/me', rider)).status, 200)
})
test('hours are kept per place and can be inherited again', async () => {
  assert.equal((await call('PUT', '/working-hours/koc-hub', store, { days: week() })).status, 403)
  assert.equal((await call('PUT', '/working-hours/koc-hub', owner, { days: week('18:00', '09:00') })).status, 400)
  assert.equal((await call('PUT', '/working-hours/nowhere', owner, { days: week() })).status, 422)
  const own = (await call('PUT', '/working-hours/koc-hub', owner, { days: week() })).body
  assert.deepEqual(own.places.map((p: { id: string }) => p.id), ['koc-hub'])
  assert.deepEqual(own.places[0].days[0], { id: 'Monday', day: 'Monday', closed: false, open: '10:00', close: '18:00' })
  assert.equal(own.company[0].open, '09:00')
  assert.deepEqual((await call('DELETE', '/working-hours/koc-hub', owner)).body.places, [])
  assert.equal((await call('GET', '/working-hours', store)).body.company.length, 7)
})
test('holidays keep their date and place', async () => {
  const h = { name: 'Kochi Festival', date: '2027-01-10', kind: 'Holiday', placeId: 'koc', reason: '' }
  const made = await call('POST', '/holidays', owner, h)
  assert.deepEqual(made.body, { id: made.body.id, ...h })
  assert.equal((await call('POST', '/holidays', owner, { ...h, kind: 'Emergency closure' })).status, 422)
  assert.equal((await call('PUT', `/holidays/${made.body.id}`, owner, { ...h, placeId: 'koc-s1' })).body.placeId, 'koc-s1')
  assert.equal((await call('DELETE', `/holidays/${made.body.id}`, owner)).status, 204)
  assert.equal((await call('DELETE', `/holidays/${made.body.id}`, owner)).status, 404)
})
test('company settings change one field at a time, and unset limits stay unset', async () => {
  const r = await call('PATCH', '/company', owner, { cgstRate: 9, unknown: 'x' })
  assert.deepEqual([r.status, r.body.cgstRate, r.body.sgstRate, r.body.brandName], [200, 9, null, 'Washinton'])
  assert.equal((await call('PATCH', '/company', owner, { gstin: 'bad' })).status, 400)
})
test('changes are audited, and the log cannot be edited', async () => {
  const logs = (await call('GET', '/audit-logs?limit=200', owner)).body
  for (const a of ['MFA set up', 'City created with its Hub', 'Permission changed', 'Employee suspended', 'Holiday removed', 'Company settings updated']) assert.ok(logs.some((l: { action: string }) => l.action === a), a)
  assert.equal((await call('GET', '/audit-logs?limit=1', owner)).body.length, 1)
  await assert.rejects(db.many('DELETE FROM audit_logs'), /cannot be changed/)
  assert.equal((await call('GET', '/audit-logs', manager)).status, 403)
})
