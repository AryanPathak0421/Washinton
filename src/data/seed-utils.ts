/** Deterministic helpers so the demonstration data is identical on every load. */
export function createRandom(seed: number) {
  let s = seed
  const next = () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    pick: <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
  }
}

const NOW = Date.now()
const HOUR = 3_600_000
export const hoursAgo = (h: number) => new Date(NOW - h * HOUR).toISOString()
export const hoursAhead = (h: number) => hoursAgo(-h)
export const daysAgo = (d: number) => hoursAgo(d * 24)
export const dateOnly = (iso: string) => iso.slice(0, 10)
export const shift = (iso: string, h: number) => new Date(new Date(iso).getTime() + h * HOUR).toISOString()
export const pad = (n: number, w = 4) => String(n).padStart(w, '0')
/** Obviously fictional numbers: never a real subscriber. */
export const demoMobile = (n: number) => `90000 ${pad(n, 5)}`
