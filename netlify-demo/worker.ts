/// <reference lib="webworker" />
import { respond } from './runtime'
export { respond }

declare const self: DedicatedWorkerGlobalScope

type Call = {
  id: number
  url: string
  method: string
  headers: [string, string][]
  body?: string
}

// 每个页面拥有独立工作线程，只处理页面显式发送的业务请求。
if (typeof document === 'undefined')
  self.onmessage = async ({ data }: MessageEvent<Call | 'geo:tick'>) => {
    if (data === 'geo:tick') {
      await respond()
      return
    }
    const { id, url, method, headers, body } = data
    let response: Response
    try {
      const target = new URL(url)
      if (target.origin !== self.location.origin || !target.pathname.startsWith('/api/')) {
        throw new Error('无效路径')
      }
      response = await respond(new Request(target, { method, headers, body }))
    } catch {
      response = Response.json({ message: '演示请求无法处理，请重试。' }, { status: 400 })
    }
    const buffer = await response.arrayBuffer()
    self.postMessage({ id, status: response.status, headers: Array.from(response.headers), body: buffer }, [
      buffer,
    ])
  }
