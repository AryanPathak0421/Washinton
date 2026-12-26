/**
 * What the server last sent, held in memory. Pages read from here; the services
 * change it by calling the backend, which is asked for everything again after a save.
 */
import type { CollectionKey, Collections, Dataset } from '@/types'
import { call, once } from './api'
import { load } from './session'

export { RuleError, rule } from './api'

const KEYS = ['cities', 'locations', 'employees', 'rolePolicies', 'workingDays', 'placeHours', 'holidays', 'banners', 'company', 'customers', 'addresses', 'enquiries', 'complaints', 'pickups', 'orders', 'quotations', 'garments', 'bags', 'transfers', 'machines', 'customStages', 'batches', 'deliveries', 'invoices', 'payments', 'prepaidTxns', 'expenses', 'refunds', 'creditNotes', 'cashClosings', 'items', 'stock', 'suppliers', 'purchaseOrders', 'goodsReceipts', 'stockTransfers', 'stockMovements', 'notifications', 'notificationRules', 'auditLogs', 'sessions', 'loginEvents', 'slaRules', 'workItems'] as const satisfies readonly CollectionKey[]
const empty = () => Object.fromEntries(KEYS.map((k) => [k, []])) as unknown as Dataset

let state = empty()
let saving = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const replaceAll = (data: Dataset | null) => { state = data ? { ...empty(), ...data } : empty(); emit() }
export const isSaving = () => saving > 0

export const db = {
  all: <K extends CollectionKey>(key: K): Collections[K][] => state[key],
  get: <K extends CollectionKey>(key: K, id: string | null | undefined): Collections[K] | undefined => (state[key] as { id: string }[]).find((r) => r.id === id) as Collections[K] | undefined,
}

/** Sends a change, then loads the new data. Resolves with the server's answer once the screens are up to date. */
export async function save<T = unknown>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  saving++; emit()
  try {
    const result = await call<T>(method, path, body)
    // The change is saved even if this load fails; the next one catches up.
    await load().catch(() => {})
    return result
  } finally { saving--; emit() }
}
/** For new records and money: a repeated send is recorded only once. */
export const saveOnce = <T = unknown>(path: string, body: object) => once(path, body, (b) => save<T>('POST', path, b))
