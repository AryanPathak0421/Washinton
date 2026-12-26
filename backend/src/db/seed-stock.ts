/** Demo items, suppliers and stock, like the web panel's. */
import { InventoryService, moveStock } from '../stock/inventory.js'
import { PurchasingService } from '../stock/purchasing.js'
import type { Db } from './db.js'
import { actor, shared } from './seed-sales.js'

type Category = 'Detergent' | 'Chemical' | 'Packaging' | 'Consumable' | 'Spare'
const ITEMS: [string, Category, string, number, number][] = [
  ['Liquid detergent', 'Detergent', 'L', 180, 20], ['Powder detergent', 'Detergent', 'kg', 110, 20], ['Fabric softener', 'Chemical', 'L', 140, 20], ['Stain remover', 'Chemical', 'L', 260, 8], ['Dry-clean solvent', 'Chemical', 'L', 420, 12], ['Garment cover', 'Packaging', 'pcs', 4, 200],
  ['Packing label roll', 'Packaging', 'roll', 320, 8], ['QR tag roll', 'Consumable', 'roll', 450, 8], ['Hanger', 'Packaging', 'pcs', 6, 200], ['Collection bag', 'Packaging', 'pcs', 35, 60], ['Dryer filter', 'Spare', 'pcs', 900, 2], ['Iron sole plate', 'Spare', 'pcs', 1600, 2],
]
const SUPPLIERS: [string, string, string][] = [['Coastal Chemicals', 'Biju Nair', 'Detergent & chemicals'], ['Malabar Packaging', 'Sana Majeed', 'Packaging'], ['Precision Laundry Spares', 'George Kurien', 'Spares'], ['LabelWorks', 'Anitha S', 'Labels & tags']]
const PLACES: [string, string, string | null, number][] = [['central', 'Central Stores', null, 2], ['koc-hub', 'Kochi Hub', 'koc', 1], ['tvm-hub', 'Thiruvananthapuram Hub', 'tvm', 1], ['koz-hub', 'Kozhikode Hub', 'koz', 1], ['koc-s1', 'Kakkanad Spoke', 'koc', 0.25], ['koc-s2', 'Edappally Spoke', 'koc', 0.25], ['tvm-s1', 'Kowdiar Spoke', 'tvm', 0.25]]

/** Returns false, and changes nothing, if there are items already or this is not the demo database. */
export function seedStock(database: Db) {
  return database.tx(async (sql) => {
    const owner = await actor(sql, 'e1'), hub = await actor(sql, 'e5')
    if (!owner || !hub || (await sql.one('SELECT 1 FROM items LIMIT 1'))) return false
    const db = shared(sql), inventory = new InventoryService(db), purchasing = new PurchasingService(db), ids: string[] = []
    for (const [i, [name, category, unit, cost, base]] of ITEMS.entries()) {
      const id = ((await inventory.saveItem(owner, { name, category, unit, status: 'Active' })) as { id: string }).id
      ids.push(id)
      for (const [k, [place, placeName, cityId, share]] of PLACES.entries()) {
        if (share < 1 && category !== 'Packaging' && category !== 'Consumable') continue
        const min = Math.max(1, Math.round(base * share)), low = (i * 3 + k * 5) % 11 === 0
        await moveStock(sql, owner, { id: place, name: placeName, cityId }, id, low ? Math.max(1, Math.floor(min / 2)) : min * 2, 'Count correction', 'Opening stock', cost)
        await sql.many('UPDATE stock SET min_qty = $3 WHERE item_id = $1 AND place_id = $2', [id, place, min])
      }
    }
    const suppliers: string[] = []
    for (const [i, [name, contact, category]] of SUPPLIERS.entries()) suppliers.push(((await purchasing.saveSupplier(owner, { name, contact, category, mobile: `+91 90000 01${String(i).padStart(3, '0')}`, email: `sales@${name.toLowerCase().replace(/[^a-z]/g, '')}.example.com`, gstin: '', status: 'Active' })) as unknown as { id: string }).id)
    const buy = (supplier: number, item: number, qty: number, unitCost: number, place: boolean) => purchasing.create(owner, { supplierId: suppliers[supplier]!, placeId: 'central', expectedOn: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10), emergency: false, reason: '', place, lines: [{ itemId: ids[item]!, qty, unitCost }] })
    await buy(2, 10, 6, 900, false)
    await purchasing.receive(owner, (await buy(1, 5, 1000, 4, true)).id, { lines: [{ itemId: ids[5]!, qty: 600 }], supplierInvoice: 'DEMO-SI-311', note: 'Balance promised in the next delivery.' })
    await inventory.adjust(hub, { itemId: ids[0]!, placeId: 'koc-hub', type: 'Consumption', qty: 6, reason: 'Wash batches today' })
    await inventory.ask(hub, { itemId: ids[4]!, toId: 'koc-hub', qty: 10, note: '' })
    return true
  })
}
