// 构建时只注入显式公开的路径和摘要，不读取运行电脑上的 .env。
declare const GEO_ASSETS: Record<string, string>
declare const GEO_VERSION: string
export const assets = GEO_ASSETS
export const prefix = 'jilian-geo:app:'
export const version = GEO_VERSION
export const cacheName = prefix + version

export async function download(path: string) {
  const result = await fetch(path === '/index.html' ? '/' : path, {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
  })
  if (!result.ok) throw new Error('演示资源加载失败')
  const buf = await result.clone().arrayBuffer()
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  if (hash !== assets[path]) throw new Error('演示资源校验失败，请刷新重试')
  return result
}

export async function localAsset(path: string) {
  if (!Object.hasOwn(assets, path)) throw new Error('无此资源')
  const cache = await caches.open(cacheName)
  const saved = await cache.match(path)
  if (saved) return saved
  const fresh = await download(path)
  await cache.put(path, fresh.clone())
  return fresh
}
export const asset = async (path: string) => (await localAsset(path)).arrayBuffer()
