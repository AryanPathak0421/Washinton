/** Stock, purchasing, notifications, time limits, reports and exports through the real API. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { cell } from '../src/insight/exports.js'
import { Outbox } from '../src/insight/outbox.js'
import { B2B, IRON, app, call, customer, db, labelled, later, ok, order, pack, refused, someone, start, stop, toQc, walkIn, who } from './support.js'

let owner: string, manager: string, tvm: string, care: string, hub: string, spoke: string, production: string, rider: string, fake: Server
/** What the pretend WhatsApp received, and how it answers next. */
const sent: any[] = []
let answer = 200
before(async () => {
  await start(); ({ owner, manager, tvm, care, hub, spoke, production, rider } = who)
  fake = createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d }).on('end', () => { sent.push({ url: req.url, auth: req.headers.authorization, ...JSON.parse(b) }); res.writeHead(answer, { 'content-type': 'application/json' }).end(answer === 200 ? '{"messages":[{"id":"x"}]}' : '{"error":{"message":"Bad template"}}') }) })
  await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done))
})
after(async () => { connect(false); fake?.close(); await stop() })
function connect(on = true) {
  for (const [k, v] of Object.entries({ WHATSAPP_TOKEN: 'test-token', WHATSAPP_PHONE_ID: '55', WHATSAPP_API_URL: `http://127.0.0.1:${(fake.address() as AddressInfo).port}` })) if (on) process.env[k] = v; else delete process.env[k]
}
const flush = () => app.get(Outbox).run()
const history = async (q = '') => (await ok('GET', `/notifications/history?audience=Customer${q}`, owner)).rows as any[]
const agreed = () => someone({}, { whatsappConsent: true })
const stockOf = async (item: string, placeId: string) => (await ok('GET', `/stock?placeId=${placeId}&limit=200`, owner)).rows.find((s: any) => s.itemId === item)
const unread = async (who: string, event: string) => (await ok('GET', '/notifications?unread=true&limit=200', who)).rows.filter((n: any) => n.event === event)
const newItem = (o: object = {}) => ok('POST', '/items', owner, { name: `Item ${randomUUID().slice(0, 8)}`, category: 'Packaging', unit: 'pcs', ...o })
const buy = (o: object, by = owner) => ok('POST', '/purchase-orders', by, { supplierId: supplier, placeId: 'central', expectedOn: later(48).slice(0, 10), place: true, ...o })
let supplier = ''
const delivery = async (orderId: string) => (await ok('GET', '/deliveries?limit=200', owner)).rows.find((d: any) => d.orderId === orderId)
/** A B2B order out for home delivery, so no payment is needed. */
async function onTheRoad(details: object = {}) {
  const c = await someone({}, { ...B2B, ...details }), o = await labelled({ ...IRON, customer: c, order: { deliveryAddressId: c.addresses[0].id } })
  await pack(o)
  const d = await delivery(o.id)
  await ok('POST', `/deliveries/${d.id}/schedule`, hub, { riderId: 'e11', scheduledAt: later() }); await ok('POST', `/deliveries/${d.id}/start`, rider)
  return { ...o, at: `/deliveries/${d.id}` }
}

test('new routes need sign-in, the right role and the right place', async () => {
  for (const p of ['/items', '/stock', '/stock/movements', '/stock/requests', '/suppliers', '/purchase-orders', '/goods-receipts', '/notifications/history', '/notification-rules', '/work-items', '/sla-rules', '/dashboard', '/reports/orders?by=city', '/reports/finance', '/exports/orders']) { assert.equal((await call('GET', p)).status, 401, p); await refused(403, 'GET', p, rider) }
  assert.equal((await call('GET', '/notifications')).status, 401); await ok('GET', '/notifications', rider)
  for (const p of ['/suppliers', '/reports/finance', '/exports/orders']) await refused(403, 'GET', p, hub)
  await refused(403, 'GET', '/notifications/history', hub)
  const places = async (by: string) => [...new Set((await ok('GET', '/stock?limit=200', by)).rows.map((s: any) => s.placeId))].sort()
  assert.deepEqual([await places(spoke), await places(tvm)], [['koc-s1'], ['tvm-hub', 'tvm-s1']])
  assert.ok((await places(owner)).includes('central'))
})
test('stock never goes below zero, and each change is recorded', async () => {
  const i = await newItem(), at = '/stock/adjustments', body = (type: string, qty: number, placeId = 'koc-hub') => ({ itemId: i.id, placeId, type, qty, reason: 'Counted' })
  await refused(409, 'POST', '/items', owner, { name: i.name.toUpperCase(), category: 'Spare', unit: 'pcs' }); await refused(403, 'POST', '/items', hub, { name: 'X', category: 'Spare', unit: 'pcs' })
  await refused(422, 'POST', at, hub, body('Consumption', 1), /Only 0/); await refused(400, 'POST', at, hub, body('Damaged', -5)); await refused(403, 'POST', at, spoke, body('Count correction', 5)); await refused(403, 'POST', at, manager, body('Count correction', 5, 'central'))
  assert.equal((await ok('POST', at, hub, body('Count correction', 10.5))).qty, 10.5)
  const rush = await Promise.all([1, 2].map(() => call('POST', at, hub, body('Consumption', 6))))
  assert.deepEqual(rush.map((r) => r.status).sort(), [201, 422])
  const again = { ...body('Damaged', 1), requestId: randomUUID() }
  await ok('POST', at, hub, again); assert.equal((await ok('POST', at, hub, again)).qty, 3.5)
  assert.deepEqual((await ok('GET', `/stock/movements?itemId=${i.id}`, manager)).rows.map((m: any) => [m.type, m.qty]), [['Damaged', -1], ['Consumption', -6], ['Count correction', 10.5]])
  assert.equal((await ok('GET', `/stock/movements?itemId=${i.id}`, tvm)).total, 0)
})
test('low stock tells the manager once, when it crosses the minimum', async () => {
  const i = await newItem(), use = (qty: number) => ok('POST', '/stock/adjustments', hub, { itemId: i.id, placeId: 'koc-hub', type: 'Consumption', qty, reason: 'Used' }), told = async (w = manager) => (await unread(w, 'Low stock')).filter((n: any) => n.body.includes(i.name)).length
  await ok('POST', '/stock/adjustments', hub, { itemId: i.id, placeId: 'koc-hub', type: 'Count correction', qty: 10, reason: 'Opening' })
  await refused(403, 'PUT', '/stock/minimum', hub, { itemId: i.id, placeId: 'koc-hub', minQty: 5 }); await ok('PUT', '/stock/minimum', manager, { itemId: i.id, placeId: 'koc-hub', minQty: 5 })
  await use(4); assert.equal(await told(), 0)
  await use(1); await use(1); assert.deepEqual([await told(), await told(tvm)], [1, 0])
  assert.equal((await stockOf(i.id, 'koc-hub')).low, true)
})
test('purchases are received in parts, never above the order, and the supplier is owed for them', async () => {
  const [a, b] = [await newItem(), await newItem()], s = await ok('POST', '/suppliers', owner, { name: `Supplier ${randomUUID().slice(0, 6)}`, contact: 'Biju', mobile: '+91 90000 09999' }), lines = [{ itemId: a.id, qty: 10, unitCost: 4 }, { itemId: b.id, qty: 5, unitCost: 10.5 }]
  supplier = s.id
  const owed = async () => (await ok('GET', `/suppliers/${s.id}`, owner)).payable
  await refused(403, 'POST', '/suppliers', manager, { name: 'Y', contact: 'Z', mobile: '+91 90000 09999' })
  const wrong = { supplierId: s.id, expectedOn: '2030-01-01', lines }
  await refused(403, 'POST', '/purchase-orders', manager, { ...wrong, placeId: 'central' }); await refused(422, 'POST', '/purchase-orders', manager, { ...wrong, placeId: 'koc-s1' }, /Spokes request/); await refused(422, 'POST', '/purchase-orders', manager, { ...wrong, placeId: 'koc-hub', emergency: true }, /reason/); await refused(403, 'POST', '/purchase-orders', manager, { ...wrong, placeId: 'tvm-hub' })
  const p = await buy({ lines, place: false }), at = `/purchase-orders/${p.id}`, got = (qty: number, itemId = a.id) => ({ supplierInvoice: 'SI-1', lines: [{ itemId, qty }] })
  assert.deepEqual([p.status, p.total], ['Draft', 92.5])
  await refused(404, 'GET', at, manager); await refused(422, 'POST', `${at}/receive`, owner, got(1), /Place the order/)
  await ok('POST', `${at}/place`, owner)
  const rush = await Promise.all([1, 2].map(() => call('POST', `${at}/receive`, owner, got(6))))
  assert.deepEqual(rush.map((r) => r.status).sort(), [200, 422])
  assert.deepEqual([(await ok('GET', at, owner)).status, await owed(), (await stockOf(a.id, 'central')).qty], ['Part received', 24, 6])
  await ok('POST', `${at}/receive`, owner, { supplierInvoice: 'SI-2', lines: [{ itemId: a.id, qty: 4 }, { itemId: b.id, qty: 5 }] })
  assert.deepEqual([(await ok('GET', at, owner)).status, await owed()], ['Received', 92.5])
  await refused(422, 'POST', `${at}/cancel`, owner, { reason: 'Late' })
  const q = await buy({ lines: [{ itemId: a.id, qty: 30, unitCost: 8 }] })
  await ok('POST', `/purchase-orders/${q.id}/receive`, owner, { supplierInvoice: 'SI-3', lines: [{ itemId: a.id, qty: 10 }] })
  assert.equal((await stockOf(a.id, 'central')).unitCost, 6, 'average of 10 at ₹4 and 10 at ₹8')
  assert.equal((await ok('POST', `/purchase-orders/${q.id}/cancel`, owner, { reason: 'Not needed' })).status, 'Cancelled')
  await refused(422, 'POST', `/suppliers/${s.id}/payments`, owner, { amount: 172.51, ref: 'NEFT 1' }, /Only ₹172.5/)
  assert.equal((await ok('POST', `/suppliers/${s.id}/payments`, owner, { amount: 172.5, ref: 'NEFT 1' })).payable, 0)
})
test('Central supplies the Hub and the Hub supplies its Spoke', async () => {
  const i = await newItem(), spare = await newItem({ category: 'Spare' })
  const p = await buy({ lines: [{ itemId: i.id, qty: 20, unitCost: 3 }] }); await ok('POST', `/purchase-orders/${p.id}/receive`, owner, { supplierInvoice: 'S', lines: [{ itemId: i.id, qty: 20 }] })
  await refused(422, 'POST', '/stock/requests', spoke, { itemId: spare.id, toId: 'koc-s1', qty: 1 }, /packaging and consumables/); await refused(403, 'POST', '/stock/requests', spoke, { itemId: i.id, toId: 'koc-s2', qty: 1 })
  const a = await ok('POST', '/stock/requests', hub, { itemId: i.id, toId: 'koc-hub', qty: 12 }), at = `/stock/requests/${a.id}`
  assert.equal(a.fromId, 'central'); assert.equal((await unread(owner, 'Approval required')).some((n: any) => n.body.includes(a.code)), true)
  await refused(403, 'POST', `${at}/decide`, manager, { approved: true }); await refused(422, 'POST', `${at}/dispatch`, owner)
  await ok('POST', `${at}/decide`, owner, { approved: true }); await ok('POST', `${at}/dispatch`, owner); await refused(422, 'POST', `${at}/dispatch`, owner)
  assert.deepEqual([(await stockOf(i.id, 'central')).qty, await stockOf(i.id, 'koc-hub')], [8, undefined])
  await refused(404, 'POST', `${at}/receive`, spoke); await ok('POST', `${at}/receive`, hub)
  const h = await stockOf(i.id, 'koc-hub'); assert.deepEqual([h.qty, h.unitCost], [12, 3])
  const b = await ok('POST', '/stock/requests', spoke, { itemId: i.id, toId: 'koc-s1', qty: 50 })
  assert.equal(b.fromId, 'koc-hub'); await refused(404, 'POST', `/stock/requests/${b.id}/decide`, tvm, { approved: true })
  await ok('POST', `/stock/requests/${b.id}/decide`, manager, { approved: true }); await refused(422, 'POST', `/stock/requests/${b.id}/dispatch`, manager, undefined, /Only 12/)
  const c = await ok('POST', '/stock/requests', spoke, { itemId: i.id, toId: 'koc-s1', qty: 2 }); await refused(400, 'POST', `/stock/requests/${c.id}/decide`, manager, { approved: false }); assert.equal((await ok('POST', `/stock/requests/${c.id}/decide`, manager, { approved: false, note: 'Too soon' })).status, 'Rejected')
})

test('staff hear about their own place, and can only mark their own as read', async () => {
  const o = await labelled({ garment: { service: 'Steam Iron' } }), id = o.ids[0]!, code = o.garments[0].code
  assert.ok((await unread(production, 'Quotation approved')).length); assert.equal((await unread(tvm, 'Quotation approved')).length, 0)
  await toQc(o.ids)
  const fail = () => ok('POST', `/garments/${id}/qc`, production, { passed: false, reason: 'Odour' }), told = async () => (await unread(manager, 'QC escalation')).filter((n: any) => n.body.startsWith(code)).length
  await fail(); assert.equal(await told(), 0)
  await ok('POST', `/garments/${id}/reprocess`, production, { to: 'Finishing / Ironing' }); await ok('POST', '/production/move', production, { garmentIds: [id], from: 'Finishing / Ironing' }); await fail()
  assert.equal(await told(), 1)
  const [n] = await unread(manager, 'QC escalation')
  assert.deepEqual(await ok('POST', '/notifications/read', care, { ids: [n.id] }), { read: 0 }); assert.deepEqual(await ok('POST', '/notifications/read', manager, { ids: [n.id] }), { read: 1 })
  await ok('POST', '/notifications/read', manager, {}); assert.equal((await ok('GET', '/notifications', manager)).unread, 0)
})
test('without WhatsApp nothing is sent, and the OTP is read out by the office', async () => {
  const o = await onTheRoad({ whatsappConsent: true }), code = (await order(o.id)).code, mine = (await history(`&q=${code}`))
  assert.deepEqual([...new Set(mine.map((n) => n.status))], ['Not sent']); assert.equal(mine.some((n) => n.event === 'Delivery OTP'), false)
  const r = await ok('POST', `${o.at}/otp`, care)
  assert.deepEqual([r.sent, /^\d{6}$/.test(r.otp)], [false, true]); assert.equal(await flush(), 0)
  await refused(422, 'POST', `/notifications/${mine[0].id}/retry`, owner, undefined, /not connected/)
})
test('with WhatsApp the OTP goes only to the customer', async () => {
  connect()
  await flush(); sent.length = 0
  const o = await onTheRoad({ whatsappConsent: true }), code = (await order(o.id)).code
  assert.equal(await flush() > 0, true)
  const m = sent.find((x) => x.template.name === 'delivery_otp'), otp = m.template.components[0].parameters[0].text
  assert.match(otp, /^\d{6}$/); assert.match(m.to, /^9198000\d{5}$/); assert.deepEqual([m.url, m.auth], ['/55/messages', 'Bearer test-token'])
  assert.deepEqual(sent.find((x) => x.template.name === 'out_for_delivery').template.components[0].parameters, [{ type: 'text', text: code }])
  const kept = JSON.stringify([await history(), await db.many('SELECT * FROM notifications')])
  assert.equal(kept.includes(otp), false); assert.equal((await db.one<{ n: number }>('SELECT count(*) AS n FROM notifications WHERE secret IS NOT NULL'))!.n, 0)
  sent.length = 0
  const r = await ok('POST', `${o.at}/otp`, care); assert.deepEqual(Object.keys(r).sort(), ['mobile', 'sent'])
  await flush(); const second = sent.find((x) => x.template.name === 'delivery_otp').template.components[0].parameters[0].text
  if (second !== otp) await refused(422, 'POST', `${o.at}/confirm`, rider, { otp, receivedBy: 'Asha' }, /does not match/)
  assert.equal((await ok('POST', `${o.at}/confirm`, rider, { otp: second, receivedBy: 'Asha' })).status, 'Delivered')
  const p = await onTheRoad(); await flush(); assert.equal((await history(`&q=${(await order(p.id)).code}`)).length, 0, 'no consent, no message')
  assert.equal((await ok('POST', `${p.at}/otp`, care)).sent, false)
  connect(false)
})
test('a failed message is tried again, and a refused one is not', async () => {
  connect(); await flush()
  const ask = async () => { const c = await agreed(), p = await ok('POST', '/pickups', care, { customerId: c.id, addressId: c.addresses[0].id, services: ['Dry Clean'], scheduledAt: later() }); await ok('POST', `/pickups/${p.id}/assign`, care, { riderId: 'e11', scheduledAt: later(4) }); return async () => (await history(`&q=${p.code}`))[0] }
  answer = 500; const a = await ask(); await flush()
  assert.deepEqual([(await a()).status, (await a()).tries], ['Retrying', 1]); assert.equal(await flush(), 0, 'waits before trying again')
  answer = 200; await db.many('UPDATE notifications SET next_try_at = now() WHERE next_try_at IS NOT NULL'); await flush(); assert.equal((await a()).status, 'Sent')
  answer = 400; const b = await ask(); await flush(); assert.deepEqual([(await b()).status, (await b()).error], ['Failed', 'WhatsApp 400: Bad template'])
  answer = 200; await refused(403, 'POST', `/notifications/${(await b()).id}/retry`, manager); await ok('POST', `/notifications/${(await b()).id}/retry`, owner); await flush(); assert.equal((await b()).status, 'Sent')
  const c = await ask(); await db.many(`UPDATE notifications SET at = now() - interval '13 hours' WHERE status = 'Queued'`); await flush(); assert.equal((await c()).error, 'Too old to send.')
  connect(false)
})
test('wording uses only known fields, and reminders go once a day', async () => {
  const at = '/notification-rules/Order%20ready', body = { template: 'Good news: {{order_id}} is ready.', whatsapp: true, push: true }
  await refused(403, 'PUT', at, manager, body); await refused(422, 'PUT', at, owner, { ...body, template: 'Hi {{name}}' }, /not available/); await refused(422, 'PUT', '/notification-rules/Low%20stock', owner, { ...body, template: 'x' }, /app only/); await ok('PUT', at, owner, body)
  const c = await agreed(), o = await labelled({ ...IRON, customer: c }); await pack(o)
  const x = await order(o.id); assert.equal((await history(`&q=${x.code}`)).some((n) => n.body === `Good news: ${x.code} is ready.`), true)
  const remind = `/invoices/${x.invoice.id}/remind`
  await refused(422, 'POST', remind, hub, undefined, /Nothing is due/); await ok('POST', `/invoices/${x.invoice.id}/issue`, hub); await refused(422, 'POST', remind, hub, undefined, /not connected/)
  connect(); await ok('POST', remind, hub); await refused(422, 'POST', remind, hub, undefined, /already sent/); connect(false)
})

test('open work has the right stage, and limits make it overdue', async () => {
  const o = await ok('POST', '/orders/walk-in', hub, walkIn(await someone())), find = async (by = manager) => (await ok('GET', `/work-items?q=${o.code}`, by)).rows[0], rule = '/sla-rules/Inspection'
  assert.deepEqual([(await find()).stage, (await find()).state, (await find()).responsible], ['Inspection', 'No limit set', 'Anjali Menon']); assert.equal(await find(tvm), undefined); assert.equal(await find(spoke), undefined)
  await refused(403, 'PUT', rule, manager, { targetMins: 60, warningMins: null }); await refused(400, 'PUT', rule, owner, { targetMins: 60, warningMins: 60 }); await refused(404, 'PUT', '/sla-rules/Nothing', owner, { targetMins: 60, warningMins: null })
  // Open day and night, so that the result does not depend on when the test runs.
  await db.many('DELETE FROM holidays'); await db.many(`UPDATE working_hours SET closed = false, open = '00:00', close = '23:59'`)
  await ok('PUT', rule, owner, { targetMins: 60, warningMins: 20 }); assert.equal((await find()).state, 'On track')
  const age = (m: number) => db.many(`UPDATE orders SET stage_since = now() - make_interval(mins => $2) WHERE id = $1`, [o.id, m])
  await age(50); assert.equal((await find()).state, 'Approaching limit'); await age(61); assert.equal((await find()).state, 'Overdue')
  const all = await ok('GET', '/work-items?state=Overdue&stage=Inspection', manager); assert.equal(all.total, all.stages.find((s: any) => s.stage === 'Inspection').overdue)
  await ok('PUT', rule, owner, { targetMins: null, warningMins: null })
  const s = await ok('POST', '/orders/walk-in', spoke, walkIn(await someone(), { locationId: 'koc-s1' })), w = (await ok('GET', `/work-items?q=${s.code}`, spoke)).rows[0]
  assert.deepEqual([w.stage, w.action], ['Hub inward', 'Schedule a transfer'])
  await ok('POST', `/orders/${o.id}/cancel`, manager, { reason: 'Test' }); assert.equal(await find(), undefined)
})
test('revenue leaves out tax and credit notes, and every view adds up to the same total', async () => {
  const total = async (q = '') => (await ok('GET', `/reports/orders?by=city${q}`, owner)).total, before = await total(), round = (v: number) => Math.round(v * 100) / 100
  await ok('PATCH', '/company', owner, { cgstRate: 9, sgstRate: 9 })
  const o = await labelled(IRON); await pack(o)
  const inv = (await order(o.id)).invoice.id; await ok('POST', `/invoices/${inv}/issue`, hub); await ok('PATCH', '/company', owner, { cgstRate: null, sgstRate: null })
  assert.equal(round((await total()).revenue - before.revenue), 100.2)
  const n = await ok('POST', '/credit-notes', owner, { invoiceId: inv, amount: 59.12, reason: 'Half' }); await ok('POST', `/credit-notes/${n.id}/issue`, owner)
  assert.equal(round((await total()).revenue - before.revenue), 50.1)
  const now = await total()
  for (const by of ['city', 'hub', 'receivedAt', 'type', 'intake', 'fulfilment', 'stage', 'service']) { const r = await ok('GET', `/reports/orders?by=${by}`, owner); assert.deepEqual([round(r.rows.reduce((s: number, x: any) => s + x.revenue, 0)), r.rows.reduce((s: number, x: any) => s + x.orders, 0)], [now.revenue, now.orders], by) }
  for (const q of ['', '?split=type', '?from=2026-01-01&to=2026-12-31'.replace(/2026/g, String(new Date().getFullYear()))]) { const t = await ok('GET', `/reports/trend${q}`, owner); assert.equal(round(t.points.reduce((s: number, x: any) => s + x.revenue, 0)), now.revenue, q) }
  const f = await ok('GET', '/reports/finance', owner), koc = f.cities.find((c: any) => c.key === 'koc'); assert.ok(f.company.supplierPayable > 0); assert.deepEqual([koc.tax, f.creditNotes.taxable], [18.04, 50.1])
  const c = await ok('GET', '/reports/customers?limit=1', owner); assert.equal(c.total, now.customers); assert.equal(Object.values(c.ordersPerCustomer as Record<string, number>).reduce((a, b) => a + b, 0), now.customers)
  assert.equal(round((await ok('GET', '/reports/localities', owner)).rows.reduce((s: number, x: any) => s + x.revenue, 0)), now.revenue)
})
test('reports stay inside the reader’s city, and the dashboard hides money from those who may not see it', async () => {
  assert.equal((await ok('GET', '/reports/orders?by=city&cityId=koc', tvm)).total.orders, 0)
  const f = await ok('GET', '/reports/finance', manager); assert.deepEqual([f.cities.map((c: any) => c.key), f.company], [['koc'], undefined])
  await refused(422, 'GET', '/reports/orders?by=city&from=2026-02-01&to=2026-01-01', owner); await refused(400, 'GET', '/reports/orders?by=name', owner)
  const d = await ok('GET', '/dashboard', production), m = await ok('GET', '/dashboard', manager)
  assert.deepEqual(['revenue' in d, 'outstanding' in d, 'revenue' in d.trend[0]], [false, false, false]); assert.ok(m.revenue > 0); assert.equal(m.trend.length, 30)
  assert.equal(m.openByStage.reduce((s: number, x: any) => s + x.orders, 0), (await db.one<{ n: number }>(`SELECT count(*) AS n FROM orders WHERE city_id = 'koc' AND closed_at IS NULL`))!.n)
  const q = await ok('GET', '/reports/production', manager); assert.ok(q.qc.passed >= q.qc.passedFirstTime && q.qc.passedFirstTime > 0); assert.equal(q.qc.failed, 2)
  const del = await ok('GET', '/reports/deliveries', manager); assert.deepEqual([del.total.delivered, del.total.firstAttempt], [1, 1])
  await ok('GET', '/reports/pickups', manager); assert.ok((await ok('GET', '/reports/inventory', manager)).losses.length)
})
test('exports are safe to open, stay in scope and are audited', async () => {
  assert.deepEqual([cell('=1+1'), cell(-5), cell('a,"b"'), cell(null)], [`'=1+1`, '-5', '"a,""b"""', ''])
  const get = async (name: string, token: string) => { const r = await fetch(`${await app.getUrl()}/api/exports/${name}`, { headers: { authorization: `Bearer ${token}` } }); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() } }
  await ok('POST', '/customers', care, customer({ name: '=HYPERLINK("x")' }))
  for (const name of ['orders', 'pickups', 'deliveries', 'invoices', 'credit-notes', 'expenses', 'stock-movements']) { const r = await get(name, manager); assert.equal(r.status, 200, `${name} ${r.text}`); assert.match(r.type!, /text\/csv/); assert.equal(name !== 'orders' || !r.text.includes('WL-TVM'), true) }
  assert.equal((await get('payments', manager)).status, 422, 'nothing to export'); assert.equal((await get('constructor', owner)).status, 404); assert.equal((await get('orders', care)).status, 403)
  const [log] = await ok('GET', '/audit-logs?area=Export', owner); assert.deepEqual([log.entity, log.actor], ['stock-movements', 'Anjali Menon'])
})
