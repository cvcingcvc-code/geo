/// <reference lib="webworker" />
import { respond } from './runtime'
import { assets, cacheName, download, localAsset, prefix } from './resources'
declare const self: ServiceWorkerGlobalScope

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await Promise.all(
        Object.keys(assets).map(async (path) => {
          await cache.put(path, await download(path))
        }),
      )
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim()
      const prior = (await caches.keys()).filter((name) => name.startsWith(prefix) && name !== cacheName)
      await Promise.all(prior.map((name) => caches.delete(name)))
    })(),
  )
})

const pages = new Set(['/', '/demo', '/login', '/demo/', '/login/'])
self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(respond(req))
    return
  }
  if (req.method !== 'GET') return
  const path = pages.has(url.pathname) ? '/index.html' : url.pathname
  if (Object.hasOwn(assets, path)) event.respondWith(localAsset(path))
})
self.addEventListener('message', (event) => {
  if (event.data === 'geo:tick' && event.origin === self.location.origin)
    event.waitUntil(respond().then(() => {}))
})
