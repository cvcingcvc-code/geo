import { Problem } from './database'

// 仅加载构建时列出的同源资源。报告字体在首次导出时按需加载。
declare const GEO_ASSETS: Record<string, string>

export async function asset(name: string): Promise<ArrayBuffer> {
  const path = '/assets' + name
  if (!Object.hasOwn(GEO_ASSETS, path)) throw new Problem('资源未列入演示清单', 404)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), path.endsWith('.otf') ? 20000 : 12000)
  try {
    const result = await fetch(path, {
      cache: 'no-store',
      mode: 'same-origin',
      redirect: 'error',
      signal: controller.signal,
    })
    if (!result.ok) throw new Error()
    const bytes = await result.arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (hash !== GEO_ASSETS[path]) throw new Problem('演示资源版本不一致，请刷新页面。', 503)
    return bytes
  } catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem(
      path.endsWith('.otf')
        ? '中文报告字体加载失败，请检查网络后重试。'
        : '演示资源加载失败，请检查网络后重试。',
      503,
    )
  } finally {
    clearTimeout(timeout)
  }
}
