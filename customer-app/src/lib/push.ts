/** Messages on the phone while the app is closed. The browser gives an address, and the API sends to it. */
import { useSyncExternalStore } from 'react'
import { call } from './api'
import type { About } from './types'

export type PushState = 'checking' | 'no' | 'install' | 'blocked' | 'off' | 'on'
let state: PushState = 'checking'
const watchers = new Set<() => void>(), set = (s: PushState) => { state = s; watchers.forEach((w) => w()) }
export const usePush = () => useSyncExternalStore((w) => { watchers.add(w); return () => { watchers.delete(w) } }, () => state)

const possible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const registration = async () => (possible() ? await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL) : undefined)
/** Waits for the running worker. `serviceWorker.ready` never answers on a page that was opened at the address without the last slash. */
async function running() {
  for (let i = 0; i < 40; i++) { const r = await registration(); if (r?.active) return r; await new Promise((f) => setTimeout(f, 250)) }
  throw new Error('The app is still starting. Try again in a moment.')
}
const subscription = async () => (await (await registration())?.pushManager.getSubscription()) ?? null
const same = (a: ArrayBuffer | null, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((v, i) => v === b[i])
const bytes = (v: string) => Uint8Array.from(atob(v.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function subscribe() {
  const { webPushKey } = await call<About>('GET', '/customer/about'), key = bytes(webPushKey), worker = await running()
  let s = await worker.pushManager.getSubscription()
  // The key of the server has changed, so the old address no longer works.
  if (s && !same(s.options.applicationServerKey, key)) { await s.unsubscribe(); s = null }
  s ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await call('POST', '/customer/web-push', { endpoint: s.endpoint, keys: s.toJSON().keys })
}
/** On every start: a phone that has messages on tells the API its address again, which may have changed. */
export async function checkPush() {
  // On an iPhone it works only from the home screen.
  if (!possible()) return set(/iPhone|iPad|iPod/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches ? 'install' : 'no')
  if (Notification.permission === 'denied') return set('blocked')
  try {
    // The worker is on only in the built app, and may still be starting.
    if (!import.meta.env.PROD) return set('no')
    if (!(await subscription())) return set('off')
    await subscribe(); set('on')
  } catch (e) { console.error(e); set('off') }
}
export async function pushOn() {
  const answer = await Notification.requestPermission()
  if (answer !== 'granted') { set(answer === 'denied' ? 'blocked' : 'off'); return false }
  await subscribe(); set('on')
  return true
}
export async function pushOff() {
  const s = await subscription()
  if (s) { await call('DELETE', '/customer/web-push', { endpoint: s.endpoint }); await s.unsubscribe() }
  set('off')
}
/** After signing out, this phone must not show the messages of that customer. The API forgets an address that no longer exists. */
export const forgetPush = () => { void subscription().then((s) => s?.unsubscribe()).catch(console.error) }
