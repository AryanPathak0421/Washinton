/** Invoices, payments, refunds, expenses and cash through the real API. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { B2B, IRON, call, customer, db, labelled, ok, order, pack, refused, someone, start, stop, who } from './support.js'

let owner: string, manager: string, tvm: string, care: string, hub: string, spoke: string, production: string, rider: string
before(async () => { await start(); ({ owner, manager, tvm, care, hub, spoke, production, rider } = who) })
after(stop)

/** A Ready order. Two garments cost ₹100.20. */
async function ready(c?: any) { const o = await labelled({ ...IRON, customer: c ?? (await someone()) }); await pack(o); return { ...o, invoice: (await order(o.id)).invoice as { id: string; code: string | null } } }
async function issued(c?: any) { const o = await ready(c); await ok('POST', `/invoices/${o.invoice.id}/issue`, hub); return { ...o, at: `/invoices/${o.invoice.id}` } }
const cash = (amount: number, o: object = {}) => ({ splits: [{ method: 'Cash', amount }], ...o }), upi = (amount: number) => ({ splits: [{ method: 'UPI', amount, ref: 'UPI-1' }] })
const drawerOf = async (id = 'koc-hub') => (await ok('GET', '/cash-drawers', owner)).find((d: any) => d.locationId === id)
const collect = (id: string) => call('POST', `/orders/${id}/collect`, hub, { mobileVerified: true, collector: 'Asha', count: 2 })
const rates = (cgstRate: number | null, sgstRate: number | null) => ok('PATCH', '/company', owner, { cgstRate, sgstRate })
const refundOf = (orderId: string, amount: number, kind = 'Refund') => ({ orderId, kind, amount, reason: 'Button lost' })

test('billing routes need sign-in and the right role', async () => {
  for (const p of ['/invoices', '/payments', '/credit-notes', '/refunds', '/expenses', '/cash-drawers', '/cash-closings', '/b2b-credit', '/prepaid-ledger', '/invoices/unbilled']) { assert.equal((await call('GET', p)).status, 401, p); await refused(403, 'GET', p, rider); await refused(403, 'GET', p, production) }
  const { at } = await issued()
  await refused(404, 'GET', at, tvm); await refused(404, 'GET', at, spoke); await refused(404, 'POST', `${at}/payments`, tvm, upi(1))
})
test('a retail order gets one draft, and issuing fixes its number, tax and parties', async () => {
  const o = await ready(), at = `/invoices/${o.invoice.id}`
  assert.equal(o.invoice.code, null)
  await refused(422, 'POST', `${at}/payments`, hub, upi(50), /Issue the invoice/)
  await rates(9, 9)
  const both = await Promise.all([1, 2].map(() => call('POST', `${at}/issue`, hub)))
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 422])
  const v = await ok('GET', at, hub)
  assert.match(v.code, /^INV-\d{4}-\d{4}$/)
  assert.deepEqual([v.taxable, v.tax.cgst, v.tax.sgst, v.total, v.due, v.status], [100.2, 9.02, 9.02, 118.24, 118.24, 'Issued'])
  assert.deepEqual([(await order(o.id)).amount, v.seller.brandName, v.buyer.name, v.lines[0].qty], [118.24, 'Washinton', 'Test Customer', 2])
  await rates(null, null)
  assert.equal((await ok('GET', at, hub)).total, 118.24)
})
test('invoice numbers have no gaps and no repeats', async () => {
  const drafts = []
  for (let i = 0; i < 4; i++) drafts.push(await ready())
  const codes = (await Promise.all(drafts.map((d) => ok('POST', `/invoices/${d.invoice.id}/issue`, hub)))).map((v) => Number(v.code.split('-')[2])).sort((a, b) => a - b)
  assert.deepEqual(codes, codes.map((_, i) => codes[0]! + i))
  await assert.rejects(db.many(`UPDATE invoices SET credited = total + 1 WHERE id = $1`, [drafts[0]!.invoice.id]))
})
test('payments never exceed the bill, and full payment releases the order', async () => {
  const o = await issued(), at = `${o.at}/payments`
  assert.equal((await collect(o.id)).status, 422)
  await refused(400, 'POST', at, hub, { splits: [{ method: 'UPI', amount: 10 }] }); await refused(422, 'POST', at, hub, upi(100.21), /Only ₹100.2/)
  await refused(422, 'POST', at, manager, cash(10), /drawer/)
  const before = (await drawerOf()).receipts, requestId = randomUUID(), body = { splits: [{ method: 'Cash', amount: 40.1 }, { method: 'Card', amount: 20, ref: 'C1' }], requestId }
  const twice = await Promise.all([ok('POST', at, hub, body), ok('POST', at, hub, body)])
  assert.equal(twice[0].payment.id, twice[1].payment.id)
  assert.deepEqual([twice[1].invoice.status, twice[1].invoice.due], ['Part paid', 40.1])
  assert.equal(Math.round(((await drawerOf()).receipts - before) * 100), 4010, 'only the cash part reaches the drawer')
  const rush = await Promise.all([1, 2].map(() => call('POST', at, hub, upi(40.1))))
  assert.deepEqual(rush.map((r) => r.status).sort(), [201, 422])
  assert.equal((await ok('GET', o.at, hub)).status, 'Paid'); assert.equal((await collect(o.id)).status, 200)
  assert.equal((await ok('GET', '/payments?q=C1&method=Card', hub)).total, 1)
})
test('a Spoke takes payment for its own order into its own drawer', async () => {
  const c = await someone(), o = await issued(c)
  await ok('POST', `/orders/${o.id}/fulfilment`, hub, { fulfilment: 'Spoke Collection', destinationId: 'koc-s1', customerConfirmed: true })
  const r = await ok('POST', `${o.at}/payments`, spoke, cash(100.2))
  assert.equal(r.payment.locationId, 'koc-s1'); assert.equal((await drawerOf('koc-s1')).receipts, 100.2)
})
test('prepaid money is topped up, spent once, and only by retail customers', async () => {
  const c = await someone(), o = await issued(c), top = `/customers/${c.id}/top-ups`
  await refused(400, 'POST', top, hub, { amount: 100, method: 'UPI' }); await refused(403, 'POST', top, care, { amount: 100, method: 'Cash' })
  assert.equal((await ok('POST', top, hub, { amount: 60, method: 'UPI', ref: 'T1' })).prepaidBalance, 60)
  const use = (amount: number) => ({ splits: [{ method: 'Prepaid', amount }] })
  await refused(422, 'POST', `${o.at}/payments`, hub, use(70), /₹60/)
  const rush = await Promise.all([1, 2].map(() => call('POST', `${o.at}/payments`, hub, use(50))))
  assert.deepEqual(rush.map((r) => r.status).sort(), [201, 422])
  const l = await ok('GET', `/prepaid-ledger?customerId=${c.id}`, hub)
  assert.deepEqual(l.rows.map((t: any) => [t.type, t.amount, t.balanceAfter]), [['Redeemed', -50, 10], ['Top-up', 60, 60]])
  await refused(422, 'POST', `/customers/${(await someone({}, B2B)).id}/top-ups`, hub, { amount: 10, method: 'Cash' }, /retail/)
})
test('B2B orders are invoiced together after delivery, on credit terms', async () => {
  const c = await someone({}, B2B), a = await ready(c), b = await ready(c)
  assert.equal(a.invoice, null)
  await ok('PUT', `/customers/${c.id}/credit-terms`, manager, { creditLimit: 150, paymentTermsDays: 30, billingCycle: 'Monthly' })
  await refused(422, 'POST', '/invoices/periodic', hub, { customerId: c.id, cityId: 'koc' }, /no delivered orders/)
  assert.equal((await collect(a.id)).status, 200); assert.equal((await collect(b.id)).status, 200)
  await refused(422, 'PUT', `/customers/${c.id}`, manager, customer(), /invoice this customer/)
  assert.deepEqual((await ok('GET', '/invoices/unbilled', hub)).filter((x: any) => x.customerId === c.id).map((x: any) => [x.orders, x.amount]), [[2, 200.4]])
  await refused(403, 'POST', '/invoices/periodic', tvm, { customerId: c.id, cityId: 'koc' })
  const rush = await Promise.all([1, 2].map(() => call('POST', '/invoices/periodic', hub, { customerId: c.id, cityId: 'koc' })))
  assert.equal(rush.filter((r) => r.status === 201).length, 1)
  let v = rush.find((r) => r.status === 201)!.body
  assert.equal((await ok('POST', `/invoices/${v.id}/cancel`, hub)).status, 'Cancelled')
  v = await ok('POST', '/invoices/periodic', hub, { customerId: c.id, cityId: 'koc' })
  v = await ok('POST', `/invoices/${v.id}/issue`, hub)
  assert.deepEqual([v.kind, v.total, v.orders.length, Math.round((Date.parse(v.dueAt) - Date.parse(v.issuedAt)) / 86_400_000)], ['B2B periodic', 200.4, 2, 30])
  await refused(422, 'POST', `/invoices/${v.id}/cancel`, hub)
  assert.equal((await ok('GET', '/b2b-credit', manager)).find((x: any) => x.customerId === c.id).status, 'Over limit')
})
test('a credit note lowers the bill, within the invoice total', async () => {
  const o = await issued()
  await refused(403, 'POST', '/credit-notes', manager, { invoiceId: o.invoice.id, amount: 20, reason: 'Late' })
  await refused(422, 'POST', '/credit-notes', owner, { invoiceId: o.invoice.id, amount: 100.21, reason: 'Late' }, /Only ₹100.2/)
  const n = await ok('POST', '/credit-notes', owner, { invoiceId: o.invoice.id, amount: 20.2, reason: 'Late' })
  assert.deepEqual([n.code, (await ok('GET', o.at, hub)).due], [null, 100.2])
  await refused(422, 'POST', '/credit-notes', owner, { invoiceId: o.invoice.id, amount: 90, reason: 'Again' }, /Only ₹80/)
  assert.match((await ok('POST', `/credit-notes/${n.id}/issue`, owner)).code, /^CN-\d{4}-0001$/)
  await refused(422, 'POST', `/credit-notes/${n.id}/cancel`, owner)
  assert.equal((await ok('GET', o.at, hub)).due, 80); assert.equal((await order(o.id)).release.due, 80)
  await ok('POST', `${o.at}/payments`, hub, upi(80)); assert.equal((await collect(o.id)).status, 200)
})
test('a refund needs the Owner, brings its credit note, and is paid once', async () => {
  const c = await someone(), o = await issued(c)
  await refused(422, 'POST', '/refunds', care, refundOf(o.id, 10), /Nothing is left/)
  await ok('POST', `${o.at}/payments`, hub, upi(100.2)); await collect(o.id)
  const r = await ok('POST', '/refunds', care, refundOf(o.id, 60)), at = `/refunds/${r.id}`
  await refused(422, 'POST', '/refunds', care, refundOf(o.id, 50), /Only ₹40.2/)
  await refused(403, 'POST', `${at}/decide`, manager, { approved: true }); await refused(400, 'POST', `${at}/decide`, owner, { approved: false }); await refused(422, 'POST', `${at}/pay`, hub, { method: 'Cash' }, /approved/)
  await ok('POST', `${at}/decide`, owner, { approved: true })
  let v = await ok('GET', o.at, hub)
  assert.deepEqual([v.credited, v.owed, v.due, v.creditNotes[0].status], [60, 60, 0, 'Issued'])
  const before = (await drawerOf()).refunds, rush = await Promise.all([1, 2].map(() => call('POST', `${at}/pay`, hub, { method: 'Cash' })))
  assert.deepEqual(rush.map((x) => x.status).sort(), [200, 422]); assert.equal((await drawerOf()).refunds - before, 60)
  v = await ok('GET', o.at, hub)
  assert.deepEqual([v.refunded, v.owed, v.due, v.status], [60, 0, 0, 'Paid'])
  const rest = await ok('POST', '/refunds', care, refundOf(o.id, 40.2))
  await ok('POST', `/refunds/${rest.id}/decide`, owner, { approved: true }); await ok('POST', `/refunds/${rest.id}/pay`, hub, { method: 'Prepaid' })
  assert.equal((await ok('GET', `/customers/${c.id}`, hub)).prepaidBalance, 40.2)
})
test('a refund uses an earlier credit note, and one that cannot be credited is refused whole', async () => {
  const o = await issued()
  await ok('POST', `${o.at}/payments`, hub, upi(100.2))
  const n = await ok('POST', '/credit-notes', owner, { invoiceId: o.invoice.id, amount: 30, reason: 'Late' }); await ok('POST', `/credit-notes/${n.id}/issue`, owner)
  const a = await ok('POST', '/refunds', care, refundOf(o.id, 30)); await ok('POST', `/refunds/${a.id}/decide`, owner, { approved: true })
  assert.equal((await ok('GET', o.at, hub)).credited, 30, 'no second credit note')
  await ok('POST', '/credit-notes', owner, { invoiceId: o.invoice.id, amount: 50, reason: 'Reserved' })
  const b = await ok('POST', '/refunds', care, refundOf(o.id, 70)); await refused(422, 'POST', `/refunds/${b.id}/decide`, owner, { approved: true }, /can still be credited/)
  assert.equal((await ok('GET', '/refunds?status=Awaiting%20Owner', owner)).rows.some((x: any) => x.id === b.id), true)
  const comp = await ok('POST', '/refunds', care, refundOf(o.id, 500, 'Compensation')); await ok('POST', `/refunds/${comp.id}/decide`, owner, { approved: true }); await ok('POST', `/refunds/${comp.id}/pay`, hub, { method: 'UPI', ref: 'X' })
  assert.equal((await ok('GET', o.at, hub)).refunded, 0, 'compensation is not part of the invoice')
})
test('expenses follow the Owner’s limit, and cash ones leave the drawer', async () => {
  const add = (o: object = {}, by = hub) => ok('POST', '/expenses', by, { locationId: 'koc-hub', category: 'Fuel', description: 'Diesel', amount: 200, ...o }), decide = (id: string, by: string, approved = true, note = '') => ok('POST', `/expenses/${id}/decide`, by, { approved, note })
  await refused(400, 'POST', '/expenses', hub, { locationId: 'koc-hub', category: 'Local purchase', description: 'Soap', amount: 50 }); await refused(403, 'POST', '/expenses', spoke, { locationId: 'koc-hub', category: 'Fuel', description: 'x', amount: 5 })
  const first = await add()
  await refused(403, 'POST', `/expenses/${first.id}/decide`, hub, { approved: true }); await refused(404, 'POST', `/expenses/${first.id}/decide`, tvm, { approved: true })
  assert.equal((await decide(first.id, manager)).status, 'Awaiting Owner', 'no limit is set')
  await ok('PATCH', '/company', owner, { expenseApprovalLimit: 500 })
  await refused(422, 'POST', `/expenses/${first.id}/decide`, manager, { approved: true }, /with the Owner/)
  const before = (await drawerOf()).expenses
  assert.equal((await decide(first.id, owner)).status, 'Approved'); await refused(422, 'POST', `/expenses/${first.id}/decide`, owner, { approved: true })
  assert.equal((await decide((await add()).id, manager)).status, 'Approved'); await decide((await add({ paidFrom: 'Bank' })).id, manager)
  assert.equal((await drawerOf()).expenses - before, 400)
  assert.equal((await decide((await add({ amount: 501 })).id, manager)).status, 'Awaiting Owner'); assert.equal((await decide((await add({}, manager)).id, manager)).status, 'Awaiting Owner', 'not their own')
  assert.equal((await decide((await add()).id, manager, false, 'No bill')).status, 'Rejected')
})
test('rider cash stays with the rider until it is handed in completely', async () => {
  const o = await issued(), before = await drawerOf(), held = async () => (await ok('GET', '/riders', rider))[0].cashInHand
  await refused(422, 'POST', `${o.at}/payments`, hub, { ...upi(10), riderId: 'e11' }, /only for cash/); await refused(422, 'POST', `${o.at}/payments`, hub, cash(10, { riderId: 'e13' }), /rider/)
  await ok('POST', `${o.at}/payments`, hub, cash(100.2, { riderId: 'e11' }))
  assert.deepEqual([await held(), (await drawerOf()).receipts], [100.2, before.receipts])
  await refused(403, 'POST', '/riders/e11/cash', rider, { amount: 100.2 }); await refused(404, 'POST', '/riders/e11/cash', tvm, { amount: 100.2 }); await refused(422, 'POST', '/riders/e11/cash', hub, { amount: 100 }, /₹100.2 is expected/)
  const rush = await Promise.all([1, 2].map(() => call('POST', '/riders/e11/cash', hub, { amount: 100.2 })))
  assert.deepEqual(rush.map((r) => r.status).sort(), [200, 422])
  assert.deepEqual([await held(), Math.round(((await drawerOf()).riderCash - before.riderCash) * 100)], [0, 10020])
})
test('a day closes once, with every difference explained, and opens with the counted cash', async () => {
  const d = await drawerOf(), { expected } = d, body = { locationId: 'koc-hub', actual: 500, transfers: 0, note: '' }
  assert.equal(Math.round(expected * 100), Math.round((d.opening + d.receipts + d.riderCash - d.expenses - d.refunds) * 100))
  await refused(403, 'POST', '/cash-closings', spoke, body); await refused(422, 'POST', '/cash-closings', hub, body, /Explain/)
  const rush = await Promise.all([1, 2].map(() => call('POST', '/cash-closings', hub, { ...body, note: 'First count' })))
  assert.deepEqual(rush.map((r) => r.status).sort(), [201, 422])
  const c = rush.find((r) => r.status === 201)!.body
  assert.deepEqual([c.status, c.expected], ['Discrepancy', expected])
  const o = await issued(); await ok('POST', `${o.at}/payments`, hub, cash(100.2))
  assert.deepEqual([(await drawerOf()).opening, (await drawerOf()).expected], [500, 600.2])
  const s = await drawerOf('koc-s1'); assert.equal((await ok('POST', '/cash-closings', spoke, { locationId: 'koc-s1', actual: 0, transfers: s.expected })).status, 'Closed')
  assert.equal((await ok('GET', '/cash-closings', hub)).total, 1); assert.equal((await ok('GET', '/cash-closings', manager)).total, 2)
})
