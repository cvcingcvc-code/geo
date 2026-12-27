type Result = { id: number; status: number; headers: [string, string][]; body: ArrayBuffer }
type Waiter = {
  resolve: (response: Response) => void
  reject: (error: Error) => void
}
type LocalRuntime = (req?: Request) => Promise<Response>

const pending = new Map<number, Waiter>()
let sequence = 0
let active: Worker | undefined
let local: LocalRuntime | undefined
let startup: Promise<void> | undefined
let timer: number | undefined
const startupTimeout = 60000

function tick() {
  if (document.hidden) return
  if (local) void local()
  else active?.postMessage('geo:tick')
}

function stop(error: Error) {
  active?.terminate()
  active = undefined
  local = undefined
  clearInterval(timer)
  timer = undefined
  document.removeEventListener('visibilitychange', tick)
  for (const waiter of pending.values()) waiter.reject(error)
  pending.clear()
}

async function bounded<T>(task: Promise<T>, ms: number): Promise<T> {
  let timeout: number | undefined
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => reject(new Error('演示响应超时，请检查网络后重试。')), ms)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

async function send(url: URL, init: RequestInit = {}) {
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) throw new Error('请求路径无效')
  const timeout = url.pathname === '/api/health' ? startupTimeout : 45000
  if (local) return bounded(local(new Request(url, init)), timeout)
  const worker = active
  if (!worker) throw new Error('演示工作区尚未就绪，请重试。')
  const headers = Array.from(new Headers(init.headers))
  const method = init.method || 'GET'
  const body = init.body ?? undefined
  if (body !== undefined && typeof body !== 'string') throw new Error('仅接受文本请求')
  const id = ++sequence
  try {
    return await bounded(
      new Promise<Response>((resolve, reject) => {
        pending.set(id, { resolve, reject })
        worker.postMessage({ id, url: url.href, method, headers, body })
      }),
      timeout,
    )
  } finally {
    pending.delete(id)
  }
}

function connect(url: string) {
  const worker = new Worker(url, { type: 'module' })
  active = worker
  worker.onmessage = ({ data }: MessageEvent<Result>) => {
    const waiter = pending.get(data.id)
    if (!waiter) return
    waiter.resolve(new Response(data.body, { status: data.status, headers: data.headers }))
  }
  const fail = (event: Event) => {
    if (active !== worker) return
    event.preventDefault()
    if (timer !== undefined) startup = undefined
    stop(new Error('演示工作区加载失败，请检查网络后重试。'))
  }
  worker.onerror = fail
  worker.onmessageerror = fail
}

async function launch() {
  if (!isSecureContext || !window.WebAssembly) {
    throw new Error('完整演示需要 HTTPS 和 WebAssembly，请使用新版浏览器打开。')
  }
  const url = new URL(import.meta.env.VITE_RUNTIME_URL, location.href)
  if (url.origin !== location.origin) throw new Error('工作区地址无效')
  // 浏览器可能合并同一地址尚未完成的脚本请求。让刷新和重试能脱离旧请求。
  url.searchParams.set('load', String(Date.now()))
  const probe = new URL('/api/health', location.origin)
  try {
    if (!window.indexedDB) probe.search = '?temporary=1'
  } catch {
    probe.search = '?temporary=1'
  }
  let health: Response | undefined
  try {
    if (typeof Worker !== 'undefined') {
      connect(url.href)
      health = await send(probe)
    }
  } catch {
    stop(new Error('工作线程不可用'))
  }
  // 仅启动时可切换执行方式，任何写操作均不重放。
  if (!health) {
    url.searchParams.set('mode', 'page')
    const runtime = await bounded(import(/* @vite-ignore */ url.href), startupTimeout)
    local = runtime.respond
    health = await send(probe)
  }
  const state = await health.json()
  if (health.status !== 200 || !state.ok) throw new Error(state.message || '演示数据加载失败。')
  if (state.temporary) {
    window.dispatchEvent(
      new CustomEvent('geo:temporary', { detail: '浏览器未开放本地存储，修改仅本次有效，请及时导出。' }),
    )
  }
  document.addEventListener('visibilitychange', tick)
  timer = window.setInterval(tick, 15000)
}

export function start(): Promise<void> {
  return (startup ??= launch().catch((error) => {
    stop(error)
    startup = undefined
    throw error
  }))
}

// 所有业务请求都在页面或专用工作线程内处理。
export async function request(input: string, init?: RequestInit): Promise<Response> {
  await start()
  return send(new URL(input, location.origin), init)
}
