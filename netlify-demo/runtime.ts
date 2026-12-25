import { portfolio, exportPortfolio } from '../server/services/portfolio'
import { buildFeishuPortfolioReport } from '../shared/feishu-report'
import { expenses } from '../server/services/expenses'
import { competition } from '../server/services/competition'
import { cockpit } from '../server/services/cockpit'
import {
  competitorBenchmarks,
  diagnosisIterations,
  diagnosisTrace,
  listLeads,
  listSamplingDrafts,
  listWebsiteAudits,
} from '../server/services/diagnosis-hub'
import { getMembershipState } from '../server/services/membership'
import { deliveryPackage, deliveryTables, excelMime, workbook } from '../server/services/delivery-book'
import initSqlJs from 'sql.js'
import { gunzipSync } from 'fflate'
import { createStore, get, set, setMany, del, type UseStore } from 'idb-keyval'
import { z } from 'zod'
import { asset } from './resources'
import { Problem, Store, ensure } from './database'
import type { Store as NodeStore } from '../server/db'
import { access, demoAccounts, projects } from '../server/auth'
import { dispatch, workspace } from '../server/commands'
import { createProject } from '../server/services/enterprise'
import { detail, downloadAttachment, prune } from '../server/services/evidence'
import { assertPublishable, diagnose } from '../server/services/content'
import { archiveFor, csvFor, exportData, pdfFor, readShare } from '../server/services/reports'
import { runNext, recover } from '../server/agents/queue'
import type { Role } from '../shared/project'

// 每个站点独立的浏览器存储。角色仅用于本机演练，不能当作正式会话。
const storage = createStore('jilian-geo-demo-v1', 'data')
type Actor = { role: Role; expires: number }
let temporaryActor: Actor | undefined
let temporary: boolean | undefined

// 限制连接和事务等待时间。超时后即使连接才打开，也不再执行原写入。
const shelf: UseStore = (mode, work) =>
  new Promise((resolve, reject) => {
    let expired = false
    let transaction: IDBTransaction | undefined
    const timer = setTimeout(() => {
      expired = true
      try {
        transaction?.abort()
      } catch {
        /* 已完成的事务不再可撤销。 */
      }
      reject(new Problem('浏览器存储响应超时，请检查存储权限后重试', 503))
    }, 2500)
    Promise.resolve()
      .then(() =>
        storage(mode, (object) => {
          if (expired) throw new Error('请求已超时')
          transaction = object.transaction
          return work(object)
        }),
      )
      .then(resolve, reject)
      .finally(() => clearTimeout(timer))
  })

// 仅在首次读取不可用时选择临时模式。此后绝不尝试把临时数据写回原库。
async function chooseStorage(req?: Request) {
  if (temporary !== undefined) return
  const url = req && new URL(req.url)
  if (url?.pathname === '/api/health' && url.searchParams.get('temporary') === '1') {
    temporary = true
    return
  }
  try {
    await get('version', shelf)
    temporary = false
  } catch {
    temporary = true
  }
}

const roles = z.enum(['admin', 'operator', 'reviewer', 'customer'])
let sql: Awaited<ReturnType<typeof initSqlJs>> | undefined
let store: Store | undefined
let generation: string | undefined
let maintenance = 0

async function database() {
  const current = temporary ? undefined : await get<string>('version', shelf)
  if (store && generation === current) return store
  store?.close()
  store = undefined
  const saved = temporary ? undefined : await get<Uint8Array>('db', shelf)
  ensure(!current || saved, '没有找到已保存的演示库，请检查浏览器存储权限')
  const [engine, bytes] = await Promise.all([
    sql ?? asset('/engine.wasm').then((wasmBinary) => initSqlJs({ wasmBinary })),
    saved ?? asset('/demo-cache.bin').then((bytes) => gunzipSync(new Uint8Array(bytes))),
  ])
  sql = engine
  store = new Store(new sql.Database(bytes))
  generation = current
  return store
}

async function persist(db: Store) {
  if (!db.dirty || temporary) return
  try {
    const id = crypto.randomUUID()
    await setMany(
      [
        ['db', db.bytes()],
        ['version', id],
      ],
      shelf,
    )
    generation = id
    db.dirty = false
  } catch {
    db.close()
    store = undefined
    throw new Problem('保存失败，请检查浏览器可用空间后重试', 507)
  }
}

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const json = (obj: unknown, status = 200) => Response.json(obj, { status, headers })
const file = (bytes: Uint8Array | string, kind: string, filename: string) =>
  new Response(typeof bytes === 'string' ? bytes : new Uint8Array(bytes), {
    headers: {
      ...headers,
      'Content-Type': kind,
      'Content-Disposition': 'attachment; filename="' + filename + '"',
    },
  })

async function imageCheck(input: unknown) {
  const val = z.string().max(2900000).parse(input)
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(val)
  ensure(match, '仅支持 PNG 和 JPEG')
  const bytes = Buffer.from(match[2], 'base64')
  ensure(bytes.length <= 2097152 && bytes.toString('base64') === match[2], '图片需在 2 MB 以内')
  ensure(
    !bytes.includes('Exif\0\0') &&
      !bytes.includes('http://ns.adobe.com/xap/') &&
      !bytes.includes('eXIf') &&
      !bytes.includes('acTL'),
    '请上传单帧、无元数据的演示图片',
  )
  const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: match[1] })).catch(
    () => undefined,
  )
  ensure(image, '图片无法解码')
  try {
    ensure(image.width * image.height <= 16_000_000, '图片需在 1600 万像素以内')
  } finally {
    image.close()
  }
}

async function api(db: NodeStore, req: Request) {
  const url = new URL(req.url)
  const path = url.pathname.slice(4)
  const read = req.method === 'GET'
  ensure(read || req.method === 'POST', '演示环境仅接受本机操作', 403)
  let body: unknown
  if (!read) {
    ensure(
      req.headers.get('x-geo-request') === '1' &&
        req.headers.get('content-type')?.split(';')[0] === 'application/json' &&
        (!req.headers.get('origin') || req.headers.get('origin') === url.origin),
      '请从本站发起操作',
      403,
    )
    const bytes = await req.arrayBuffer()
    ensure(bytes.byteLength <= 4 * 1024 * 1024, '提交数据过大', 413)
    body = JSON.parse(new TextDecoder().decode(bytes))
  }
  if (path === '/health' && read) return json({ ok: true, demo: true, temporary })
  if (path === '/demo' && !read) {
    const { role } = z.object({ role: roles }).parse(body)
    const actor = { role, expires: Date.now() + 43200000 }
    if (temporary) temporaryActor = actor
    else await set('actor', actor, shelf)
    return json({ ok: true })
  }
  if (path === '/logout' && !read) {
    if (temporary) temporaryActor = undefined
    else await del('actor', shelf)
    return json({ ok: true })
  }
  if (path === '/login' || path === '/account/password') throw new Problem('独立演示未开放正式账号', 403)
  const stored = temporary ? temporaryActor : await get<Actor>('actor', shelf)
  const user = stored && stored.expires > Date.now() ? demoAccounts(db)[roles.parse(stored.role)] : null
  if (path === '/session' && read)
    return json({ user, demo: true, demoEnabled: true, projects: user ? projects(db, user) : [] })
  ensure(user, '请选择演示身份', 401)
  if (path === '/projects' && !read)
    return json({ id: db.transaction(() => createProject(db, user, body)) })
  const [base, pid, op, id, sub, extra] = path.split('/').slice(1)
  ensure(base === 'projects' && pid && !extra, '未找到操作', 404)
  const ctx = access(db, user, pid)
  const query = Object.fromEntries(url.searchParams)
  if (!op && read) return json(db.transaction(() => workspace(ctx, query), true))
  if (!read && op === 'portfolio' && id && !sub) return json(exportPortfolio(ctx, id, body))
  if (op === 'portfolio' && id && sub === 'feishu') {
    const report = buildFeishuPortfolioReport(portfolio(ctx, id), { realm: 'demo' })
    const status = {
      enabled: false,
      configured: false,
      signed: false,
      host: null,
      reason: '在线演示环境禁止外发真实飞书群，可预览并一键复制汇总文本或卡片 JSON',
    }
    return json(
      read
        ? { status, realm: 'demo', report }
        : {
            sent: false,
            skipped: true,
            reason: status.reason,
            beijingTime: report.beijingTime,
            report,
          },
    )
  }
  if (!read && op === 'actions') {
    const { action, data } = z.object({ action: z.string(), data: z.unknown() }).parse(body)
    ensure(
      !['提交检测任务', '网页调研', '模型辅助', '核对费用', '移除成员', '采纳建议', '保存授权'].includes(
        action,
      ),
      '独立演示不支持该操作',
      403,
    )
    if (
      action === '提交检测' &&
      data &&
      typeof data === 'object' &&
      'attachment' in data &&
      data.attachment
    )
      await imageCheck(data.attachment)
    return json(dispatch(ctx, body))
  }
  if (read && op === 'leads' && !id) return json(listLeads(ctx))
  if (read && op === 'website-audits' && !id) return json(listWebsiteAudits(ctx))
  if (read && op === 'sampling-drafts' && !id) return json(listSamplingDrafts(ctx))
  if (read && op === 'membership' && !id) return json(getMembershipState(ctx))
  if (read && op === 'diagnosis-iterations' && !id)
    return json(diagnosisIterations(ctx, url.searchParams.get('entry') || undefined))
  ensure(read && id, '未开放此操作', 403)
  switch (op) {
    case 'expenses':
      return json(expenses(ctx, id, Object.fromEntries(url.searchParams)))
    case 'portfolio':
      return json(portfolio(ctx, id))
    case 'competition':
      return json(competition(ctx, id))
    case 'cockpit':
      return json(cockpit(ctx, id))
    case 'diagnosis-trace':
      return json(diagnosisTrace(ctx, id))
    case 'competitor-benchmarks':
      return json(competitorBenchmarks(ctx, id))
    case 'cells':
      return json(detail(ctx, id))
    case 'advice':
      return json(diagnose(ctx, { rid: id, qid: sub }))
    case 'shares':
      return json(readShare(ctx, id))
    case 'attachments': {
      const img = downloadAttachment(ctx, id, Number(query.until), query.token || '')
      return file(img.bytes, img.mime, 'evidence.' + (img.mime === 'image/png' ? 'png' : 'jpg'))
    }
    case 'article': {
      const v = assertPublishable(ctx, id)
      ensure(v.approved && v.customer, '文稿尚未获批')
      return file(
        '\uFEFF模拟数据，非平台实测\n' + v.title + '\n\n' + v.body.replace(/【(?:词条|事实) [^】]+】/g, ''),
        'text/plain; charset=utf-8',
        'GEO-V' + v.version + '.txt',
      )
    }
    case 'export': {
      const d = db.transaction(() => exportData(ctx, id, query), true)
      if (sub === 'delivery')
        return file(await deliveryPackage(ctx, d), 'application/zip', 'GEO-delivery.zip')
      if (sub === 'xlsx') return file(await workbook(deliveryTables(ctx, d)), excelMime, 'GEO.xlsx')
      if (sub === 'csv') return file(csvFor(d), 'text/csv; charset=utf-8', 'GEO.csv')
      if (sub === 'pdf') return file(await pdfFor(d), 'application/pdf', 'GEO.pdf')
      if (sub === 'zip') return file(await archiveFor(ctx, d), 'application/zip', 'GEO.zip')
      break
    }
  }
  throw new Problem('未开放此操作', 404)
}

// 所有数据库请求依次执行。切换标签页或应用版本时，先读最新的已保存版本。
let queue: Promise<unknown> = Promise.resolve()
export function respond(req?: Request): Promise<Response> {
  if (req) {
    const url = new URL(req.url)
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) {
      return Promise.resolve(json({ message: '请求路径无效' }, 403))
    }
  }
  async function run() {
    const data = await database()
    const db = data as unknown as NodeStore
    if (req?.method === 'GET' && new URL(req.url).pathname === '/api/health') return api(db, req)
    if (Date.now() - maintenance > 60000) {
      recover(db)
      prune(db)
      maintenance = Date.now()
    }
    try {
      for (let i = 0; i < 4; i++) if (!(await runNext(db))) break
      const response = req ? await api(db, req) : json({ ok: true })
      if (req?.method === 'POST') await runNext(db)
      return response
    } finally {
      await persist(data)
    }
  }
  const task = queue
    .then(async () => {
      await chooseStorage(req)
      if (temporary || !navigator.locks) return run()
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 8000)
      try {
        return await navigator.locks.request('geo-demo', { signal: controller.signal }, run)
      } finally {
        clearTimeout(timeout)
      }
    })
    .catch((err: unknown) => {
      if (err instanceof Problem) return json({ message: err.message }, err.status)
      if (err instanceof z.ZodError) return json({ message: err.issues[0].message }, 400)
      if (err instanceof SyntaxError) return json({ message: '请检查录入格式' }, 400)
      if (err instanceof Error && err.message.includes('UNIQUE constraint'))
        return json({ message: '记录已存在，请刷新后查看' }, 409)
      console.error('本地演示请求失败', err instanceof Error ? err.name : '未知')
      return json({ message: '演示工作区无法读取或保存。请检查浏览器存储权限后重试。' }, 500)
    })
  queue = task
  return task
}
