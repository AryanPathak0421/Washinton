/** Online payments against a pretend Razorpay, the invoice PDF, and time limits that count working time only. */
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { OnlineService } from '../src/finance/online.js'
import { invoicePdf } from '../src/finance/pdf.js'
import { app, base, call, db, labelled, ok, order, pack, refused, someone, start, stop, who } from './support.js'

let fake: Server, made = 0
const orders = new Map<string, any>(), payments = new Map<string, any>(), captured: string[] = [], hmac = (secret: string, v: string) => createHmac('sha256', secret).update(v).digest('hex')
before(async () => {
  await start()
  fake = createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d }).on('end', () => {
    const [, kind, id = '', action] = q.url!.split('/'), send = (v: unknown, s = 200) => r.writeHead(s, { 'content-type': 'application/json' }).end(JSON.stringify(v))
    if (q.headers.authorization !== `Basic ${Buffer.from('key:secret').toString('base64')}`) return send({}, 401)
    if (kind === 'orders' && q.method === 'POST') { const o = { id: `order_${++made}`, ...JSON.parse(b) }; orders.set(o.id, o); return send(o) }
    if (kind === 'orders') return send({ items: [...payments.values()].filter((p) => p.order_id === id) })
    const p = payments.get(id); if (!p) return send({}, 404)
    if (action === 'capture') { captured.push(id); p.status = 'captured' }
    send(p)
  }) })
  await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done))
  process.env.RAZORPAY_API_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`; process.env.RAZORPAY_WEBHOOK_SECRET = 'hook'; connect()
})
after(async () => { fake?.close(); await stop() })
const connect = (on = true) => { for (const [k, v] of Object.entries({ RAZORPAY_KEY_ID: 'key', RAZORPAY_KEY_SECRET: 'secret' })) if (on) process.env[k] = v; else delete process.env[k] }
/** An issued invoice of ₹100.20 and its customer link. */
async function bill() {
  const o = await labelled({ garment: { service: 'Steam Iron' } }); await pack(o)
  const id = (await order(o.id)).invoice.id, v = await ok('POST', `/invoices/${id}/issue`, who.hub), path = (await ok('GET', `/invoices/${id}/link`, who.hub)).path
  return { orderId: o.id, id, code: v.code, url: `/public/invoices/${path.slice(3)}`, now: () => ok('GET', `/invoices/${id}`, who.owner) }
}
const open = async (b: { url: string }) => (await call('POST', `${b.url}/pay`)).body
function pay(orderId: string, o: object = {}) { const p = { id: `pay_${orderId}`, order_id: orderId, status: 'captured', amount: orders.get(orderId).amount, currency: 'INR', ...o }; payments.set(p.id, p); return p }
const confirm = (orderId: string, paymentId: string, signature = hmac('secret', `${orderId}|${paymentId}`)) => call('POST', '/payments/online/confirm', undefined, { orderId, paymentId, signature })
async function hook(p: any, secret = 'hook') { const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: p } } }); return (await fetch(`${base}/api/payments/razorpay/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': hmac(secret, body) }, body })).status }

test('an online payment is recorded once, whichever way the news arrives', async () => {
  const b = await bill(), s = await open(b); assert.deepEqual([s.keyId, s.amount, s.description], ['key', 10020, b.code])
  assert.equal((await open(b)).orderId, s.orderId); assert.ok(!JSON.stringify(s).includes('secret'))
  const p = pay(s.orderId, { status: 'authorized' })
  assert.equal((await confirm(s.orderId, p.id, 'wrong')).status, 401); assert.equal(await hook(p, 'other'), 401); assert.equal((await b.now()).paid, 0)
  const all = await Promise.all([confirm(s.orderId, p.id), hook(p), confirm(s.orderId, p.id), app.get(OnlineService).sweep()])
  assert.deepEqual([all[0].body.status, all[1], all[2].body.status], ['Paid', 200, 'Paid']); assert.ok(captured.includes(p.id))
  const v = await b.now(); assert.deepEqual([v.status, v.paid, v.payments.length, v.payments[0].splits[0].method, v.payments[0].splits[0].ref], ['Paid', 100.2, 1, 'Online', p.id])
  assert.equal((await order(b.orderId)).release.ok, true); assert.equal((await call('POST', `${b.url}/pay`)).status, 422)
})
test('a payment that is not finished, or does not match, changes nothing', async () => {
  const b = await bill(), s = await open(b)
  for (const bad of [{ status: 'failed' }, { status: 'captured', amount: 100 }, { status: 'captured', currency: 'USD' }, { status: 'captured', order_id: 'order_other' }]) { const p = pay(s.orderId, bad); assert.equal((await confirm(s.orderId, p.id)).body.status, 'Waiting', JSON.stringify(bad)) }
  assert.equal((await b.now()).paid, 0); assert.equal((await confirm('order_unknown', 'pay_1')).body.status, 'Waiting')
})
test('money that arrives after the invoice was paid at the counter is kept in view', async () => {
  const b = await bill(), s = await open(b); await ok('POST', `/invoices/${b.id}/payments`, who.hub, { splits: [{ method: 'Cash', amount: 100.2 }] })
  const p = pay(s.orderId); assert.equal((await confirm(s.orderId, p.id)).body.status, 'To check'); assert.equal((await b.now()).paid, 100.2)
  const row = (await ok('GET', '/online-payments?status=To%20check', who.manager)).rows.find((x: any) => x.gatewayPaymentId === p.id)
  assert.equal((await ok('GET', '/online-payments?status=To%20check', who.tvm)).total, 0)
  assert.ok((await ok('GET', '/notifications', who.manager)).rows.some((n: any) => n.title === 'Online payment to check'))
  await refused(422, 'POST', `/online-payments/${row.id}/settle`, who.hub, { note: 'x' }); await refused(404, 'POST', `/online-payments/${row.id}/settle`, who.tvm, { note: 'x' })
  assert.equal((await ok('POST', `/online-payments/${row.id}/settle`, who.manager, { note: 'Refunded in Razorpay' })).status, 'Settled'); await refused(422, 'POST', `/online-payments/${row.id}/settle`, who.manager, { note: 'Again' })
})
test('a payment nobody confirmed is found by asking the gateway', async () => {
  const b = await bill(), s = await open(b); pay(s.orderId); await db.many(`UPDATE online_payments SET created_at = now() - interval '10 minutes' WHERE gateway_order_id = $1`, [s.orderId])
  assert.ok(await app.get(OnlineService).sweep()); assert.equal((await b.now()).status, 'Paid')
})
test('without a gateway the link still shows the invoice, but offers no payment', async () => {
  const b = await bill(); connect(false)
  const v = (await call('GET', b.url)).body; assert.deepEqual([v.code, v.due, v.canPay], [b.code, 100.2, false]); assert.equal((await call('POST', `${b.url}/pay`)).status, 503); connect()
})
test('the invoice PDF is a complete file, on as many pages as it needs', async () => {
  const b = await bill(), get = (p: string, t?: string) => fetch(`${base}/api${p}`, { headers: t ? { authorization: `Bearer ${t}` } : {} })
  for (const r of [await get(`/invoices/${b.id}/pdf`, who.hub), await get(`${b.url}/pdf`)]) { assert.equal(r.headers.get('content-type'), 'application/pdf'); const s = Buffer.from(await r.arrayBuffer()).toString('latin1'); assert.ok(s.startsWith('%PDF-1.4') && s.endsWith('%%EOF\n') && s.includes(b.code) && s.includes('100.20')) }
  assert.equal((await get(`/invoices/${b.id}/pdf`, who.rider)).status, 403)
  const lines = Array.from({ length: 120 }, (_, i) => ({ orderCode: 'WL-1', garment: `Shirt (${i})`, service: 'Dry \\ Clean', qty: 1, amount: 1 }))
  const s = invoicePdf({ code: 'INV-1', status: 'Paid', issuedAt: new Date(), dueAt: null, taxable: 120, total: 141.6, paid: 0, refunded: 0, credited: 0, due: 141.6, tax: { cgstRate: 9, sgstRate: 9, cgst: 10.8, sgst: 10.8 }, seller: { brandName: 'Washinton ₹' }, buyer: { name: 'അനു', address: 'x'.repeat(300) }, orders: [{ code: 'WL-1', amount: 120 }], lines, creditNotes: [] }).toString('latin1')
  assert.match(s, /\/Count 4|\/Count 3/); assert.ok(s.includes('Shirt \\(119\\), Dry \\\\ Clean') && s.includes('TAX INVOICE'))
  // Every object starts exactly where the table at the end says.
  const start = Number(/startxref\n(\d+)/.exec(s)![1]); assert.ok(s.startsWith('xref', start)); s.slice(start).match(/^\d{10} 00000 n/gm)!.forEach((x, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, Number(x.slice(0, 10)))))
})
test('time limits stand still outside working hours and on holidays', async () => {
  const due = async (from: string, mins: number, place = 'koc-hub') => (await db.one<{ at: Date }>('SELECT working_due($1, $2, $3, $4) AS at', [place, 'koc', `${from}+05:30`, mins]))!.at?.toISOString(), at = (s: string) => new Date(`${s}+05:30`).toISOString()
  // Monday to Friday 9 to 7, Saturday to 5, Sunday closed. 1 March 2027 is a Monday.
  await db.many('DELETE FROM holidays')
  assert.equal(await due('2027-03-01T10:00', 60), at('2027-03-01T11:00')); assert.equal(await due('2027-03-01T18:30', 60), at('2027-03-02T09:30')); assert.equal(await due('2027-03-01T05:00', 60), at('2027-03-01T10:00'))
  assert.equal(await due('2027-03-06T16:30', 60), at('2027-03-08T09:30')); assert.equal(await due('2027-03-01T09:00', 600), at('2027-03-01T19:00')); assert.equal(await due('2027-03-01T10:00', 1200), at('2027-03-03T10:00'))
  await ok('POST', '/holidays', who.owner, { name: 'Kochi day', date: '2027-03-02', kind: 'Holiday', placeId: 'koc' })
  assert.equal(await due('2027-03-01T18:30', 60), at('2027-03-03T09:30'))
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => ({ day, closed: false, open: '00:00', close: '23:59' }))
  await ok('PUT', '/working-hours/koc-s1', who.owner, { days }); assert.equal(await due('2027-03-03T23:30', 60, 'koc-s1'), at('2027-03-04T00:30')); assert.equal(await due('2027-03-03T23:30', 60), at('2027-03-04T10:00'))
  await ok('PUT', '/working-hours/koc-s1', who.owner, { days: days.map((d) => ({ ...d, closed: true })) }); assert.equal(await due('2027-03-03T23:30', 60, 'koc-s1'), at('2027-03-04T00:30'))
  assert.equal((await db.one<{ at: unknown }>(`SELECT working_due('koc-hub', 'koc', now(), NULL) AS at`))!.at, null)
  assert.ok(await someone())
})
