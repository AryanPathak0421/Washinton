/** Demo prepaid balance, expenses and a paid invoice. */
import { CashService } from '../finance/cash.js'
import { InvoicesService } from '../finance/invoices.js'
import type { Db } from './db.js'
import { actor, shared } from './seed-sales.js'

/** Returns false, and changes nothing, if there are expenses already or this is not the demo database. */
export function seedFinance(database: Db) {
  return database.tx(async (sql) => {
    const customer = await sql.one<{ id: string }>(`SELECT id FROM customers WHERE mobile_key = '9000001001' AND type = 'Retail'`), hub = await actor(sql, 'e5')
    if (!customer || !hub || (await sql.one('SELECT 1 FROM expenses UNION ALL SELECT 1 FROM prepaid_txns LIMIT 1'))) return false
    const db = shared(sql), invoices = new InvoicesService(db), cash = new CashService(db), manager = await actor(sql, 'e2')
    await invoices.topUp(hub, customer.id, { amount: 1000, method: 'Cash', ref: '', locationId: null })
    const add = (category: 'Fuel' | 'Packaging', description: string, amount: number) => cash.raise(hub, { locationId: 'koc-hub', category, description, amount, billAttached: true, paidFrom: 'Cash' })
    await add('Packaging', 'Garment covers for the week', 350)
    await cash.decide(manager, (await add('Fuel', 'Diesel for the delivery van', 1800)).id, { approved: true, note: '' })
    return true
  })
}
