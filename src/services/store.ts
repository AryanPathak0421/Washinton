/**
 * Client-side data layer.
 *
 * Holds the demonstration dataset in memory and exposes it through a small
 * resource API (all / get / insert / update / remove). Each collection maps to
 * one future REST resource, so connecting the backend means replacing the
 * bodies here and in the domain services, not the pages. Changes reset on reload.
 */
import { seedDataset } from '@/data'
import type { CollectionKey, Collections, Dataset } from '@/types'

let state: Dataset = seedDataset
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function write<K extends CollectionKey>(key: K, rows: Collections[K][]) {
  state = { ...state, [key]: rows }
  emit()
}

export const db = {
  all: <K extends CollectionKey>(key: K): Collections[K][] => state[key],
  get: <K extends CollectionKey>(key: K, id: string | null | undefined): Collections[K] | undefined => (state[key] as { id: string }[]).find((r) => r.id === id) as Collections[K] | undefined,
  insert<K extends CollectionKey>(key: K, row: Collections[K]) { write(key, [row, ...(state[key] as Collections[K][])]); return row },
  update<K extends CollectionKey>(key: K, id: string, patch: Partial<Collections[K]>) {
    write(key, state[key].map((r) => ((r as { id: string }).id === id ? { ...r, ...patch } : r)) as Collections[K][])
  },
  updateWhere<K extends CollectionKey>(key: K, match: (r: Collections[K]) => boolean, patch: Partial<Collections[K]> | ((r: Collections[K]) => Partial<Collections[K]>)) {
    write(key, state[key].map((r) => (match(r) ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch) } : r)))
  },
  remove<K extends CollectionKey>(key: K, id: string) { write(key, state[key].filter((r) => (r as { id: string }).id !== id)) },
}

/** Raised when an action would break an approved business rule. */
export class RuleError extends Error {}
export function rule(ok: unknown, message: string): asserts ok {
  if (!ok) throw new RuleError(message)
}

export const newId = () => crypto.randomUUID()
/** Next human-readable number, e.g. nextCode('expenses', 'EXP', 4) → EXP-0481. */
export function nextCode<K extends CollectionKey>(key: K, prefix: string, width = 4) {
  const max = (state[key] as { code?: string | null }[]).reduce((m, r) => Math.max(m, Number(r.code?.match(/(\d+)(?:-V\d+)?$/)?.[1] ?? 0)), 0)
  return `${prefix}-${String(max + 1).padStart(width, '0')}`
}
export const nowIso = () => new Date().toISOString()
