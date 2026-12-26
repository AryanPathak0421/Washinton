/** Starts the real API on TEST_DATABASE_URL. Each test file has its own schema there, wiped first, so the files can run at the same time. */
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { INestApplication } from '@nestjs/common'
import { createApp } from '../src/app.js'
import { mfaCode } from '../src/auth/crypto.js'
import { Db } from '../src/db/db.js'
import { migrate } from '../src/db/migrate.js'
import { seed } from '../src/db/seed.js'
import { seedFinance } from '../src/db/seed-finance.js'
import { seedProduction } from '../src/db/seed-production.js'
import { seedSales } from '../src/db/seed-sales.js'
import { seedStock } from '../src/db/seed-stock.js'

const PASSWORD = 'test-password-1', target = new URL(process.env.TEST_DATABASE_URL ?? 'missing:'), schema = `test_${basename(process.argv[1]!).replace(/\W.*/, '')}`
if (!target.pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database ending in _test.')
target.searchParams.set('options', `-c search_path=${schema}`)
const url = target.href
process.env.DATABASE_URL = url
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
export let db: Db, base: string, uploads: string
export let app: INestApplication
let n = 5000
/** Sign-in tokens by person. */
export const who = {} as Record<'owner' | 'manager' | 'tvm' | 'care' | 'hub' | 'spoke' | 'production' | 'rider' | 'rider2', string>

export async function call(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; body: any }> {
  const raw = Buffer.isBuffer(body), r = await fetch(`${base}/api${path}`, { method, headers: { 'content-type': raw ? 'image/png' : 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: raw ? new Uint8Array(body) : body === undefined ? undefined : JSON.stringify(body) }), text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}
export async function ok(method: string, path: string, token: string, body?: unknown) { const r = await call(method, path, token, body); assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`); return r.body }
export async function refused(status: number, method: string, path: string, token: string, body?: unknown, message?: RegExp) { const r = await call(method, path, token, body); assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body)}`); if (message) assert.match(r.body.message, message) }

export const later = (h = 3) => new Date(Date.now() + h * 3_600_000).toISOString()
export const customer = (o: object = {}) => ({ name: 'Test Customer', type: 'Retail', mobile: `+91 98000 0${++n}`, source: 'Store Panel', ...o })
export const place = (o: object = {}) => ({ label: 'Home', line: '1 Test Road', locality: 'Kakkanad', pin: '682030', cityId: 'koc', ...o })
export async function someone(address: object = {}, details: object = {}) { const c = await ok('POST', '/customers', who.care, customer(details)); return ok('POST', `/customers/${c.id}/addresses`, who.care, place(address)) }
export const walkIn = (c: any, o: object = {}) => ({ customerId: c.id, locationId: 'koc-hub', services: ['Wash & Iron'], garmentCount: 2, bagCount: 1, weightKg: 1, ...o })
export const seen = { type: 'Shirt', colour: 'Blue', service: 'Wash & Iron', weightKg: 0.4, condition: 'No visible damage' }
export async function inspect(orderId: string, o: object = {}) { for (const g of await ok('GET', `/orders/${orderId}/garments`, who.hub)) if (g.stage !== 'Held') { await ok('POST', `/garments/${g.id}/photos`, who.hub, PNG); await ok('POST', `/garments/${g.id}/inspect`, who.hub, { ...seen, ...o }) } }
export const quote = (orderId: string, qty: number, changeReason = '') => ({ orderId, changeReason, lines: [{ garment: 'Shirt', service: 'Wash & Iron', qty, amount: qty * 50.1 }] })
export const YES = { approved: true, channel: 'Customer Care (verbal)' }

export const B2B = { type: 'B2B', b2b: { contactPerson: 'Asha' } }
export const order = (id: string) => ok('GET', `/orders/${id}`, who.owner)
export async function approve(id: string, qty: number) { const q = await ok('POST', '/quotations', who.hub, quote(id, qty, 'Checked')); await ok('POST', `/quotations/${q.id}/send`, who.hub); await ok('POST', `/quotations/${q.id}/decide`, who.care, YES) }
/** An order with labelled garments in sorting. */
export async function labelled(details: { customer?: any; order?: object; garment?: object } = {}) {
  const o = await ok('POST', '/orders/walk-in', who.hub, walkIn(details.customer ?? (await someone()), details.order))
  await inspect(o.id, details.garment); await approve(o.id, o.garmentCount)
  const garments = await ok('POST', `/orders/${o.id}/labels`, who.hub)
  return { id: o.id as string, number: o.number as number, garments, ids: garments.map((g: any) => g.id) as string[] }
}
export const move = (garmentIds: string[], from: string, sectionId?: string) => ({ garmentIds, from, sectionId })
export const IRON = { garment: { service: 'Steam Iron' } }
export async function toQc(ids: string[]) { await ok('POST', '/production/move', who.production, move(ids, 'Sorting')); await ok('POST', '/production/move', who.production, move(ids, 'Finishing / Ironing')) }
export async function pack(o: { id: string; ids: string[]; garments: any[] }) {
  await toQc(o.ids)
  for (const g of o.garments) { await ok('POST', `/garments/${g.id}/qc`, who.production, { passed: true }); await ok('POST', `/orders/${o.id}/pack-scan`, who.production, { code: g.code }) }
  return ok('POST', `/orders/${o.id}/ready`, who.production)
}

export async function start() {
  uploads = process.env.UPLOAD_DIR = await mkdtemp(join(tmpdir(), 'washinton-'))
  db = new Db(url)
  await db.many(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await db.many(`CREATE SCHEMA ${schema}`)
  await migrate(db); await seed(db, PASSWORD)
  for (const add of [seedSales, seedProduction, seedFinance, seedStock]) { assert.equal(await add(db), true); assert.equal(await add(db), false) }
  app = await createApp(true)
  await app.listen(0, '127.0.0.1')
  base = await app.getUrl()
  const login = (name: string) => call('POST', '/auth/login', undefined, { email: `${name}@example.com`, password: PASSWORD })
  const first = (await login('rohan.washinton')).body
  who.owner = (await call('POST', '/auth/mfa', undefined, { challenge: first.challenge, code: mfaCode(first.secret, Math.floor(Date.now() / 30_000)) })).body.token
  await Promise.all(Object.entries({ manager: 'anjali.menon', tvm: 'vishnu.prasad', care: 'divya.krishnan', hub: 'nikhil.thomas', spoke: 'sreelakshmi.nair', production: 'meera.joseph', rider: 'jibin.mathew', rider2: 'shameer.ali' }).map(async ([k, name]) => { who[k as keyof typeof who] = (await login(name)).body.token }))
  for (const [k, t] of Object.entries(who)) assert.ok(t, k)
}
export async function stop() { await app?.close(); await db?.onApplicationShutdown(); if (uploads) await rm(uploads, { recursive: true, force: true }) }
