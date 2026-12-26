/** The only place that talks to the backend. The sign-in token is kept here and sent with every request. */
const BASE: string = import.meta.env.VITE_API_URL ?? '/api', KEY = 'washinton.token'
export const API = BASE

/** An action the server refused, or that could not reach it. The message is shown to the user as it is. */
export class RuleError extends Error {}
export function rule(ok: unknown, message: string): asserts ok {
  if (!ok) throw new RuleError(message)
}

export const token = {
  get: () => localStorage.getItem(KEY),
  set: (value: string | null) => (value ? localStorage.setItem(KEY, value) : localStorage.removeItem(KEY)),
}
/** Called when the server no longer accepts the token. */
let onSignedOut = () => {}
export const whenSignedOut = (f: () => void) => { onSignedOut = f }

async function request(method: string, path: string, body?: unknown, open = false): Promise<Response> {
  const used = open ? null : token.get(), raw = body instanceof Blob
  let res: Response
  try {
    res = await fetch(BASE + path, { method, headers: { ...(used && { authorization: `Bearer ${used}` }), ...(body !== undefined && { 'content-type': raw ? body.type : 'application/json' }) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) })
  } catch { throw new RuleError('The server cannot be reached. Check the connection and try again.') }
  if (res.ok) return res
  const e = await res.json().catch(() => null) as { message?: string; fields?: Record<string, string> } | null
  if (res.status === 401 && used && used === token.get()) { token.set(null); onSignedOut(); throw new RuleError('Your session has ended. Sign in again.') }
  throw new RuleError(e?.fields ? Object.values(e.fields).join(' ') : e?.message ?? 'The server is not answering. Try again in a moment.')
}
export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const text = await (await request(method, path, body)).text()
  return (text ? JSON.parse(text) : null) as T
}
/** For the customer pages: never sends the sign-in of a person who happens to use the panel in the same browser. */
export async function callOpen<T>(method: string, path: string, body?: unknown) { return (await (await request(method, path, body, true)).json()) as T }
export const downloadOpen = async (path: string, name: string) => download(await (await request('GET', path, undefined, true)).blob(), name)
export const callText = async (path: string) => (await request('GET', path)).text()
export const callBlob = async (path: string) => (await request('GET', path)).blob()

/** If an answer is lost, sending the same thing again uses the same id, so the server does not record it twice. */
const pending = new Map<string, string>()
export async function once<T>(path: string, body: object, send: (body: object) => Promise<T>) {
  const key = path + JSON.stringify(body), requestId = pending.get(key) ?? crypto.randomUUID()
  pending.set(key, requestId)
  const result = await send({ ...body, requestId })
  pending.delete(key)
  return result
}

/** Copies the link a customer can open without signing in. Some browsers refuse to copy, and then it is shown instead. */
export async function copyCustomerLink(kind: 'quotations' | 'invoices', id: string) {
  const url = location.origin + (await call<{ path: string }>('GET', `/${kind}/${id}/link`)).path
  await navigator.clipboard.writeText(url).catch(() => { throw new RuleError(`Copy this link: ${url}`) })
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
