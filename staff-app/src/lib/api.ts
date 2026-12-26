/** The only place that talks to the backend, and the data the screens share. */
import { useCallback, useEffect, useSyncExternalStore } from 'react'

const BASE: string = import.meta.env.VITE_API_URL ?? '/api', KEY = 'washinton.staff.token'
/** A refusal or a lost connection. The message is written for the person who reads it. */
export class ApiError extends Error {
  constructor(message: string, readonly status = 0, readonly fields: Record<string, string> = {}) { super(message) }
}

/* ---------- Session ---------- */
let token = localStorage.getItem(KEY)
const watchers = new Set<() => void>(), changed = () => watchers.forEach((w) => w())
const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w) } }
let onSignOut = () => {}
export const whenSignedOut = (f: () => void) => { onSignOut = f }
function setToken(next: string | null) {
  if (!next) onSignOut()
  token = next; cache.clear()
  if (next) localStorage.setItem(KEY, next); else localStorage.removeItem(KEY)
  changed()
}
export const signIn = (t: string) => setToken(t)
export async function signOut() { await call('POST', '/auth/logout').catch(() => {}); setToken(null) }
export const useSignedIn = () => useSyncExternalStore(watch, () => !!token)
// Signing in or out in another tab changes this one too.
window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { token = localStorage.getItem(KEY); cache.clear(); changed() } })

/* ---------- Requests ---------- */
async function request(method: string, path: string, body?: unknown): Promise<Response> {
  const used = token, raw = body instanceof Blob
  let res: Response
  try {
    res = await fetch(BASE + path, { method, headers: { ...(used && { authorization: `Bearer ${used}` }), ...(body !== undefined && { 'content-type': raw ? body.type : 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) })
  } catch { throw new ApiError(navigator.onLine ? 'We could not reach Washinton. Try again in a moment.' : 'You are offline. Connect to the internet and try again.') }
  if (res.ok) return res
  const e = (await res.json().catch(() => null)) as { message?: string; fields?: Record<string, string> } | null
  if (res.status === 401 && used && used === token) { setToken(null); throw new ApiError('Please sign in again.', 401) }
  throw new ApiError(e?.fields ? Object.values(e.fields).join(' ') : e?.message ?? 'Something went wrong. Try again in a moment.', res.status, e?.fields)
}
export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const text = await (await request(method, path, body)).text()
  return (text ? JSON.parse(text) : null) as T
}
export const callBlob = async (path: string) => (await request('GET', path)).blob()
/** Sends a change, then brings every open screen up to date. */
export async function save<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  try { return await call<T>(method, path, body) } finally { refresh() }
}

/* ---------- Shared data ---------- */
interface Entry { data?: unknown; error?: ApiError; at: number; loading?: Promise<void> }
const cache = new Map<string, Entry>(), open = new Map<string, number>(), EMPTY: Entry = { at: 0 }
function load(path: string): Promise<void> {
  const now = cache.get(path) ?? EMPTY, used = token
  if (now.loading) return now.loading
  const put = (e: Entry) => { if (used === token) { cache.set(path, e); changed() } }
  const loading = call(`GET`, path).then((data) => put({ data, at: Date.now() }), (error: ApiError) => put({ data: cache.get(path)?.data, error, at: Date.now() }))
  cache.set(path, { ...now, loading })
  return loading
}
/** Everything on screen is loaded again. The rest is loaded when it is next opened. */
export function refresh() {
  for (const [path, e] of cache) if (open.has(path)) void (e.loading ?? Promise.resolve()).then(() => load(path)); else cache.set(path, { ...e, at: 0 })
}
/** Shows what is known at once, and fetches it again when a screen opens. `every` seconds keeps a moving thing fresh. */
export function useApi<T>(path: string | null, every?: number) {
  const entry = useSyncExternalStore(watch, () => (path && cache.get(path)) || EMPTY), signedIn = useSignedIn()
  const reload = useCallback(() => (path ? load(path) : Promise.resolve()), [path])
  useEffect(() => {
    if (!path) return
    open.set(path, (open.get(path) ?? 0) + 1)
    if (Date.now() - (cache.get(path)?.at ?? 0) > 2000) void load(path)
    return () => { const n = open.get(path)! - 1; if (n) open.set(path, n); else open.delete(path) }
  }, [path, signedIn])
  useEffect(() => {
    if (!path || !every) return
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(path) }, every * 1000)
    return () => clearInterval(t)
  }, [path, every])
  return { data: entry.data as T | undefined, error: entry.error, reload }
}
const back = () => { if (document.visibilityState === 'visible') for (const path of open.keys()) if (Date.now() - (cache.get(path)?.at ?? 0) > 15_000) void load(path) }
document.addEventListener('visibilitychange', back); window.addEventListener('online', back)
export const useOnline = () => useSyncExternalStore((f) => { window.addEventListener('online', f); window.addEventListener('offline', f); return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f) } }, () => navigator.onLine)
