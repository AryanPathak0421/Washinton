/** A real start: an empty database, the first Owner, the first city and order, then a backup, a restore test and a restore. */
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createApp } from '../src/app.js'
import { mfaCode } from '../src/auth/crypto.js'
import { backup, restore, testRestore } from '../src/db/backup.js'
import { Db } from '../src/db/db.js'
import { migrate } from '../src/db/migrate.js'
import { createOwner } from '../src/db/setup.js'

const main = new URL(process.env.TEST_DATABASE_URL ?? 'missing:'), names = ['washinton_setup_test', 'washinton_restored_test']
if (!main.pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database ending in _test.')
const admin = new Db(main.href), at = (name: string) => { const u = new URL(main); u.pathname = `/${name}`; return u.href }, open: Db[] = []
let app: Awaited<ReturnType<typeof createApp>> | undefined, dir = ''
after(async () => { await app?.close(); for (const d of open) await d.onApplicationShutdown(); for (const n of names) await admin.many(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`); await admin.onApplicationShutdown(); if (dir) await rm(dir, { recursive: true, force: true }) })

test('an empty database becomes a working system, and survives a restore', async () => {
  for (const n of names) { await admin.many(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`); await admin.many(`CREATE DATABASE ${n}`) }
  process.env.DATABASE_URL = at(names[0]!)
  const db = new Db(); open.push(db); await migrate(db)
  const who = { name: 'First Owner', email: 'first@example.com', mobile: '9876543210', company: 'Washinton Laundry Pvt Ltd' }
  await assert.rejects(createOwner(db, { ...who, email: 'nonsense' })); const password = await createOwner(db, who); await assert.rejects(createOwner(db, who), /already is an Owner/)

  app = await createApp(true); await app.listen(0, '127.0.0.1'); const base = await app.getUrl()
  let token = ''
  const call = async (method: string, path: string, body?: unknown, by = token) => { const r = await fetch(`${base}/api${path}`, { method, headers: { 'content-type': 'application/json', ...(by && { authorization: `Bearer ${by}` }) }, body: body === undefined ? undefined : JSON.stringify(body) }), t = await r.text(); assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${t}`); return t ? JSON.parse(t) : null }
  const first = await call('POST', '/auth/login', { email: who.email, password }); assert.equal(first.status, 'mfa-setup')
  token = (await call('POST', '/auth/mfa', { challenge: first.challenge, code: mfaCode(first.secret, Math.floor(Date.now() / 30_000)) })).token
  await call('POST', '/auth/change-password', { currentPassword: password, newPassword: 'my-own-password-1' })
  const panel = await call('GET', '/panel/data'); assert.equal(panel.data.workingDays.length, 7); assert.equal(panel.data.company[0].legalName, who.company)

  const city = await call('POST', '/cities', { code: 'KOC', name: 'Kochi', state: 'Kerala', status: 'Planned', pins: ['682016'], launchDate: null, notes: '', managerId: null, hub: { name: 'Kochi Hub', address: 'Plot 1', locality: 'Kalamassery', pin: '682016', phone: '9876543211' } })
  const cityId = city.id ?? city.city?.id, hub = (await call('GET', '/locations')).find((l: any) => l.type === 'Hub'); assert.equal(hub.cityId, cityId)
  await call('POST', '/employees', { name: 'City Manager', mobile: '9876543212', email: 'manager@example.com', roles: ['City Manager'], cityId, locationId: null, joinedOn: '2026-01-01' })
  await db.many(`UPDATE cities SET manager_id = (SELECT id FROM employees WHERE email = 'manager@example.com') WHERE id = $1`, [cityId]); await db.many(`UPDATE locations SET status = 'Active'`)
  const c = await call('POST', '/customers', { name: 'First Customer', type: 'Retail', mobile: '9876543213', source: 'Store Panel' })
  const o = await call('POST', '/orders/walk-in', { customerId: c.id, locationId: hub.id, services: ['Dry Clean'], garmentCount: 1, bagCount: 1, weightKg: 1 }); assert.equal(o.stage, 'Inspection')

  assert.equal(await backup(db), null); dir = process.env.BACKUP_DIR = await mkdtemp(join(tmpdir(), 'washinton-backup-')); await writeFile(join(dir, 'other.txt'), 'keep')
  const old = 'washinton-2020-01-01T000000.dump'; await writeFile(join(dir, old), 'old')
  const file = await backup(db); assert.ok(file); assert.equal(await backup(db), null); assert.deepEqual((await readdir(dir)).sort(), ['other.txt', file].sort())
  assert.equal(await testRestore(db), file); assert.equal(await admin.one(`SELECT 1 FROM pg_database WHERE datname = 'washinton_restore_test'`), undefined)
  const list = await call('GET', '/backups'); assert.deepEqual([list.on, list.runs.length, list.runs[0].status], [true, 1, 'Done']); assert.ok(list.lastTested)

  await assert.rejects(restore(db, join(dir, file!)), /not empty/)
  process.env.DATABASE_URL = at(names[1]!); const copy = new Db(); open.push(copy); await restore(copy, join(dir, file!)); assert.deepEqual(await migrate(copy), [])
  assert.equal((await copy.one<{ name: string }>('SELECT name FROM customers'))!.name, 'First Customer'); assert.equal((await copy.one<{ n: number }>('SELECT count(*) AS n FROM backup_runs'))!.n, 0)
  await writeFile(join(dir, 'broken.dump'), 'x'); process.env.DATABASE_URL = at(names[0]!)
  await db.many('UPDATE backup_runs SET file = $1', ['broken.dump']); await assert.rejects(testRestore(db), /Restore test failed/)
})
