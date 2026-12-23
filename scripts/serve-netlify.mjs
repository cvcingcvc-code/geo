import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'

// 模拟 Netlify 的静态发布目录，没有业务接口，便于检查离线执行和响应头。
const base = new URL('../netlify-site/', import.meta.url)
const read = (path) => readFileSync(new URL(path, base))
const manifest = JSON.parse(read('runtime-cache.json'))
const headers = Object.fromEntries(
  read('_headers')
    .toString()
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const key = line.indexOf(':')
      return [line.slice(0, key).trim(), line.slice(key + 1).trim()]
    }),
)
const types = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
}
const pages = new Set(['/', '/demo', '/login', '/demo/', '/login/'])
createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  const path = pages.has(url.pathname) ? '/index.html' : url.pathname
  if (
    (req.method !== 'HEAD' && req.method !== 'GET') ||
    path.startsWith('/_') ||
    (!Object.hasOwn(manifest.files, path) && path !== '/runtime-cache.json')
  ) {
    res.writeHead(404, headers).end()
    return
  }
  const data = read(path.slice(1))
  res.writeHead(200, {
    ...headers,
    'Content-Type': types[extname(path)] || 'application/octet-stream',
    'Content-Length': data.length,
  })
  res.end(req.method === 'HEAD' ? undefined : data)
}).listen(Number(process.env.GEO_STATIC_PORT || 37962), '127.0.0.1')
