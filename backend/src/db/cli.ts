import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { backup, backupDir, restore, testRestore } from './backup.js'
import { Db } from './db.js'
import { migrate } from './migrate.js'
import { seed } from './seed.js'
import { seedFinance } from './seed-finance.js'
import { seedProduction } from './seed-production.js'
import { seedSales } from './seed-sales.js'
import { seedStock } from './seed-stock.js'
import { createOwner, type FirstOwner } from './setup.js'

const { values, positionals: [command, file] } = parseArgs({ allowPositionals: true, options: { name: { type: 'string' }, email: { type: 'string' }, mobile: { type: 'string' }, company: { type: 'string' } } })
const db = new Db()
try {
  // A restore fills an empty database by itself, so nothing may be created there first.
  if (command === 'restore') {
    if (!file) throw new Error('Name the backup file.')
    await restore(db, resolve(file))
    console.log('Restored.')
  }
  const ran = await migrate(db)
  console.log(ran.length ? `Migrations run: ${ran.join(', ')}` : 'The database is up to date.')
  if (command === 'owner') console.log(`Owner created. Temporary password, shown only now: ${await createOwner(db, values as unknown as FirstOwner)}\nSign in with it, set up the authenticator app, then choose your own password.`)
  if (command === 'backup' || command === 'restore-test') {
    if (!backupDir()) throw new Error('Set BACKUP_DIR first.')
    if (command === 'backup') console.log(`Backup made: ${await backup(db, true) ?? 'another one is running.'}`)
    const tested = await testRestore(db)
    console.log(tested ? `Restore test passed: ${tested}` : 'There is no backup to test yet.')
  }
  if (command === 'seed') {
    if (process.env.NODE_ENV === 'production') throw new Error('Demo data is never added in production.')
    console.log(await seed(db, process.env.SEED_PASSWORD ?? '') ? 'Demo data added. Every demo account uses SEED_PASSWORD from .env.' : 'Setup data is already there.')
    console.log(await seedSales(db) ? 'Demo customers, pickups and orders added.' : 'Customers are already there.')
    console.log(await seedProduction(db) ? 'Demo machines and production added.' : 'Production demo data was not added: machines exist, or the demo customers do not.')
    console.log(await seedFinance(db) ? 'Demo expenses and prepaid balance added.' : 'Finance demo data was not added: there is some already, or the demo customers do not exist.')
    console.log(await seedStock(db) ? 'Demo stock and suppliers added.' : 'Stock demo data was not added: there are items already.')
  }
} catch (e) { console.error((e as Error).message); process.exitCode = 1 } finally { await db.onApplicationShutdown() }
