// 仅供已安装旧版的访客升级。此版本不注册离线服务。
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await self.clients.claim()
      const active = await self.clients.matchAll({ type: 'window' })
      await self.registration.unregister()
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((key) => key.startsWith('jilian-geo:app:')).map((key) => caches.delete(key)),
      )
      for (const client of active) {
        const url = new URL(client.url)
        if (url.origin === self.location.origin && ['/', '/index.html'].includes(url.pathname) && !url.hash)
          await client.navigate(url.href).catch(() => {})
      }
    })(),
  ),
)
