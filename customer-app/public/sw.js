/** Lets the app open without a network. Only the app's own files are kept; orders, bills and photos never are. */
const CACHE = 'washinton-app-1', HOME = '/user/', SHELL = [HOME, '/user/manifest.webmanifest', '/user/favicon.svg', '/user/icons/icon-192.png']
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(prepare()) })
/** On the first visit the page loads before this worker runs, so its files are fetched here once more. */
async function prepare() {
  const c = await caches.open(CACHE)
  await c.addAll(SHELL)
  await c.addAll([...new Set((await (await c.match(HOME)).text()).match(/\/user\/assets\/[\w.-]+/g) ?? [])])
}
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('washinton-app-') && name !== CACHE) await caches.delete(name)
  await self.clients.claim()
})()))

const keep = async (key, res) => {
  const c = await caches.open(CACHE)
  await c.put(key, res)
  // Files of older versions have other names. The oldest ones are dropped.
  const files = (await c.keys()).filter((r) => new URL(r.url).pathname.startsWith('/user/assets/'))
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
  if (url.pathname.startsWith('/user/assets/')) e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then((res) => { if (res.ok) e.waitUntil(keep(e.request, res.clone())); return res })))
  else if (SHELL.includes(url.pathname)) e.respondWith(fetch(e.request).catch(async () => (await caches.match(e.request)) ?? Response.error()))
})

/* ---------- Messages while the app is closed ---------- */
self.addEventListener('push', (e) => {
  const m = e.data?.json() ?? {}
  e.waitUntil(self.registration.showNotification(m.title ?? 'Washinton', { body: m.body ?? '', icon: '/user/icons/icon-192.png', tag: m.link, renotify: !!m.link, data: { link: m.link } }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  // The staff panel's address of a bill is /finance/invoices/…; here it is /bills/….
  const to = new URL(`/user/${String(e.notification.data?.link ?? '').replace(/^\/finance\/invoices\//, '/bills/').replace(/^\/+/, '')}`, location.origin)
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' })
    if (open) { await open.focus(); await open.navigate(to) } else await self.clients.openWindow(to)
  })())
})
