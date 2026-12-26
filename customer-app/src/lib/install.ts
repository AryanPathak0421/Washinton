/** Putting the app on the home screen. Android asks through an event; on an iPhone the customer does it from the Share menu. */
import { useSyncExternalStore } from 'react'
interface Ask extends Event { prompt: () => Promise<void> }
let ask: Ask | null = null
const watchers = new Set<() => void>(), set = (a: Ask | null) => { ask = a; watchers.forEach((w) => w()) }
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as Ask) })
window.addEventListener('appinstalled', () => set(null))
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const iphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
export function useInstall() {
  const ready = useSyncExternalStore((w) => { watchers.add(w); return () => { watchers.delete(w) } }, () => ask)
  return { way: installed() ? null : ready ? ('ask' as const) : iphone() ? ('iphone' as const) : null, install: async () => { await ready?.prompt(); set(null) } }
}
export const startWorker = () => { if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(console.error) }) }
