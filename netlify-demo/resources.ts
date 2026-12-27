import { Problem } from './database'

// 仅加载构建时列出的同源资源。报告字体在首次导出时按需加载。
declare const GEO_ASSETS: Record<string, string>

// 仅重试启动资源的只读下载。两次下载共用期限，校验失败和业务请求均不重放。
async function download(path: string, signal: AbortSignal, retry: boolean): Promise<ArrayBuffer> {
  try {
    const result = await fetch(path, { cache: 'no-store', mode: 'same-origin', redirect: 'error', signal })
    if (result.ok) return await result.arrayBuffer()
    if (result.status < 500 && result.status !== 408) {
      throw new Problem('演示资源不可用，请刷新页面。', 503)
    }
    throw new Error()
  } catch (error) {
    if (!retry || signal.aborted || error instanceof Problem) throw error
    await new Promise((resolve) => setTimeout(resolve, 500))
    return download(path, signal, false)
  }
}

export async function asset(name: string): Promise<ArrayBuffer> {
  const path = '/assets' + name
  if (!Object.hasOwn(GEO_ASSETS, path)) throw new Problem('资源未列入演示清单', 404)
  const controller = new AbortController()
  const font = path.endsWith('.otf')
  const timeout = setTimeout(() => controller.abort(), font ? 20000 : 45000)
  try {
    const bytes = await download(path, controller.signal, !font)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (hash !== GEO_ASSETS[path]) throw new Problem('演示资源版本不一致，请刷新页面。', 503)
    return bytes
  } catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem(
      font ? '中文报告字体加载失败，请检查网络后重试。' : '演示资源加载失败，请检查网络后重试。',
      503,
    )
  } finally {
    clearTimeout(timeout)
  }
}
