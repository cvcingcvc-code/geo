import { createContext, useContext, useRef, type MouseEvent } from 'react'
import { demoRequest } from './instant'
import type { Workspace } from '../server/commands'
import type { Identity } from '../server/app'
import type { Entry } from '../shared/coverage'
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (import.meta.env.MODE === 'netlify') return demoRequest(path, init)
  return fetch(path, init)
}

export async function downloadFile(path: string, filename?: string) {
  const res = await apiFetch(path)
  if (!res.ok) {
    const error = await res.json().catch(() => null)
    throw new Error(error?.message || '下载失败，请稍后再试')
  }
  const url = URL.createObjectURL(await res.blob())
  const el = document.createElement('a')
  el.href = url
  el.download =
    filename || res.headers.get('Content-Disposition')?.match(/filename="([\w.-]+)"/i)?.[1] || 'GEO'
  el.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// 服务端使用浏览器原生下载，演示工作台通过页面内的业务接口获取文件。
export function downloadLink(event: MouseEvent<HTMLAnchorElement>, handle: (error: unknown) => void) {
  if (import.meta.env.MODE !== 'netlify') return
  event.preventDefault()
  const { pathname, search } = event.currentTarget
  void downloadFile(pathname + search).catch(handle)
}

export async function request<T>(path: string, data?: unknown): Promise<T> {
  const controller = new AbortController()
  const limit = path === '/sales/access' ? 8000 : data === undefined ? 30000 : 120000
  const timer =
    import.meta.env.MODE === 'netlify' ? undefined : window.setTimeout(() => controller.abort(), limit)
  try {
    const res = await apiFetch('/api' + path, {
      method: data === undefined ? 'GET' : 'POST',
      body: data === undefined ? undefined : JSON.stringify(data),
      headers: data === undefined ? {} : { 'Content-Type': 'application/json', 'X-Geo-Request': '1' },
      cache: 'no-store',
      ...(timer === undefined ? {} : { signal: controller.signal }),
    })
    if (res.status === 401 && path !== '/login') window.location.replace('/login')
    const result = await res.json().catch(() => null)
    if (!res.ok || !result) throw new Error(result?.message || '服务暂不可用，请稍后再试')
    return result
  } catch (e) {
    if (controller.signal.aborted || e instanceof TypeError) {
      const reason = controller.signal.aborted ? '连接超时' : '网络连接中断'
      throw new Error(
        reason + (data === undefined ? '，请重新连接。' : '，请先核对操作结果，避免重复提交。'),
      )
    }
    throw e
  } finally {
    window.clearTimeout(timer)
  }
}
export type Route = { pid: string; page: string; entry: Entry; round: string; focus: string }
export type AppData = {
  ready: boolean
  session: Identity
  route: Route
  state: Workspace
  ops: boolean
  canCreateProject: boolean
  canReview: boolean
  client: boolean
  go: (page: string, focus?: string) => void
  reload: () => Promise<void>
  select: (changes: Partial<Route>) => void
  act: (action: string, data?: unknown, message?: string) => Promise<string>
  notify: (s: string) => void
  handle: (e: unknown) => void
}
export const Context = createContext<AppData | null>(null)
export function useApp() {
  return useContext(Context)!
}
export const fmt = (ms?: number | null, time = false) =>
  ms
    ? new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
        hour12: false,
        timeZone: 'Asia/Shanghai',
      })
        .format(ms)
        .replaceAll('/', '-')
    : '—'
export function localInput(ms = Date.now()) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 16)
}
export function timeOf(s: string) {
  return new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : s + '+08:00').getTime()
}
export const amount = (x: number) => new Intl.NumberFormat('zh-CN').format(x)
export const errorText = (e: unknown) => (e instanceof Error ? e.message : '操作失败，请重试')
export function newRequestId() {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return [...bytes]
    .map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0'))
    .join('')
}

// 相同表单在网络中断、响应丢失或连续点击时复用创建标识。仅保存在当前组件。
export function useProjectCreator() {
  const pending = useRef<{ body: string; requestId: string } | null>(null)
  return (data: object) => {
    const body = JSON.stringify(data)
    if (pending.current?.body !== body) pending.current = { body, requestId: newRequestId() }
    return request<{ id: string }>('/projects', { ...data, requestId: pending.current.requestId })
  }
}
