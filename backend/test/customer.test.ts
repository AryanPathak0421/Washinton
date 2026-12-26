/** The customer app and the links in customer messages, through the real API. A customer must never reach anyone else's records. */
import assert from 'node:assert/strict'
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, randomUUID, verify as verified } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { pushAddress, seal, webPushKey } from '../src/common/webpush.js'
import { Outbox } from '../src/insight/outbox.js'
import { PNG, YES, app, base, call, db, inspect, labelled, later, ok, order, pack, place, quote, refused, someone, start, stop, walkIn, who } from './support.js'

let fake: Server, answer = 200, gone = false
const sent: any[] = [], pushed: any[] = [], browsers: { headers: any; body: Buffer }[] = []
before(async () => {
  delete process.env.LOG_SIGN_IN_CODES
  await start()
  fake = createServer((q, r) => { const parts: Buffer[] = []; q.on('data', (d) => { parts.push(d) }).on('end', () => {
    const raw = Buffer.concat(parts), b = raw.toString()
    if (q.url?.startsWith('/browser')) { browsers.push({ headers: q.headers, body: raw }); r.writeHead(gone ? 410 : 201).end(); return }
    const body = JSON.parse(b), push = q.url === '/push'
    if (push) pushed.push(...body); else sent.push(body)
    r.writeHead(answer, { 'content-type': 'application/json' }).end(push ? JSON.stringify({ data: body.map(() => (gone ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'x' })) }) : '{}')
  }) })
  await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`
  Object.assign(process.env, { WHATSAPP_API_URL: at, EXPO_PUSH_URL: `${at}/push` })
})
after(async () => { whatsapp(false); fake?.close(); await stop() })
const whatsapp = (on: boolean) => { for (const [k, v] of Object.entries({ WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '5' })) if (on) process.env[k] = v; else delete process.env[k] }
const lastCode = () => sent.at(-1).template.components[0].parameters[0].text as string
let n = 9_100_000_000
/** Signs a number in and returns the answer of the last step. */
async function enter(mobile: string, details?: object) {
  whatsapp(true)
  try {
    assert.equal((await call('POST', '/customer/code', undefined, { mobile })).status, 200)
    const v = (await call('POST', '/customer/verify', undefined, { mobile, code: lastCode() })).body
    return details && v.status === 'new' ? (await call('POST', '/customer/register', undefined, { signup: v.signup, ...details })).body : v
  } finally { whatsapp(false) }
}
/** A customer who is signed in to the app, and their profile as staff see it. */
async function user(o: { b2b?: boolean } = {}) {
  const mobile = String(++n), c = await someone({}, { mobile: `+91 ${mobile}`, ...(o.b2b && { type: 'B2B', b2b: { contactPerson: 'Asha' } }) })
  return { ...c, token: (await enter(mobile)).token as string }
}
const fresh = () => db.many('DELETE FROM customer_codes')

test('sign-in needs WhatsApp, a real number and the right code', async () => {
  const mobile = '9447000001'
  assert.equal((await call('POST', '/customer/code', undefined, { mobile })).status, 503)
  whatsapp(true)
  for (const bad of ['12345', '1234567890', '+44 9447000001']) assert.equal((await call('POST', '/customer/code', undefined, { mobile: bad })).status, 400, bad)
  assert.equal((await call('POST', '/customer/code', undefined, { mobile: '+91 94470 00001' })).status, 200)
  assert.equal(sent.at(-1).to, '919447000001'); assert.equal(sent.at(-1).template.name, 'sign_in_code')
  assert.equal((await call('POST', '/customer/code', undefined, { mobile })).status, 429)
  const code = lastCode(), wrong = code === '000000' ? '111111' : '000000', verify = (c: string) => call('POST', '/customer/verify', undefined, { mobile, code: c })
  // Five tries, even when they are sent together. After them, the right code does not work either.
  assert.deepEqual((await Promise.all(Array.from({ length: 5 }, () => verify(wrong)))).map((r) => r.status), [401, 401, 401, 401, 401])
  assert.equal((await verify(code)).status, 401)
  assert.ok(!(await db.one('SELECT 1 FROM customer_codes WHERE code_hash LIKE $1', [`%${code}%`])))
  await fresh(); answer = 400
  assert.equal((await call('POST', '/customer/code', undefined, { mobile })).status, 503); answer = 200
  await fresh(); await db.many(`INSERT INTO customer_codes (mobile_key, code_hash, ip, created_at) SELECT $1, 'x', 'elsewhere', now() - interval '10 minutes' FROM generate_series(1, 5)`, [mobile])
  assert.equal((await call('POST', '/customer/code', undefined, { mobile })).status, 429)
  await fresh(); whatsapp(false)
})
test('a new number makes a profile, a known number opens its own, and each code works once', async () => {
  const mobile = String(++n), r = await enter(mobile, { name: 'Nila', whatsappConsent: true })
  assert.equal(r.status, 'signed-in')
  const me = await ok('GET', '/customer/me', r.token)
  assert.deepEqual([me.name, me.type, me.canBook, me.addresses], ['Nila', 'Retail', true, []])
  await fresh(); whatsapp(true); await call('POST', '/customer/code', undefined, { mobile })
  const both = await Promise.all([1, 2].map(() => call('POST', '/customer/verify', undefined, { mobile, code: lastCode() })))
  assert.deepEqual(both.map((b) => b.status).sort(), [200, 401]); whatsapp(false)
  assert.equal((await ok('GET', '/customer/me', both.find((b) => b.status === 200)!.body.token)).id, me.id)
  // A foreign number with the same last ten digits must not be opened from an Indian one.
  const other = String(++n); await someone({}, { mobile: `+44 ${other}` }); await fresh()
  assert.equal((await enter(other)).status, 422)
  await ok('POST', '/customer/logout', r.token); assert.equal((await call('GET', '/customer/me', r.token)).status, 401)
})
test('staff and customer sign-ins do not mix', async () => {
  const c = await user()
  for (const p of ['/panel/data', '/orders', '/customers', '/auth/me', '/backups', '/online-payments']) assert.equal((await call('GET', p, c.token)).status, 401, p)
  for (const p of ['/customer/me', '/customer/orders', '/customer/invoices']) { assert.equal((await call('GET', p, who.owner)).status, 401, p); assert.equal((await call('GET', p)).status, 401, p) }
  const about = (await call('GET', '/customer/about')).body
  assert.deepEqual([about.cities.map((x: any) => x.id).sort(), about.onlinePayments], [['koc', 'koz', 'tvm'], false])
})
test('a customer books, changes and cancels only their own pickups', async () => {
  const a = await user(), b = await user(), body = { addressId: a.addresses[0].id, services: ['Dry Clean'], scheduledAt: later(24), requestId: randomUUID() }
  const p = (await ok('POST', '/customer/pickups', a.token, body)).pickup
  assert.equal((await ok('POST', '/customer/pickups', a.token, body)).pickup.id, p.id)
  assert.equal((await ok('GET', `/pickups/${p.id}`, who.care)).source, 'Customer PWA')
  await refused(422, 'POST', '/customer/pickups', b.token, { ...body, requestId: randomUUID() })
  await refused(404, 'GET', `/customer/pickups/${p.id}`, b.token); await refused(404, 'POST', `/customer/pickups/${p.id}/cancel`, b.token, { reason: 'x' })
  await refused(404, 'PUT', `/customer/addresses/${a.addresses[0].id}`, b.token, place()); await refused(404, 'DELETE', `/customer/addresses/${a.addresses[0].id}`, b.token)
  const more = await ok('POST', '/customer/addresses', a.token, place({ label: 'Office', line: 'Tower 2', lat: 9.98, lng: 76.3 }))
  assert.deepEqual([more.length, more[1].lat], [2, 9.98])
  const there = (await ok('POST', '/customer/pickups', a.token, { ...body, addressId: more[1].id, requestId: randomUUID() })).pickup
  assert.deepEqual([there.address.lat, there.address.lng], [9.98, 76.3]); await ok('POST', `/customer/pickups/${there.id}/cancel`, a.token, { reason: 'Travelling' })
  await refused(400, 'POST', '/customer/addresses', a.token, place({ lat: 9.98 }))
  // A new street without a new point drops the old point.
  assert.equal((await ok('PUT', `/customer/addresses/${more[1].id}`, a.token, place({ label: 'Office', line: 'Tower 3' })))[1].lat, null)
  await ok('POST', `/pickups/${p.id}/assign`, who.care, { riderId: 'e11', scheduledAt: later(24) })
  assert.equal((await ok('GET', `/customer/pickups/${p.id}`, a.token)).rider, null)
  assert.equal((await ok('POST', `/customer/pickups/${p.id}/cancel`, a.token, { reason: 'Travelling' })).status, 'Cancelled')
  const saved = await ok('PUT', '/customer/me', a.token, { name: 'Asha K', email: '', whatsappConsent: true }); assert.equal(saved.name, 'Asha K')
  assert.ok(await db.one(`SELECT 1 FROM audit_logs WHERE actor = $1 AND actor_id IS NULL AND after = 'In the customer app'`, [a.name]))
})
test('a customer sees their order without internal steps, and decides their own quotation', async () => {
  const a = await user(), b = await user(), o = await ok('POST', '/orders/walk-in', who.hub, walkIn(a))
  assert.equal((await ok('GET', `/customer/orders/${o.id}`, a.token)).garments.length, 0)
  await inspect(o.id); const q = await ok('POST', '/quotations', who.hub, quote(o.id, 2))
  assert.equal((await ok('GET', `/customer/orders/${o.id}`, a.token)).quotation, null)
  await refused(422, 'POST', `/customer/quotations/${q.id}/decide`, a.token, { approved: true })
  await ok('POST', `/quotations/${q.id}/send`, who.hub)
  const seen = await ok('GET', `/customer/orders/${o.id}`, a.token)
  assert.deepEqual([seen.status, seen.needsApproval, seen.quotation.total], ['Awaiting Approval', true, 100.2])
  assert.deepEqual(seen.quotation.lines.map((l: any) => l.amount), [100.2])
  // The Owner can show only the total.
  await ok('PATCH', '/company', who.owner, { showItemPrices: false })
  assert.deepEqual((await ok('GET', `/customer/orders/${o.id}`, a.token)).quotation.lines.map((l: any) => l.amount), [null])
  await ok('PATCH', '/company', who.owner, { showItemPrices: true })
  await refused(404, 'GET', `/customer/orders/${o.id}`, b.token); await refused(404, 'POST', `/customer/quotations/${q.id}/decide`, b.token, { approved: false }); await refused(404, 'POST', `/customer/orders/${o.id}/cancel`, b.token, { reason: 'x' })
  const photo = seen.garments[0].photos[0], get = (t: string) => fetch(`${base}/api/customer/photos/${photo}`, { headers: { authorization: `Bearer ${t}` } })
  assert.deepEqual(Buffer.from(await (await get(a.token)).arrayBuffer()), PNG); assert.equal((await get(b.token)).status, 404)
  assert.equal((await ok('POST', `/customer/quotations/${q.id}/decide`, a.token, { approved: true })).needsApproval, false)
  const staff = await ok('GET', `/quotations/${q.id}`, who.owner); assert.deepEqual([staff.channel, staff.recordedBy], ['Customer PWA', a.name])
  await ok('POST', `/orders/${o.id}/labels`, who.hub)
  assert.equal((await ok('GET', `/customer/orders/${o.id}`, a.token)).status, 'In process')
  const c = await ok('POST', `/customer/orders/${o.id}/cancel`, a.token, { reason: 'Changed my mind' }); assert.equal(c.cancelled, false)
  assert.equal((await ok('GET', '/customer/orders?open=true', a.token)).total, 1); assert.equal((await ok('GET', '/customer/orders', b.token)).total, 0)
})
test('the delivery OTP and the rider’s place are in the app only while the order is on the road', async () => {
  const a = await user({ b2b: true }), o = await labelled({ customer: a, garment: { service: 'Steam Iron' }, order: { deliveryAddressId: a.addresses[0].id } }); await pack(o)
  const mine = () => ok('GET', `/customer/orders/${o.id}`, a.token), d = (await ok('GET', '/deliveries?limit=200', who.owner)).rows.find((x: any) => x.orderId === o.id), at = `/deliveries/${d.id}`
  await ok('POST', `${at}/schedule`, who.hub, { riderId: 'e11', scheduledAt: later() })
  await ok('POST', '/riders/e11/duty', who.rider, { onDuty: false }); await refused(422, 'POST', '/riders/me/position', who.rider, { lat: 10, lng: 76.3 })
  await ok('POST', '/riders/e11/duty', who.rider, { onDuty: true }); await ok('POST', '/riders/me/position', who.rider, { lat: 10, lng: 76.3 })
  await refused(403, 'POST', '/riders/me/position', who.production, { lat: 10, lng: 76.3 })
  const waiting = await mine(); assert.deepEqual([waiting.deliveryOtp, waiting.delivery.rider], [null, null])
  await ok('POST', `${at}/start`, who.rider)
  const out = await mine(); assert.match(out.deliveryOtp, /^\d{6}$/); assert.deepEqual([out.delivery.rider.position.lat, out.delivery.rider.position.lng], [10, 76.3])
  // The rider and the office cannot read it anywhere.
  for (const t of [who.rider, who.owner]) assert.ok(!JSON.stringify([await ok('GET', at, t), await ok('GET', '/panel/data', t)]).includes(`"${out.deliveryOtp}"`))
  assert.ok(!(await ok('GET', '/customer/notifications', a.token)).rows.some((x: any) => x.body.includes(out.deliveryOtp)))
  await ok('POST', `${at}/confirm`, who.rider, { otp: out.deliveryOtp, receivedBy: 'Asha' })
  const done = await mine(); assert.deepEqual([done.status, done.deliveryOtp, done.delivery.rider], ['Delivered', null, null])
  await ok('POST', '/riders/e11/duty', who.rider, { onDuty: false })
  assert.equal((await ok('GET', '/riders', who.manager)).find((r: any) => r.id === 'e11').position, null)
})
test('push reaches the right phone, and a phone that is gone is forgotten', async () => {
  const a = await user(), device = { token: 'ExponentPushToken[abc-1]' }, flush = () => app.get(Outbox).run()
  await refused(400, 'POST', '/customer/push-devices', a.token, { token: 'nonsense' })
  await ok('POST', '/customer/push-devices', a.token, device)
  await ok('POST', '/push-devices', who.rider, { token: 'ExpoPushToken[rider]' })
  const p = (await ok('POST', '/customer/pickups', a.token, { addressId: a.addresses[0].id, services: ['Dry Clean'], scheduledAt: later(24) })).pickup
  await ok('POST', `/pickups/${p.id}/assign`, who.care, { riderId: 'e11', scheduledAt: later(24) }); await flush()
  assert.deepEqual(pushed.map((m) => [m.to, m.title, m.data.link]).sort(), [['ExpoPushToken[rider]', 'Task assigned', `/pickups/${p.id}`], [device.token, 'Pickup confirmed', `/pickups/${p.id}`]].sort())
  await flush(); assert.equal(pushed.length, 2)
  const list = await ok('GET', '/customer/notifications', a.token); assert.deepEqual(list.rows.map((x: any) => [x.title, x.read]), [['Pickup confirmed', false]])
  await ok('POST', '/customer/notifications/read', a.token); assert.equal((await ok('GET', '/customer/notifications', a.token)).rows[0].read, true)
  gone = true; await ok('POST', `/pickups/${p.id}/assign`, who.care, { riderId: 'e11', scheduledAt: later(30) }); await flush(); gone = false
  assert.equal((await db.one<{ n: number }>('SELECT count(*) AS n FROM push_devices'))!.n, 0)
})
test('a quotation link shows the prices, works for that quotation only, and decides it once', async () => {
  const o = await ok('POST', '/orders/walk-in', who.hub, walkIn(await someone())); await inspect(o.id)
  const q = await ok('POST', '/quotations', who.hub, quote(o.id, 2))
  await refused(422, 'GET', `/quotations/${q.id}/link`, who.hub); await ok('POST', `/quotations/${q.id}/send`, who.hub)
  const { path } = await ok('GET', `/quotations/${q.id}/link`, who.hub), url = `/public/quotations/${path.slice(3)}`, open = (u = url) => call('GET', u)
  await refused(403, 'GET', `/quotations/${q.id}/link`, who.rider)
  const v = (await open()).body; assert.deepEqual([v.status, v.total, v.lines[0].amount, v.orderCode], ['Sent', 100.2, 100.2, o.code]); assert.ok(!('customerId' in v))
  assert.equal((await open(`${url.slice(0, -1)}${url.endsWith('A') ? 'B' : 'A'}`)).status, 404); assert.equal((await open(`/public/quotations/${q.id}`)).status, 404)
  assert.equal((await open(url.replace('quotations', 'invoices'))).status, 404)
  // A changed price closes the old link.
  const q2 = await ok('POST', '/quotations', who.hub, quote(o.id, 2, 'Stain work')); assert.equal((await open()).body.status, 'Superseded')
  assert.equal((await call('POST', url, undefined, { approved: true })).status, 422)
  await ok('POST', `/quotations/${q2.id}/send`, who.hub); const u2 = `/public/quotations/${(await ok('GET', `/quotations/${q2.id}/link`, who.hub)).path.slice(3)}`
  const both = await Promise.all([true, false].map((approved) => call('POST', u2, undefined, { approved }))); assert.deepEqual(both.map((r) => r.status).sort(), [200, 422])
  assert.equal((await ok('GET', `/quotations/${q2.id}`, who.owner)).channel, 'Secure WhatsApp link')
  await db.many(`UPDATE quotations SET sent_at = now() - interval '31 days' WHERE id = $1`, [q2.id]); assert.equal((await open(u2)).status, 404)
})
test('a rejected quotation tells the store, and the message carries the link', async () => {
  process.env.PUBLIC_URL = 'https://panel.test/'
  const c = await someone({}, { whatsappConsent: true }), o = await ok('POST', '/orders/walk-in', who.hub, walkIn(c)); await inspect(o.id)
  const q = await ok('POST', '/quotations', who.hub, quote(o.id, 2)); await ok('POST', `/quotations/${q.id}/send`, who.hub)
  const { path } = await ok('GET', `/quotations/${q.id}/link`, who.hub); delete process.env.PUBLIC_URL
  assert.ok((await db.one<{ body: string }>(`SELECT body FROM notifications WHERE customer_id = $1`, [c.id]))!.body.endsWith(`https://panel.test${path}`))
  assert.equal((await call('POST', `/public/quotations/${path.slice(3)}`, undefined, { approved: false, note: 'Too much' })).body.status, 'Rejected')
  assert.equal((await order(o.id)).stage, 'Returned Unprocessed')
  assert.ok((await ok('GET', '/notifications?limit=200', who.hub)).rows.some((x: any) => x.title === 'Quotation rejected' && x.body.includes(o.code)))
  assert.ok(YES)
})

test('a customer sees the open pickup times and moves their own pickup', async () => {
  const a = await user(), b = await user(), address = a.addresses[0].id, slots = async () => (await ok('GET', `/customer/pickup-slots?addressId=${address}`, a.token)) as { date: string; closed: string | null; slots: { at: string; end: string; open: boolean }[] }[]
  await refused(422, 'GET', `/customer/pickup-slots?addressId=${address}`, b.token)
  const days = await slots(); assert.equal(days.length, 7)
  const free = days.slice(1).find((d) => d.slots.length)!, first = free.slots[0]!; assert.equal(first.open, true)
  // Every time offered passes the check that is made after a booking.
  for (const s of days.flatMap((d) => d.slots)) assert.equal((await ok('GET', `/schedule-check?locationId=koc-hub&at=${s.at}`, who.care)).warning, null, s.at)
  const h = await ok('POST', '/holidays', who.owner, { name: 'Boat race', date: free.date, kind: 'Holiday', placeId: 'koc-hub' })
  const shut = (await slots()).find((d) => d.date === free.date)!; assert.deepEqual([shut.closed, shut.slots], ['Boat race', []])
  await ok('DELETE', `/holidays/${h.id}`, who.owner)
  const hours = (o: object) => ({ days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => ({ day, closed: false, open: '10:30', close: '15:00', ...o })) })
  await ok('PUT', '/working-hours/koc-hub', who.owner, hours({})); const own = (await slots())[2]!.slots.map((s) => [s.at.slice(11, 16), s.end.slice(11, 16)]); assert.deepEqual(own, [['05:00', '07:00'], ['07:00', '09:00']])
  await ok('PUT', '/working-hours/koc-hub', who.owner, hours({ closed: true })); assert.ok((await slots()).every((d) => d.closed === 'Closed' && !d.slots.length))
  await ok('DELETE', '/working-hours/koc-hub', who.owner)

  const p = (await ok('POST', '/customer/pickups', a.token, { addressId: address, services: ['Dry Clean'], scheduledAt: first.at })).pickup, to = days.flatMap((d) => d.slots).at(-1)!.at, move = (t: string, at = to) => call('POST', `/customer/pickups/${p.id}/reschedule`, t, { scheduledAt: at })
  assert.equal((await move(b.token)).status, 404); assert.equal((await move(a.token, later(-3))).status, 422)
  await ok('POST', `/pickups/${p.id}/assign`, who.care, { riderId: 'e11', scheduledAt: first.at })
  const moved = (await move(a.token)).body; assert.deepEqual([moved.pickup.status, moved.pickup.rider, moved.pickup.scheduledAt, moved.warning], ['Requested', null, to, null])
  assert.equal((await ok('GET', `/pickups/${p.id}`, who.care)).riderId, null)
  for (const t of [who.care, who.manager, who.rider]) assert.ok((await ok('GET', '/notifications?limit=200', t)).rows.some((x: any) => x.title === 'Pickup time changed' && x.body.includes(p.code)))
  await ok('POST', `/pickups/${p.id}/assign`, who.care, { riderId: 'e11', scheduledAt: to }); await ok('POST', `/pickups/${p.id}/start`, who.rider)
  assert.equal((await move(a.token)).status, 422)
})
test('a customer changes where their order goes, until it is on the way', async () => {
  const a = await user({ b2b: true }), b = await user(), o = await labelled({ customer: a, garment: { service: 'Steam Iron' } }), at = `/customer/orders/${o.id}`
  const send = (t: string, body: object) => call('POST', `${at}/destination`, t, body), home = { fulfilment: 'Home Delivery', destinationId: a.addresses[0].id }
  await refused(404, 'GET', `${at}/destinations`, b.token); assert.equal((await send(b.token, { fulfilment: 'Home Delivery', destinationId: b.addresses[0].id })).status, 404)
  const list = await ok('GET', `${at}/destinations`, a.token); assert.deepEqual(list.filter((x: any) => x.chosen).map((x: any) => x.id), ['koc-hub'])
  assert.ok(list.some((x: any) => x.fulfilment === 'Spoke Collection')); assert.ok(list.some((x: any) => x.id === home.destinationId))
  // Someone else's address, a store in another city, and a place of the wrong kind.
  for (const bad of [{ ...home, destinationId: b.addresses[0].id }, { fulfilment: 'Hub Collection', destinationId: 'tvm-hub' }, { fulfilment: 'Spoke Collection', destinationId: 'koc-hub' }]) assert.equal((await send(a.token, bad)).status, 422, JSON.stringify(bad))
  assert.equal((await send(a.token, home)).body.fulfilment, 'Home Delivery'); await pack(o)
  const d = (await ok('GET', '/deliveries?limit=200', who.owner)).rows.find((x: any) => x.orderId === o.id); await ok('POST', `/deliveries/${d.id}/schedule`, who.hub, { riderId: 'e11', scheduledAt: later() })
  const spoke = list.find((x: any) => x.fulfilment === 'Spoke Collection'), changed = (await send(a.token, { fulfilment: 'Spoke Collection', destinationId: spoke.id })).body
  assert.deepEqual([changed.fulfilment, changed.collectFrom.name], ['Spoke Collection', spoke.name])
  for (const t of [who.rider, who.hub, who.manager]) assert.ok((await ok('GET', '/notifications?limit=200', t)).rows.some((x: any) => x.title === 'Delivery choice changed' && x.body.includes(spoke.name)))
  assert.equal((await send(a.token, home)).status, 200)
  await ok('POST', `/deliveries/${d.id}/schedule`, who.hub, { riderId: 'e11', scheduledAt: later() }); await ok('POST', '/riders/e11/duty', who.rider, { onDuty: true }); await ok('POST', `/deliveries/${d.id}/start`, who.rider)
  const late = await send(a.token, { fulfilment: 'Hub Collection', destinationId: 'koc-hub' }); assert.equal(late.status, 422); assert.match(late.body.message, /on the way/)
  await ok('POST', '/riders/e11/duty', who.rider, { onDuty: false })
})
test('a complaint is one conversation, seen only by that customer and the office', async () => {
  const a = await user(), b = await user(), o = await ok('POST', '/orders/walk-in', who.hub, walkIn(a)), body = { category: 'Damaged item', text: 'A button is broken', orderId: o.id, requestId: randomUUID() }
  await refused(404, 'POST', '/customer/complaints', b.token, { ...body, requestId: randomUUID() }); await refused(400, 'POST', '/customer/complaints', a.token, { category: 'Damaged item', text: ' ' })
  const x = await ok('POST', '/customer/complaints', a.token, body), at = `/customer/complaints/${x.id}`; assert.equal((await ok('POST', '/customer/complaints', a.token, body)).id, x.id)
  assert.deepEqual([x.status, x.orderCode, x.messages.length], ['Open', o.code, 1])
  await refused(404, 'GET', at, b.token); await refused(404, 'POST', `${at}/messages`, b.token, { text: 'hi' }); assert.equal((await ok('GET', '/customer/complaints', b.token)).total, 0)
  await refused(403, 'GET', '/complaints', who.rider); await refused(404, 'GET', `/complaints/${x.id}`, who.tvm)
  for (const t of [who.care, who.manager]) assert.ok((await ok('GET', '/notifications?limit=200', t)).rows.some((n: any) => n.title === 'Complaint received' && n.link === `/complaints/${x.id}`))
  assert.ok(!(await ok('GET', '/panel/data', who.tvm)).data.complaints.some((c: any) => c.id === x.id)); assert.ok((await ok('GET', '/panel/data', who.manager)).data.complaints.some((c: any) => c.id === x.id))
  const reply = (action: string, text: string) => ok('POST', `/complaints/${x.id}/reply`, who.care, { action, text })
  assert.equal((await reply('Internal note', 'Ask the Hub first')).status, 'Open')
  assert.ok(!JSON.stringify([await ok('GET', at, a.token), await ok('GET', '/customer/complaints', a.token)]).includes('Ask the Hub'))
  await reply('Reply and resolve', 'We will sew a new one')
  const seen = await ok('GET', at, a.token); assert.deepEqual([seen.status, seen.messages.map((m: any) => m.by)], ['Resolved', [a.name, 'Washinton']])
  assert.ok((await ok('GET', '/customer/notifications', a.token)).rows.some((n: any) => n.title === 'Complaint answered' && n.link === `/complaints/${x.id}`))
  assert.equal((await ok('POST', `${at}/messages`, a.token, { text: 'Still broken' })).status, 'Open')
  assert.equal((await ok('GET', `/complaints?q=${x.code}`, who.care)).total, 1)
  for (let i = 0; i < 9; i++) await ok('POST', '/customer/complaints', a.token, { category: 'Late', text: 'x' }); await refused(422, 'POST', '/customer/complaints', a.token, { category: 'Late', text: 'x' })
})
test('a B2B customer sees their own credit, a retail customer has none', async () => {
  const a = await user({ b2b: true }), me = () => ok('GET', '/customer/me', a.token)
  await ok('PUT', `/customers/${a.id}/credit-terms`, who.owner, { creditLimit: 5000, paymentTermsDays: 15, billingCycle: 'Monthly' })
  const { credit } = await me(); assert.deepEqual([credit.creditLimit, credit.used, credit.paymentTermsDays, credit.status], [5000, 0, 15, 'On track'])
  assert.equal((await ok('GET', '/customer/me', (await user()).token)).credit, null)
})
test('a rider gets push in the browser for a new transfer, once, and none after turning it off', async () => {
  const flush = () => app.get(Outbox).run(), phone = createECDH('prime256v1'); phone.generateKeys(); await flush(); browsers.length = 0
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/rider', keys: { p256dh: phone.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } }, mine = () => db.one<{ token: string }>("SELECT token FROM push_devices WHERE employee_id = 'e11'")
  assert.equal((await call('GET', '/web-push')).status, 401); assert.equal((await ok('GET', '/web-push', who.rider)).key, webPushKey())
  await refused(400, 'POST', '/web-push', who.rider, { ...sub, endpoint: 'https://example.com/x' })
  await ok('POST', '/web-push', who.rider, sub); await ok('DELETE', '/web-push', who.manager, { endpoint: sub.endpoint }); assert.equal((await mine())?.token, sub.endpoint)
  await db.many('UPDATE push_devices SET token = $1 WHERE token = $2', [`http://127.0.0.1:${(fake.address() as AddressInfo).port}/browser/rider`, sub.endpoint])
  const o = (await db.one<{ id: string; spokeId: string }>(`SELECT o.id, o.location_id AS "spokeId" FROM orders o WHERE o.stage = 'Received at Spoke' AND o.city_id = 'koc' AND NOT EXISTS (SELECT 1 FROM transfer_orders x WHERE x.order_id = o.id AND x.open) LIMIT 1`))!
  const input = { kind: 'Spoke → Hub', spokeId: o.spokeId, riderId: 'e11', scheduledAt: later(3), orderIds: [o.id], requestId: randomUUID() }, t = await ok('POST', '/transfers', who.manager, input); assert.equal((await ok('POST', '/transfers', who.manager, input)).id, t.id)
  await flush(); assert.equal(browsers.length, 1)
  const list = (await ok('GET', '/notifications', who.rider)).rows.filter((x: any) => x.link === `/transfers/${t.id}`); assert.equal(list.length, 1); assert.match(list[0].body, new RegExp(`^Transfer ${t.code} is yours for `))
  await db.many('UPDATE push_devices SET token = $1 WHERE employee_id = $2', [sub.endpoint, 'e11']); await ok('DELETE', '/web-push', who.rider, { endpoint: sub.endpoint }); assert.equal(await mine(), undefined)
  await ok('POST', `/transfers/${t.id}/cancel`, who.manager, { reason: 'Test' }); browsers.length = 0
})
test('browser push is encrypted as the standard says, and signed by this server', async () => {
  const b = (v: string) => Buffer.from(v, 'base64url')
  // The example of RFC 8291, section 5.
  assert.equal(seal('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), b('DGv6ra1nlYgDCS1FRnbzlw')).toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.test/x', 'https://a@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'x']) assert.equal(pushAddress(bad), false, bad)

  const a = await user(), flush = () => app.get(Outbox).run(), phone = createECDH('prime256v1'), auth = randomBytes(16); phone.generateKeys()
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/one', keys: { p256dh: phone.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } }
  await refused(400, 'POST', '/customer/web-push', a.token, { ...sub, endpoint: 'https://example.com/x' }); await refused(400, 'POST', '/customer/web-push', a.token, { ...sub, keys: { ...sub.keys, auth: 'AAAA' } })
  assert.equal((await call('GET', '/customer/about')).body.webPushKey, webPushKey())
  await ok('POST', '/customer/web-push', a.token, sub); await ok('DELETE', '/customer/web-push', a.token, { endpoint: sub.endpoint }); assert.equal(await db.one('SELECT 1 FROM push_devices WHERE customer_id = $1', [a.id]), undefined)
  await ok('POST', '/customer/web-push', a.token, sub); await db.many('UPDATE push_devices SET token = $2 WHERE customer_id = $1', [a.id, `http://127.0.0.1:${(fake.address() as AddressInfo).port}/browser/one`])
  const x = await ok('POST', '/customer/complaints', a.token, { category: 'Late', text: 'Where is it?' }), answer = () => ok('POST', `/complaints/${x.id}/reply`, who.care, { action: 'Reply', text: 'Soon' })
  await answer(); await flush(); assert.equal(browsers.length, 1)
  const { headers, body } = browsers[0]!, h = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest(), salt = body.subarray(0, 16), theirs = body.subarray(21, 86)
  const prk = h(salt, h(h(auth, phone.computeSecret(theirs)), Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), theirs, Buffer.from([1])]))), key = (n: string, size: number) => h(prk, Buffer.from(`Content-Encoding: ${n}\0\x01`)).subarray(0, size)
  const open = createDecipheriv('aes-128-gcm', key('aes128gcm', 16), key('nonce', 12)); open.setAuthTag(body.subarray(-16))
  assert.deepEqual(JSON.parse(Buffer.concat([open.update(body.subarray(86, -16)), open.final()]).toString().slice(0, -1)), { title: 'Complaint answered', body: `We answered your complaint ${x.code}.`, link: `/complaints/${x.id}` })
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(headers.authorization)!, [head, claims, mark] = jwt!.split('.') as [string, string, string], pub = b(k!); assert.equal(k, webPushKey())
  assert.ok(verified('sha256', Buffer.from(`${head}.${claims}`), { key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } }), dsaEncoding: 'ieee-p1363' }, b(mark)))
  assert.match(JSON.parse(b(claims).toString()).sub, /^mailto:/)
  gone = true; await answer(); await flush(); gone = false; assert.equal(await db.one('SELECT 1 FROM push_devices WHERE customer_id = $1', [a.id]), undefined)
})
test('the app shows the banners that are on, in their city and on their days', async () => {
  const c = await user(), shown = async () => (await ok('GET', '/customer/banners', c.token)).map((b: any) => b.title), add = (o: object) => ok('POST', '/banners', who.owner, o), day = (n: number) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10)
  const all = await add({ title: 'All', opens: 'book:Dry Clean' }), kochi = await add({ title: 'Kochi', cityId: 'koc', startsOn: day(0), endsOn: day(0) })
  await add({ title: 'Other city', cityId: 'tvm' }); await add({ title: 'Later', startsOn: day(1) }); await add({ title: 'Over', endsOn: day(-1) }); await add({ title: 'Off', active: false })
  assert.deepEqual(await shown(), ['Kochi', 'All'])
  await ok('PUT', '/banners/order', who.owner, { ids: [all.id, kochi.id] })
  assert.deepEqual(await shown(), ['All', 'Kochi'])
  // The picture opens without a sign-in, and is gone once it is replaced or its banner removed.
  const at = (f: string) => fetch(`${base}/api/customer/banners/${f}`), first = (await ok('POST', `/banners/${all.id}/picture`, who.owner, PNG)).image as string, got = await at(first)
  assert.deepEqual([got.status, got.headers.get('content-type')], [200, 'image/png'])
  const second = (await ok('POST', `/banners/${all.id}/picture`, who.owner, PNG)).image as string
  assert.deepEqual([(await at(first)).status, (await at(second)).status, (await at('nothing.png')).status], [404, 200, 404])
  assert.equal((await ok('PUT', `/banners/${all.id}`, who.owner, { title: 'All of us' })).image, second, 'a change of text keeps the picture')
  assert.equal((await call('DELETE', `/banners/${all.id}`, who.owner)).status, 204)
  assert.equal((await at(second)).status, 404)
  assert.deepEqual(await shown(), ['Kochi'])
  assert.equal((await ok('GET', '/panel/data', who.owner)).data.banners.length, 5)
  assert.ok(await db.one(`SELECT 1 FROM audit_logs WHERE action = 'Banner removed' AND entity = 'All of us'`))
})
test('only staff who may change company settings change banners', async () => {
  const c = await user()
  for (const t of [who.hub, who.rider, who.production]) { await refused(403, 'POST', '/banners', t, { title: 'x' }); await refused(403, 'GET', '/banners', t) }
  assert.equal((await call('POST', '/banners', c.token, { title: 'x' })).status, 401)
  assert.equal((await call('GET', '/customer/banners')).status, 401)
  await refused(400, 'POST', '/banners', who.owner, { title: '' }); await refused(400, 'POST', '/banners', who.owner, { title: 'x', opens: 'https://example.com' }); await refused(400, 'POST', '/banners', who.owner, { title: 'x', startsOn: '2027-01-02', endsOn: '2027-01-01' })
  await refused(422, 'POST', '/banners', who.owner, { title: 'x', cityId: 'nowhere' }); await refused(400, 'POST', '/banners', who.owner, { title: 'x', tint: 'red;}' })
  const low = await ok('POST', '/banners', who.owner, { title: 'Low', place: 'Spotlight', tint: '#0E7490', active: false }); assert.deepEqual([low.place, low.tint], ['Spotlight', '#0e7490'])
  const b = await ok('POST', '/banners', who.owner, { title: 'Plain', active: false }); await refused(422, 'POST', `/banners/${b.id}/picture`, who.owner, Buffer.from('not a picture'))
})
