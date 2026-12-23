// 仅 Netlify 独立演示入口引用。先接管请求，避免在静态托管上将操作提交到网络。
export async function start() {
  if (
    !isSecureContext ||
    !('serviceWorker' in navigator) ||
    !('indexedDB' in window) ||
    !('WebAssembly' in window)
  ) {
    throw new Error('离线演示需要 HTTPS 和浏览器存储。请用新版浏览器直接打开站点。')
  }
  const workers = navigator.serviceWorker
  let timeout: number | undefined
  try {
    const registration = await workers.register('/geo-sw.js', { scope: '/', updateViaCache: 'none' })
    if (!workers.controller || !workers.controller.scriptURL.endsWith('/geo-sw.js')) {
      await new Promise<void>((resolve, reject) => {
        const check = () => {
          if (!workers.controller?.scriptURL.endsWith('/geo-sw.js')) return
          workers.removeEventListener('controllerchange', check)
          resolve()
        }
        const installing = registration.installing
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'redundant' && !workers.controller) reject(new Error('资源不可用'))
        })
        workers.addEventListener('controllerchange', check)
        timeout = window.setTimeout(() => reject(new Error('首次缓存超时')), 90000)
        check()
      })
    }
  } catch {
    throw new Error('加载演示资源失败。请检查网络和网站存储权限，然后重新加载。')
  } finally {
    clearTimeout(timeout)
  }
  // 页面存活时唤醒到期的本地任务，关闭后下次访问时补做。
  const tick = () => workers.controller?.postMessage('geo:tick')
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick()
  })
  window.setInterval(() => {
    if (!document.hidden) tick()
  }, 15000)
}
