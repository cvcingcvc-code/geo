import { lookup } from 'node:dns/promises'
import { get } from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { pageText } from './page-text'
export { pageText }
import { ensure } from '../db'
import type { Settings } from './common'
import { list } from '../../shared/project'

type Resolve = (host: string) => Promise<string[]>
type Page = { status: number; location?: string; html?: string }
type Target = { url: URL; address: string }
const addresses: Resolve = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((x) => x.address)
export async function resolvePublic(
  raw: string,
  env: Settings = process.env,
  resolver: Resolve = addresses,
) {
  ensure(env.ALLOW_RESEARCH === 'true', '未启用授权网页读取')
  const url = new URL(raw)
  ensure(
    url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash && !url.search,
    '仅接受无凭据、无参数的标准 HTTPS 网页',
  )
  const host = url.hostname.toLowerCase()
  ensure(
    !isIP(host) &&
      /^[\w.-]+\.[a-z]{2,}$/.test(host) &&
      list(env.RESEARCH_HOSTS || '')
        .map((h) => h.toLowerCase())
        .includes(host),
    '网页域名不在授权清单',
  )
  const all = await resolver(host)
  ensure(
    all.length > 0 && all.every((ip) => ipaddr.isValid(ip) && ipaddr.process(ip).range() === 'unicast'),
    '无法确认地址为公开网络',
  )
  return { url, address: all[0] }
}
function readPage({ url, address }: Target) {
  return new Promise<Page>((resolve, reject) => {
    // 连接绑定已核验 IP，保留原始 SNI 与证书校验，不携带登录凭据。
    const req = get(
      url,
      {
        agent: false,
        signal: AbortSignal.timeout(12000),
        family: isIP(address),
        lookup: (_host, _options, cb) => cb(null, address, isIP(address)),
        headers: {
          Accept: 'text/html',
          'Accept-Encoding': 'identity',
          'User-Agent': 'JiLianGEO/1.0 (authorized single-page review)',
        },
      },
      (res) => {
        const status = res.statusCode || 0
        if (status !== 200) {
          resolve({ status, location: res.headers.location })
          res.destroy()
          return
        }
        if (
          !/^text\/html(?:;|$)/i.test(res.headers['content-type'] || '') ||
          !['identity', ''].includes(res.headers['content-encoding'] || '')
        ) {
          res.destroy()
          reject(new Error('网页格式不支持'))
          return
        }
        let size = 0
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > 1024 * 1024) {
            res.destroy()
            reject(new Error('网页过大'))
            return
          }
          chunks.push(chunk)
        })
        res.on('error', reject)
        res.on('aborted', () => reject(new Error('响应中断')))
        res.on('end', () => {
          if (res.complete) resolve({ status, html: Buffer.concat(chunks).toString('utf8') })
          else reject(new Error('响应中断'))
        })
      },
    )
    req.on('error', reject)
  })
}
export async function inspectWeb(
  raw: string,
  env: Settings = process.env,
  resolver: Resolve = addresses,
  fetchPage = readPage,
) {
  let next = raw
  for (let i = 0; i <= 3; i++) {
    const target = await resolvePublic(next, env, resolver)
    const res = await fetchPage(target)
    if ([301, 302, 303, 307, 308].includes(res.status) && res.location) {
      next = new URL(res.location, target.url).href
      continue
    }
    ensure(res.status === 200 && res.html, '页面访问受限或未返回 HTML')
    const data = pageText(res.html)
    ensure(data.content && !data.content.includes('\uFFFD'), '缺少可读的 UTF-8 公开正文')
    return { ...data, url: target.url.href }
  }
  throw new Error('超过跳转限制')
}
