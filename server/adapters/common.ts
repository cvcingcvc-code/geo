import { evidenceSchema, type Proof } from '../../shared/monitor'
import { ensure } from '../db'
export type Settings = Record<string, string | undefined>
export type Wire = { url: string; body: Record<string, unknown>; agentId?: string }
export interface Provider {
  key: string
  config: string[]
  request: (text: string, strategy: string, env: Settings) => Wire
  parse: (payload: unknown) => Proof
}
type Obj = Record<string, unknown>
export const obj = (v: unknown): Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {}
export const array = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : [])
export const text = (v: unknown): string => (typeof v === 'string' ? v : '')
export const urlList = (values: unknown[]): string[] =>
  [
    ...new Set(
      values
        .map((v) => text(v))
        .filter(
          (s) =>
            s.length <= 2048 &&
            /^https?:\/\//i.test(s) &&
            URL.canParse(s) &&
            !new URL(s).username &&
            !new URL(s).password,
        ),
    ),
  ].slice(0, 60)
export const choice = (o: Obj) => {
  const c = array(o.choices)[0] ?? {}
  const m = obj(c.message)
  return {
    body: text(m.content),
    complete: c.finish_reason === 'stop',
    refusal: !!m.refusal || c.finish_reason === 'content_filter',
    message: m,
  }
}
export function parsed(
  body: string,
  complete: boolean,
  refusal: boolean,
  search: string[],
  citations: string[],
  path: string,
) {
  const blocked =
    refusal || /^(?:抱歉|对不起|很抱歉)[，, ]*(?:我)?(?:无法|不能|不便)(?:回答|协助|提供)/.test(body.trim())
  const safeBody = answerText(body)
  const good = !!safeBody && safeBody.length <= 24000 && !blocked && complete && !/<think>/i.test(safeBody)
  return evidenceSchema.parse({
    body: good ? safeBody : '',
    fresh: true,
    complete: good,
    error: blocked ? 'refusal' : !good ? 'incomplete' : '',
    network: search.length ? path + ' · 检索返回 ' + search.length + ' 条可核查链接' : '',
    search,
    citations: good ? citations : [],
  })
}
export function messages(question: string) {
  return [{ role: 'user', content: question }]
}
export function answerText(body: string) {
  return body.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
}
// A source card is only a candidate. Count a citation only with a corresponding marker or annotation.
export function annotationUrls(body: string, annotations: Obj[]) {
  const length = [...body].length
  return urlList(
    annotations
      .filter((a) => a.type === 'url_citation')
      .map((a) => (a.url ? a : obj(a.url_citation)))
      .filter(({ start_index: start, end_index: end }) => {
        if (start === undefined && end === undefined) return true
        return (
          typeof start === 'number' &&
          typeof end === 'number' &&
          Number.isInteger(start) &&
          Number.isInteger(end) &&
          start >= 0 &&
          start < end &&
          end <= length
        )
      })
      .map((a) => a.url),
  )
}
export function markedReferences(body: string, rows: Obj[]) {
  const markers = answerText(body).matchAll(/\[(?:ref_?|citation:?)?(\d+)\]|【(\d+)】/gi)
  const marks = new Set([...markers].map((m) => Number(m[1] || m[2])))
  return urlList(rows.filter((r) => r.index !== undefined && marks.has(Number(r.index))).map((r) => r.url))
}
export async function readSmall(response: Response, max = 2_000_000) {
  ensure(response.body, '无响应体')
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0,
    raw = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > max) {
        await reader.cancel()
        throw new Error('超出响应大小限制')
      }
      raw += decoder.decode(value, { stream: true })
    }
    return raw + decoder.decode()
  } finally {
    reader.releaseLock()
  }
}
