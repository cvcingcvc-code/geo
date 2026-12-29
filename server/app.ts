import { platformMetrics, platformReport } from './services/platform-metrics'
import { platforms } from '../shared/coverage'
import { registerQuick } from './quick'
import { registerSales } from './sales'
import { spendingSummary, reconcilePublic, pauseSpending } from './spending'
import { z } from 'zod'
import { policies } from './services/rules'
import { receiptList } from './supplier-receipts'
import { queueHealth, workerReady } from './health'
import { portfolio, exportPortfolio } from './services/portfolio'
import { dispatchPortfolioFeishu, previewPortfolioFeishu } from './services/feishu'
import { expenses } from './services/expenses'
import { competition } from './services/competition'
import { cockpit } from './services/cockpit'
import {
  competitorBenchmarks,
  diagnosisIterations,
  diagnosisTrace,
  listLeads,
  listSamplingDrafts,
  listWebsiteAudits,
} from './services/diagnosis-hub'
import { registerEntitlements } from './entitlements'
import { assertEntitlement, getMembershipState } from './services/membership'
import { deliveryPackage, deliveryTables, excelMime, workbook } from './services/delivery-book'
import { readPackage } from './daily'
import { checkUpload } from './services/upload'
import { diagnose, assertPublishable } from './services/content'
import { exportData, csvFor, archiveFor, pdfFor, readShare } from './services/reports'
import { audit, delegate } from './auth'
import { detail, downloadAttachment } from './services/evidence'
import Fastify, { type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import serveStatic from '@fastify/static'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { ZodError } from 'zod'
import { commercialMode, Problem, Store, ensure, secureCookie } from './db'
import { access, sessionUser, projects, login, logout, enroll, changePassword, type User } from './auth'
import { createWithPlan } from './intake-plan'
import { dispatch, workspace } from './commands'

export type Identity = {
  user: User | null
  demo: boolean
  demoEnabled: boolean
  protectedProfiles?: boolean
  projects: ReturnType<typeof projects>
}
export async function buildApp(live: Store, demo?: Store, readyAfter = 0) {
  const proxies = (process.env.GEO_TRUST_PROXY || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
  ensure(!proxies.some((v) => ['true', '*', '0.0.0.0/0', '::/0'].includes(v)), '请只配置可信代理地址')
  const app = Fastify({
    trustProxy: proxies.length ? proxies : false,
    bodyLimit: 4 * 1024 * 1024,
    logger: false,
    requestTimeout: 30000,
  })
  await app.register(cookie)
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        'default-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'blob:'],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        'upgrade-insecure-requests': null,
      },
    },
    strictTransportSecurity: secureCookie(),
  })
  const cookieName = 'geo_session'
  // 企业可能共用 NAT。全局额度按已验证的账号隔离，匿名请求和登录仍按来源 IP。
  await app.register(rateLimit, {
    max: 400,
    timeWindow: '1 minute',
    keyGenerator: (req) => {
      const route = req.routeOptions.url
      if (route === '/api/login' || route === '/api/demo') return 'auth:' + req.ip
      const { db, user } = identify(req)
      return user ? 'user:' + db.realm + ':' + user.id : 'anonymous:' + req.ip
    },
  })
  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, req, reply) => {
    if (error instanceof Problem) return reply.status(error.status).send({ message: error.message })
    if (error instanceof ZodError) {
      const issue = error.issues[0]
      return reply.status(400).send({
        message:
          issue && /[\u3400-\u9fff]/.test(issue.message)
            ? issue.message
            : '请检查必填项、格式和长度' + (issue?.path.length ? '（' + issue.path.join('.') + '）' : ''),
      })
    }
    if (error.statusCode && error.statusCode < 500)
      return reply.status(error.statusCode).send({
        message:
          ({ 413: '提交内容过大', 429: '操作频繁，请稍后再试' } as Record<number, string>)[
            error.statusCode
          ] || '请求格式不正确',
      })
    if (error.code === 'ERR_SQLITE_ERROR' && /database (?:table )?is (?:busy|locked)/i.test(error.message))
      return reply.status(503).send({ message: '数据正在写入，请先刷新核对保存状态，再决定是否重试' })
    if (error.code === 'ERR_SQLITE_ERROR' && error.message.startsWith('UNIQUE constraint'))
      return reply.status(409).send({ message: '已存在相同记录，请刷新后查看' })
    console.error(
      '请求处理失败',
      req.id,
      error.name,
      error.code,
      error.stack
        ?.split('\n')
        .filter((l) => l.trim().startsWith('at '))
        .slice(0, 4),
    )
    return reply.status(500).send({ message: '暂时无法完成，请稍后再试。编号 ' + req.id })
  })
  app.addHook('onRequest', async (req, res) => {
    if (!req.url.startsWith('/api/')) return
    res.header('Cache-Control', 'private, no-store')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      ensure(
        req.headers['x-geo-request'] === '1' &&
          req.headers['content-type']?.split(';')[0] === 'application/json',
        '不支持的提交方式',
        403,
      )
      ensure(
        !req.headers['sec-fetch-site'] || ['same-origin', 'none'].includes(req.headers['sec-fetch-site']),
        '请从本站发起操作',
        403,
      )
      if (process.env.PUBLIC_ORIGIN && req.headers.origin)
        ensure(req.headers.origin === process.env.PUBLIC_ORIGIN, '请求域名不匹配', 403)
    }
  })
  function identify(req: FastifyRequest) {
    const token = req.cookies[cookieName] || ''
    const db = token.startsWith('demo.') && demo ? demo : live
    return { token, db, user: token ? sessionUser(db, token) : undefined }
  }
  function auth(req: FastifyRequest) {
    const { db, user } = identify(req)
    ensure(user, '请登录后访问', 401)
    return { db, user }
  }
  function context(req: FastifyRequest) {
    const { db, user } = auth(req)
    return access(db, user, (req.params as { pid: string }).pid)
  }
  registerQuick(app, live)
  registerEntitlements(app, live)
  registerSales(app, live)
  function globalAdmin(req: FastifyRequest) {
    const { user, db } = auth(req)
    ensure(db === live && user.admin === 1, '仅平台管理员可执行此操作', 403)
    return user
  }
  app.get('/api/spending', async (req) => {
    globalAdmin(req)
    return {
      ...spendingSummary(live),
      queue: queueHealth(live, readyAfter),
      pending: live.all(
        `SELECT call,cents,created FROM public_costs p WHERE settled IS NULL
        AND NOT EXISTS (SELECT 1 FROM quick_attempts a WHERE a.id=p.call AND a.status='reserved')
        ORDER BY created LIMIT 100`,
      ),
    }
  })
  app.get('/api/spending/receipts', async (req) => {
    globalAdmin(req)
    const query = z.object({ call: z.string().trim().max(160).optional() }).parse(req.query)
    return receiptList(live, query.call)
  })
  app.post('/api/spending', async (req) => {
    const user = globalAdmin(req)
    const action = z
      .union([
        z.object({ paused: z.boolean() }).strict(),
        z.object({ call: z.string().min(1).max(160), cents: z.number().int().nonnegative() }).strict(),
      ])
      .parse(req.body)
    if ('paused' in action) pauseSpending(live, user, action.paused)
    else reconcilePublic(live, user, action.call, action.cents)
    return { ok: true }
  })
  app.get('/api/ready', async (_, res) => {
    const ok =
      workerReady(live, undefined, readyAfter) && (!demo || workerReady(demo, undefined, readyAfter))
    return res.status(ok ? 200 : 503).send({ ok })
  })
  app.get('/api/health', async () => ({ ok: live.count('SELECT 1 n') === 1 }))
  app.get('/api/session', async (req): Promise<Identity> => {
    const { db, user } = identify(req)
    return {
      user: user ?? null,
      demo: db.realm === 'demo',
      demoEnabled: !!demo,
      protectedProfiles: db === live && commercialMode(),
      projects: user ? projects(db, user) : [],
    }
  })
  app.post(
    '/api/login',
    { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } },
    async (req, res) => {
      const token = await login(live, req.body)
      const old = identify(req)
      if (old.user) logout(old.db, old.token)
      res.setCookie(cookieName, token, cookieOptions)
      return { ok: true }
    },
  )
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookie(),
    path: '/',
    maxAge: 43200,
  } as const
  app.post(
    '/api/demo',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req, res) => {
      ensure(demo, '演示环境未启用', 404)
      const token = await login(demo, req.body)
      const old = identify(req)
      if (old.user) logout(old.db, old.token)
      res.setCookie(cookieName, token, cookieOptions)
      return { ok: true }
    },
  )
  app.post(
    '/api/account/password',
    { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } },
    async (req, res) => {
      const { db, user } = auth(req)
      await changePassword(db, user, req.body)
      res.clearCookie(cookieName, { path: '/' })
      return { ok: true }
    },
  )
  app.post('/api/logout', async (req, res) => {
    const { db, token } = identify(req)
    logout(db, token)
    res.clearCookie(cookieName, { path: '/' })
    return { ok: true }
  })
  app.post('/api/projects', async (req) => {
    const { db, user } = auth(req)
    return { id: createWithPlan(db, user, req.body) }
  })
  const base = '/api/projects/:pid'
  app.get(base, async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => workspace(ctx, req.query as Record<string, string>), true)
  })
  app.post(base + '/delegate', async (req) => ({ id: delegate(context(req), req.body) }))
  app.post(base + '/members', async (req) => ({ id: await enroll(context(req), req.body) }))
  app.post(base + '/actions', async (req) => {
    await checkUpload(context(req), req.body)
    return dispatch(context(req), req.body)
  })
  app.get(base + '/metrics/:rid', async (req, res) => {
    const ctx = context(req)
    const { rid } = req.params as { rid: string }
    const raw = z
      .object({ platforms: z.string().max(50), format: z.literal('csv').optional() })
      .parse(req.query)
    const selected = z.array(z.enum(platforms)).min(1).max(4).parse(raw.platforms.split(','))
    if (raw.format === 'csv') {
      const file = ctx.db.transaction(() => {
        const csv = platformReport(ctx, rid, selected)
        audit(ctx.db, ctx.pid, ctx.user.id, '导出平台补充报告', rid + '/' + selected.join(','))
        return csv
      })
      return res
        .header('Content-Disposition', 'attachment; filename="GEO-platforms.csv"')
        .type('text/csv; charset=utf-8')
        .send(file)
    }
    return ctx.db.transaction(() => platformMetrics(ctx, rid, selected), true)
  })
  app.get(base + '/expenses/:window', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(
      () => expenses(ctx, (req.params as { window: string }).window, req.query as Record<string, string>),
      true,
    )
  })
  app.get(base + '/portfolio/:id', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => portfolio(ctx, (req.params as { id: string }).id), true)
  })
  app.post(base + '/portfolio/:id', async (req) =>
    exportPortfolio(context(req), (req.params as { id: string }).id, req.body),
  )
  app.get(base + '/portfolio/:id/feishu', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => previewPortfolioFeishu(ctx, (req.params as { id: string }).id), true)
  })
  app.post(base + '/portfolio/:id/feishu', async (req) =>
    dispatchPortfolioFeishu(context(req), (req.params as { id: string }).id),
  )
  app.get(base + '/competition/:id', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => competition(ctx, (req.params as { id: string }).id), true)
  })
  app.get(base + '/cockpit/:id', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => cockpit(ctx, (req.params as { id: string }).id), true)
  })
  app.get(base + '/diagnosis-iterations', async (req) => {
    const ctx = context(req)
    const entry = (req.query as { entry?: string })?.entry
    return ctx.db.transaction(() => diagnosisIterations(ctx, entry), true)
  })
  app.get(base + '/diagnosis-trace/:id', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => diagnosisTrace(ctx, (req.params as { id: string }).id), true)
  })
  app.get(base + '/competitor-benchmarks/:id', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => competitorBenchmarks(ctx, (req.params as { id: string }).id), true)
  })
  app.get(base + '/leads', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => listLeads(ctx), true)
  })
  app.get(base + '/website-audits', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => listWebsiteAudits(ctx), true)
  })
  app.get(base + '/sampling-drafts', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => listSamplingDrafts(ctx), true)
  })
  app.get(base + '/membership', async (req) => {
    const ctx = context(req)
    return ctx.db.transaction(() => getMembershipState(ctx), true)
  })
  app.get(base + '/daily/:id', async (req, res) => {
    const ctx = context(req)
    assertEntitlement(ctx, 'download')
    const bytes = readPackage(ctx, (req.params as { id: string }).id)
    return res
      .header('Content-Disposition', 'attachment; filename="GEO-delivery.zip"')
      .type('application/zip')
      .send(bytes)
  })
  app.get(base + '/advice/:rid/:qid', async (req) => diagnose(context(req), req.params))
  app.get(base + '/article/:id', async (req, res) => {
    const ctx = context(req)
    const v = assertPublishable(ctx, (req.params as { id: string }).id)
    ensure(v.approved && v.customer, '文稿尚未获批')
    audit(ctx.db, ctx.pid, ctx.user.id, '导出已审文稿', v.id)
    res.header('Content-Disposition', 'attachment; filename="GEO-V' + v.version + '.txt"')
    return res
      .type('text/plain; charset=utf-8')
      .send(
        '\uFEFF' +
          (ctx.db.realm === 'demo' ? '模拟数据，非平台实测\n' : '') +
          v.title +
          '\n\n' +
          v.body.replace(/【(?:词条|事实) [^】]+】/g, ''),
      )
  })
  app.get(base + '/shares/:id', async (req) => {
    const ctx = context(req)
    assertEntitlement(ctx, 'download')
    return readShare(ctx, (req.params as { id: string }).id)
  })
  app.get(
    base + '/export/:rid/:format',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, res) => {
      const ctx = context(req)
      const { rid, format } = req.params as { rid: string; format: string }
      ensure(['pdf', 'csv', 'zip', 'xlsx', 'delivery'].includes(format), '格式不支持')
      const grant = () => {
        const current = context(req)
        assertEntitlement(current, 'download')
        const entry = ctx.db.one<{ entry: Parameters<typeof policies>[1] }>(
          'SELECT entry FROM rounds WHERE pid=? AND id=?',
          ctx.pid,
          rid,
        ).entry
        const time = Date.now()
        const evidence = ctx.db.one(
          `SELECT min(a.expires) AS nearest,count(*) AS records FROM attempts a
          JOIN cells c ON a.cell=c.id AND a.pid=c.pid JOIN rounds r ON r.id=c.rid AND r.pid=c.pid
          WHERE a.pid=? AND r.entry=? AND a.purged IS NULL AND a.expires>?`,
          ctx.pid,
          entry,
          time,
        )
        return JSON.stringify([current.user.id, current.role, policies(current, entry), evidence])
      }
      const { d, permission } = ctx.db.transaction(
        () => ({ permission: grant(), d: exportData(ctx, rid, req.query as Record<string, string>) }),
        true,
      )
      const send = (mime: string, bytes: Buffer | string) => {
        ensure(permission === grant(), '生成期间权限或证据已变化，请刷新后重试', 409)
        audit(ctx.db, ctx.pid, ctx.user.id, '导出 ' + format, rid)
        return res.type(mime).send(bytes)
      }
      res.header(
        'Content-Disposition',
        'attachment; filename="GEO-R' +
          d.round.no +
          (d.filtered ? '-filtered' : '-all') +
          '.' +
          (format === 'delivery' ? 'zip' : format) +
          '"',
      )
      if (format === 'delivery') return send('application/zip', await deliveryPackage(ctx, d))
      if (format === 'xlsx') return send(excelMime, await workbook(deliveryTables(ctx, d)))
      if (format === 'csv') return send('text/csv; charset=utf-8', csvFor(d))
      if (format === 'pdf') return send('application/pdf', await pdfFor(d))
      return send('application/zip', await archiveFor(ctx, d))
    },
  )
  app.get(base + '/cells/:cell', async (req) => detail(context(req), (req.params as { cell: string }).cell))
  app.get(base + '/attachments/:id', async (req, res) => {
    const query = req.query as Record<string, string>
    const file = downloadAttachment(
      context(req),
      (req.params as { id: string }).id,
      Number(query.until),
      query.token,
    )
    res
      .type(file.mime)
      .header(
        'Content-Disposition',
        'attachment; filename="evidence.' + (file.mime === 'image/png' ? 'png' : 'jpg') + '"',
      )
    return res.send(file.bytes)
  })
  if (existsSync('dist/index.html')) {
    await app.register(serveStatic, { root: resolve('dist'), index: 'index.html' })
    for (const path of ['/quick', '/sales', '/control', '/entitlements']) {
      app.get(path, (_, res) => res.sendFile('index.html'))
    }
    app.get('/login', (_, res) => res.sendFile('index.html'))
    app.get('/demo', (_, res) => res.sendFile('index.html'))
  }
  return app
}
