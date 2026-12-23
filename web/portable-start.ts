type Result = { id: number; status: number; headers: [string, string][]; body: ArrayBuffer }
type Waiter = {
  timer: number
  resolve: (response: Response) => void
  reject: (error: Error) => void
}

const pending = new Map<number, Waiter>()
let sequence = 0
let active: Worker | undefined
let startup: Promise<void> | undefined
let timer: number | undefined

function tick() {
  if (!document.hidden) active?.postMessage('geo:tick')
}

function stop(worker: Worker, error: Error) {
  if (active !== worker) return
  worker.terminate()
  active = undefined
  startup = undefined
  clearInterval(timer)
  document.removeEventListener('visibilitychange', tick)
  for (const waiter of pending.values()) {
    clearTimeout(waiter.timer)
    waiter.reject(error)
  }
  pending.clear()
}

function send(worker: Worker, url: URL, init: RequestInit = {}) {
  return new Promise<Response>((resolve, reject) => {
    const id = ++sequence
    const headers = Array.from(new Headers(init.headers))
    const method = init.method || 'GET'
    const body = init.body ?? undefined
    if (body !== undefined && typeof body !== 'string') throw new Error('仅接受文本请求')
    const timer = window.setTimeout(
      () => {
        stop(worker, new Error('演示响应超时，请检查网络后重试。'))
      },
      url.pathname === '/api/health' ? 35000 : 60000,
    )
    pending.set(id, { timer, resolve, reject })
    try {
      worker.postMessage({ id, url: url.href, method, headers, body })
    } catch {
      stop(worker, new Error('演示工作区连接失败，请重新加载。'))
    }
  })
}

async function launch() {
  if (!isSecureContext || !window.Worker || !window.WebAssembly || !window.indexedDB) {
    throw new Error('完整演示需要 HTTPS 和浏览器存储，请使用新版浏览器打开。')
  }
  const worker = new Worker(import.meta.env.VITE_RUNTIME_URL)
  active = worker
  worker.onmessage = ({ data }: MessageEvent<Result>) => {
    const waiter = pending.get(data.id)
    if (!waiter) return
    clearTimeout(waiter.timer)
    pending.delete(data.id)
    waiter.resolve(new Response(data.body, { status: data.status, headers: data.headers }))
  }
  worker.onerror = worker.onmessageerror = () => {
    stop(worker, new Error('演示工作区加载失败，请检查网络后重试。'))
  }
  const health = await send(worker, new URL('/api/health', location.origin))
  if (health.status !== 200) {
    const error = new Error((await health.json()).message || '演示数据加载失败。')
    stop(worker, error)
    throw error
  }
  document.addEventListener('visibilitychange', tick)
  timer = window.setInterval(tick, 15000)
}

export function start(): Promise<void> {
  return (startup ??= launch().catch((error) => {
    startup = undefined
    throw error
  }))
}

// 业务请求只交给当前页面的工作线程，避免将演示操作提交到静态托管服务。
export async function request(input: string, init?: RequestInit): Promise<Response> {
  const url = new URL(input, location.origin)
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) throw new Error('请求路径无效')
  await start()
  if (!active) throw new Error('演示工作区尚未就绪，请重试。')
  return send(active, url, init)
}
