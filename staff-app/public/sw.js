/** Lets the app open without a network. Only the app's own files are kept; orders and customers never are. */
const CACHE = 'washinton-staff-1', HOME = '/staff/', SHELL = [HOME, '/staff/manifest.webmanifest', '/staff/favicon.svg', '/staff/icons/icon-192.png']
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(prepare()) })
/** On the first visit the page loads before this worker runs, so its files are fetched here once more. */
async function prepare() {
  const c = await caches.open(CACHE)
  await c.addAll(SHELL)
  await c.addAll([...new Set((await (await c.match(HOME)).text()).match(/\/staff\/assets\/[\w.-]+/g) ?? [])])
}
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('washinton-staff-') && name !== CACHE) await caches.delete(name)
  await self.clients.claim()
})()))

const keep = async (key, res) => {
  const c = await caches.open(CACHE)
  await c.put(key, res)
  // Files of older versions have other names. The oldest ones are dropped.
  const files = (await c.keys()).filter((r) => new URL(r.url).pathname.startsWith('/staff/assets/'))
  for (const old of files.slice(0, Math.max(0, files.length - 40))) await c.delete(old)
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  // A page: the newest version, or the kept one without a network.
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((res) => { if (res.ok) e.waitUntil(keep(HOME, res.clone())); return res }, async () => (await caches.match(HOME)) ?? Response.error()))
    return
  }
  // Built files have their content in the name, so a kept one is never out of date.
  if (url.pathname.startsWith('/staff/assets/')) e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then((res) => { if (res.ok) e.waitUntil(keep(e.request, res.clone())); return res })))
  else if (SHELL.includes(url.pathname)) e.respondWith(fetch(e.request).catch(async () => (await caches.match(e.request)) ?? Response.error()))
})

/* ---------- Messages while the app is closed ---------- */
self.addEventListener('push', (e) => {
  const m = e.data?.json() ?? {}
  e.waitUntil(self.registration.showNotification(m.title ?? 'Washinton', { body: m.body ?? '', icon: '/staff/icons/icon-192.png', tag: m.link, renotify: !!m.link, data: { link: m.link } }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const link = String(e.notification.data?.link ?? ''), to = new URL(`/staff/open?link=${encodeURIComponent(link)}`, location.origin)
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' })
    if (open) { await open.focus(); await open.navigate(to) } else await self.clients.openWindow(to)
  })())
})
