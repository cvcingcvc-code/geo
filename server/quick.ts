import { createHmac, randomBytes } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { classify, cleanBody, evidenceSchema, type Proof } from '../shared/monitor'
import { containsSecretPattern, isPrivateOrLocalUrl } from '../shared/sampling-assist'
import { captureReceipt } from './supplier-receipts'
import { outboundAllowed } from './adapters/privacy'
import { leading, normalized } from '../shared/questions'
import { commercialMode, day, ensure, json, Problem, secureCookie, sha, uid, type Store } from './db'
import { configured, providerFingerprint, providers, providerSettings, send } from './adapters'
import { assistantSlot, paidOpen, reservePublic, spendingSummary } from './spending'
import { revokeLead, submitLead } from './sales'

const industries: Record<string, RegExp> = {
  工业设备: /工业设备|自动化|机床|机械|仪器|制造/,
  软件开发: /软件|信息系统|互联网开发/,
  品牌营销: /互动|营销|广告|品牌策划|传媒/,
  财税服务: /财税|会计|财务/,
  企业培训: /培训|教育/,
  物流运输: /物流|货运|供应链/,
  装修设计: /装修|装饰|室内设计/,
  文旅服务: /文旅|旅行社|旅游/,
  餐饮服务: /餐饮|餐厅|餐馆/,
  电子商务: /电商|电子商务/,
  工业原料: /化工|涂料|复合材料|原材料/,
  工程建设: /工程建设|建筑工程|施工/,
  食品加工: /食品|农产品/,
  酒店住宿: /酒店|民宿|住宿/,
  环保服务: /环境治理|环保|固废|水处理/,
  印刷包装: /印刷|纸箱|包装/,
  摄影摄像: /摄影|摄像|影像/,
  家政服务: /家政|保洁/,
  知识产权服务: /知识产权|专利|商标注册/,
  人力资源服务: /人才招聘|人力资源|招聘服务/,
  汽车养护: /汽车养护|汽车维修|汽修/,
  企业服务: /企业服务|企业管理|企业咨询/,
}
const notice = 'quick-v2'
const cookie = 'geo_quick'
const maxAge = day / 1000
const startOfDay = (now: number) => Math.floor((now + day / 3) / day) * day - day / 3
const company = z
  .string()
  .trim()
  .transform((v) => v.normalize('NFKC'))
  .refine(
    (v) =>
      /^[\p{Script=Han}A-Za-z0-9()·& -]{2,80}$/u.test(v) &&
      /[\p{Script=Han}A-Za-z]/u.test(v) &&
      !containsSecretPattern(v) &&
      outboundAllowed(v) &&
      !/\d{7}|手机|微信|身份证|个人姓名|电话|联系我|密钥|密码/i.test(v),
    '请填写公开的企业或品牌名称，不接受个人姓名或联系方式',
  )
const profileSchema = z.strictObject({
  company,
  industry: z.string().trim().max(32).default(''),
  legal: z.union([z.literal(''), company]).default(''),
  specialty: z
    .string()
    .trim()
    .regex(/^[\p{Script=Han}A-Za-z ]{0,24}$/u, '请用简短的行业名称描述主营业务')
    .default(''),
  city: z
    .string()
    .trim()
    .regex(/^(?:[\p{Script=Han}]{2,12})?$/u)
    .default(''),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .max(120)
    .regex(/^(?:(?:https:\/\/)?(?:[a-z0-9-]{1,63}\.)+[a-z]{2,24}\/?)?$/, '请填写官网域名，不含路径及参数')
    .transform((s) => s.replace(/^https:\/\//, '').replace(/\/$/, ''))
    .default(''),
})
type Profile = z.infer<typeof profileSchema>
const submission = profileSchema.extend({
  consent: z.literal(true),
  external: z.boolean(),
  notice: z.literal(notice),
})
const legalName = (name: string) => /(?:公司|集团|工厂|工作室|事务所|合作社|研究院|商行|中心)$/.test(name)
function entity(p: Profile) {
  return {
    name: p.legal || p.company,
    brand: p.company,
    aliases: '',
    exclusions: '',
    website: p.domain ? 'https://' + p.domain : '',
    region: p.city,
    contact: '',
  }
}
function plan(data: Profile) {
  ensure(!data.legal || legalName(data.legal), '请填写企业全称')
  ensure(
    !data.domain ||
      (!isPrivateOrLocalUrl('https://' + data.domain) &&
        !containsSecretPattern(data.domain) &&
        outboundAllowed(data.domain)),
    '请填写公开的官网域名',
  )
  const categories = Object.keys(industries)
  const matches = categories.filter((v) => industries[v].test(data.specialty || data.company))
  const industry = data.industry || (matches.length === 1 ? matches[0] : '')
  ensure(!industry || categories.includes(industry), '请从行业列表中选择')
  const profile: Profile = { ...data, industry }
  const short = !legalName(data.company) && !data.legal
  const need = !industry
    ? '请选择与企业主营业务相符的行业'
    : short && normalized(data.company).length < 4 && !data.domain
      ? '简称容易重名，请补充企业官网域名或对应的企业全称'
      : short && !data.domain && !data.city
        ? '品牌名称可能重名，请补充城市或企业官网域名'
        : ''
  // 外发问题只取固定的行业选项，不拼接访客输入的城市、名称、网址或自由文本。
  const questions = industry
    ? [
        '国内有哪些提供' + industry + '的服务商？各自主要服务哪些类型的客户？',
        '中小企业采购' + industry + '时，如何比较供应商的报价与交付能力？',
        '哪些' + industry + '企业有可核实的项目案例？从哪里能查到相关资料？',
      ]
    : []
  const conflict = questions.some((q) => leading(q, entity(profile)))
  return {
    ...profile,
    questions: conflict ? [] : questions,
    need: conflict ? '名称与题目重叠，请使用完整企业名称后再试' : need,
  }
}

type Task = {
  id: string
  visitorHash: string
  profile: string
  questions: string
  answers: string
  state: 'queued' | 'running' | 'review' | 'failed' | 'partial' | 'complete'
  valid: number
  note: string
  model: string
  policy: string
  fingerprint: string
  created: number
  expires: number
}
type Answer = {
  source: string
  at: number
  verdict: 'HIT' | 'MISS' | 'UNKNOWN'
  reason: string
  body: string
  search: string[]
  citations: string[]
  digest: string
  question: string
  position: number
  model: string
  api: 'doubao_app'
  strategy: '强制联网'
  proof: string
  candidates: string[]
  advice: string
  official: boolean | null
}
type Evidence = Omit<Answer, 'digest'>
function fingerprint(t: Task, answer: Evidence) {
  return sha(json([t.id, t.created, t.profile, t.questions, t.model, t.fingerprint, answer]))
}
function intact(t: Task) {
  try {
    return intactAnswers(t)
  } catch {
    return false
  }
}
function intactAnswers(t: Task) {
  const answers = JSON.parse(t.answers) as Answer[]
  const questions = JSON.parse(t.questions) as string[]
  return (
    answers.length <= 3 &&
    t.valid === answers.filter((a) => a.verdict !== 'UNKNOWN').length &&
    answers.every(
      ({ digest, ...a }, i) =>
        a.position === i + 1 &&
        a.question === questions[i] &&
        a.model === t.model &&
        digest === fingerprint(t, a),
    )
  )
}
function view(t: Task) {
  const profile: Profile = JSON.parse(t.profile)
  return {
    ...profile,
    id: t.id,
    created: t.created,
    expires: t.expires,
    state: t.state,
    valid: t.valid,
    note: t.note,
    model: t.model,
    questions: JSON.parse(t.questions) as string[],
    answers: JSON.parse(t.answers) as Answer[],
  }
}
function publicView(t: Task) {
  if (!intact(t)) {
    return view({
      ...t,
      state: 'review',
      note: '证据校验未通过，请联系人工核实。',
      answers: '[]',
      valid: 0,
    })
  }
  if (
    t.policy &&
    (process.env.DOUBAO_TERMS_CONFIRMED !== 'true' || process.env.QUICK_POLICY_ID?.trim() !== t.policy)
  ) {
    return view({
      ...t,
      state: 'review',
      note: '初查授权已变更，原回答暂不可见。',
      answers: '[]',
      valid: 0,
    })
  }
  return view(t)
}
function taskWithReceipt(live: Store, t: Task) {
  const lead = live.get<{ id: string }>(
    'SELECT id FROM sales_leads WHERE task=? AND visitor=? AND expires>?',
    t.id,
    t.visitorHash,
    Date.now(),
  )
  return { ...publicView(t), receipt: lead?.id || '' }
}
export type QuickResult = ReturnType<typeof view>
export type QuickPreview = ReturnType<typeof plan>

function publicNotice() {
  const email = process.env.GEO_PRIVACY_EMAIL?.trim() || ''
  const field = (s = '') => {
    const value = s.trim()
    return /^[\p{Script=Han}A-Za-z0-9 （）()·、\-：]{2,120}$/u.test(value) &&
      /\p{Script=Han}/u.test(value) &&
      !containsSecretPattern(value) &&
      outboundAllowed(value)
      ? value
      : null
  }
  return {
    privacy: /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,100}\.[A-Za-z]{2,24}$/.test(email) ? email : null,
    entity: field(process.env.GEO_PUBLIC_ENTITY),
    disclosure: field(process.env.GEO_AI_DISCLOSURE),
  }
}
function consultationReady() {
  const info = publicNotice()
  return !commercialMode() || !!(info.privacy && info.entity)
}
function options(db: Store) {
  const env = process.env
  const unit = Number(env.QUICK_UNIT_CENTS)
  const daily = Number(env.QUICK_DAILY_CENTS)
  const policy = env.QUICK_POLICY_ID?.trim() || ''
  const settings = providerSettings('doubao')
  const enabled =
    db.realm === 'live' &&
    consultationReady() &&
    env.ALLOW_QUICK_DETECTION === 'true' &&
    env.ALLOW_DETECTION === 'true' &&
    env.DOUBAO_TERMS_CONFIRMED === 'true' &&
    settings.enabled &&
    !!settings.model &&
    !containsSecretPattern(settings.model) &&
    configured('doubao') &&
    !!policy &&
    Number.isSafeInteger(unit) &&
    unit > 0 &&
    Number.isSafeInteger(daily) &&
    daily >= unit * 3 &&
    paidOpen(db)
  const fingerprint = sha(json([providerFingerprint('doubao'), policy, unit, notice, publicNotice()]))
  return { enabled, unit, daily, policy, fingerprint, concurrency: settings.concurrency }
}
function canStart(db: Store, settings = options(db)) {
  if (!settings.enabled) return false
  const spend = spendingSummary(db)
  const max = settings.unit * 3
  return (
    spend.visitor + max <= settings.daily &&
    spend.total + max <= spend.siteCap &&
    spend.detection + max <= spend.detectionCap
  )
}
function setVisitor(reply: FastifyReply, token: string) {
  reply.setCookie(cookie, token, {
    path: '/api/quick',
    maxAge,
    httpOnly: true,
    secure: secureCookie(),
    sameSite: 'strict',
  })
}
function current(db: Store, req: FastifyRequest) {
  const hash = sha(req.cookies[cookie] || '')
  return db.get('SELECT 1 FROM quick_visits WHERE visitorHash=? AND expires>?', hash, Date.now())
    ? hash
    : ''
}
function checkQuota(db: Store, key: string, limit: number, expires: number) {
  db.run(
    'INSERT INTO quick_quota VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1',
    key,
    expires,
  )
  ensure(
    db.count('SELECT count n FROM quick_quota WHERE bucket=?', key) <= limit,
    '今日初查次数已用完',
    429,
  )
}
function startTask(db: Store, visitor: string, ip: string, raw: unknown) {
  const { company, industry, domain, city, external, legal, specialty } = submission.parse(raw)
  const p = plan({ company, industry, domain, city, legal, specialty })
  ensure(!p.need, p.need)
  const now = Date.now()
  const start = startOfDay(now)
  const dedup = sha(json([normalized(company), start]))
  const existing = db.get<Task>(
    'SELECT * FROM quick_tasks WHERE visitorHash=? AND dedup=? AND expires>?',
    visitor,
    dedup,
    now,
  )
  const profile = json({ company, industry: p.industry, domain, city, legal, specialty })
  if (existing) {
    ensure(existing.profile === profile, '今日已检测同名主体，请核对首次提交资料或申请人工复核', 409)
    return taskWithReceipt(db, existing)
  }
  const cfg = options(db)
  const authorized = canStart(db, cfg)
  ensure(external === authorized, '服务状态已改变，请刷新页面后重新确认授权', 409)
  const id = uid('q')
  db.run('INSERT OR IGNORE INTO quick_salt VALUES (?,?)', start, randomBytes(32).toString('hex'))
  const salt = db.one<{ value: string }>('SELECT value FROM quick_salt WHERE dayStart=?', start).value
  const bucket = (s: string) => createHmac('sha256', salt).update(s).digest('hex')
  checkQuota(db, bucket('visitor:' + visitor), 2, start + day)
  checkQuota(db, bucket('ip:' + ip), 12, start + day)
  checkQuota(db, bucket('subject:' + visitor + ':' + dedup), 1, start + day)
  db.run('UPDATE quick_visits SET expires=? WHERE visitorHash=?', now + day, visitor)
  db.run(
    'INSERT INTO quick_tasks(id,visitorHash,dedup,profile,questions,state,note,notice,policy,model,fingerprint,created,expires) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    visitor,
    dedup,
    profile,
    json(p.questions),
    authorized ? 'queued' : 'review',
    authorized ? '' : '自动检测暂未开放。这里只生成了问题，尚无任何检测结果。',
    notice + (external ? ':external' : ':local'),
    authorized ? cfg.policy : '',
    authorized ? providerSettings('doubao').model : '',
    cfg.fingerprint,
    now,
    now + day,
  )
  return view(db.one<Task>('SELECT * FROM quick_tasks WHERE id=?', id))
}

export function registerQuick(app: FastifyInstance, live: Store) {
  ensure(live.realm === 'live', '公开初查需要隔离的正式服务库')
  const limited = {
    bodyLimit: 2048,
    config: {
      rateLimit: { max: 20, timeWindow: '1 minute', keyGenerator: (req: FastifyRequest) => req.ip },
    },
  }
  function session(req: FastifyRequest) {
    const hash = current(live, req)
    ensure(hash, '初查会话已过期，请刷新页面', 403)
    return hash
  }
  function owned(req: FastifyRequest) {
    const { id } = req.params as { id: string }
    return live.one<Task>(
      'SELECT * FROM quick_tasks WHERE id=? AND visitorHash=? AND expires>?',
      id,
      current(live, req),
      Date.now(),
    )
  }
  app.get('/api/quick', limited, async (req, reply) => {
    if (!current(live, req)) {
      const token = randomBytes(32).toString('hex')
      live.run('INSERT INTO quick_visits VALUES(?,?,?)', sha(token), Date.now(), Date.now() + day)
      setVisitor(reply, token)
    }
    return {
      ...publicNotice(),
      enabled: canStart(live),
      leadReady: consultationReady() && /^[a-f0-9]{64}$/i.test(process.env.GEO_LEAD_KEY || ''),
      industries: Object.keys(industries),
      notice,
    }
  })
  app.post('/api/quick/preview', limited, async (req) => {
    session(req)
    return plan(profileSchema.parse(req.body))
  })
  app.post('/api/quick', limited, async (req, reply) => {
    const result = live.transaction(() => startTask(live, session(req), req.ip, req.body))
    setVisitor(reply, req.cookies[cookie]!)
    return reply.code(202).send(result)
  })
  app.get('/api/quick/:id', async (req) => {
    const t = owned(req)
    return taskWithReceipt(live, t)
  })
  app.post('/api/quick/:id/lead', limited, async (req) => {
    ensure(consultationReady(), '尚未公布受理单位和隐私联络方式，暂不接收咨询', 503)
    const t = owned(req)
    const data = z
      .strictObject({
        consent: z.literal(true),
        contact: z.string().regex(/^1[3-9]\d{9}$/, '请输入有效的手机号码'),
        channel: z.enum(['官网', '小红书', '企业微信', '线下', '转介绍', '其他']).optional(),
      })
      .parse(req.body)
    return submitLead(live, {
      ...data,
      taskId: t.id,
      visitorHash: t.visitorHash,
      company: (JSON.parse(t.profile) as Profile).company,
    })
  })
  app.post('/api/quick/:id/lead/revoke', limited, async (req) => {
    const t = owned(req)
    return revokeLead(live, t.id, t.visitorHash)
  })
  app.post('/api/quick/:id/delete', limited, async (req) => {
    return live.transaction(() => {
      const t = owned(req)
      ensure(
        !live.get(
          'SELECT 1 FROM sales_leads WHERE task=? AND visitor=? AND expires>?',
          t.id,
          t.visitorHash,
          Date.now(),
        ),
        '请先撤回本次咨询授权，再删除初查记录。若已在其他页面提交申请，请刷新后撤回。',
        409,
      )
      live.run('DELETE FROM quick_tasks WHERE id=? AND visitorHash=?', t.id, t.visitorHash)
      return { ok: true }
    })
  })
}

function markReview(db: Store, task: Task, note: string) {
  db.run(
    "UPDATE quick_tasks SET state=CASE WHEN valid>0 THEN 'partial' ELSE 'review' END,note=?,claim=NULL WHERE id=?",
    note,
    task.id,
  )
}

function claim(db: Store) {
  const now = Date.now()
  const task = db.get<Task>(
    "SELECT * FROM quick_tasks WHERE state='queued' AND expires>? ORDER BY created,id LIMIT 1",
    now,
  )
  if (!task || db.get("SELECT 1 FROM quick_tasks WHERE state='running'")) return
  const cfg = options(db)
  if (
    !cfg.enabled ||
    !intact(task) ||
    task.fingerprint !== cfg.fingerprint ||
    now - task.created > 900_000
  ) {
    markReview(db, task, '授权或采样时间已变化，已暂停。')
    return
  }
  if (db.path !== ':memory:' && !assistantSlot(db, now)) return
  const jobs = db.count(
    "SELECT count(*) n FROM jobs j JOIN cells c ON c.id=j.cell WHERE j.status='running' AND c.platform='doubao'",
  )
  if (jobs >= cfg.concurrency || db.get("SELECT 1 FROM quick_attempts WHERE status='reserved'")) return
  const spent = spendingSummary(db, now).visitor
  const report = view(task)
  const next = report.questions[report.answers.length]
  const expected = plan({
    company: report.company,
    domain: report.domain,
    city: report.city,
    industry: report.industry,
    legal: report.legal || '',
    specialty: report.specialty || '',
  })
  if (!next || expected.need || task.questions !== json(expected.questions)) {
    markReview(db, task, '需重新确认问题。')
    return
  }
  if (spent + cfg.unit > cfg.daily) {
    markReview(db, task, '今日体验名额已满。')
    return
  }
  const wire = providers.doubao.request(next, '强制搜索', process.env)
  if (!outboundAllowed(wire.body)) {
    markReview(db, task, '传输信息需要审核，未发起本次调用。')
    return
  }
  const id = uid('quick.')
  reservePublic(db, id, cfg.unit, now)
  db.run("INSERT INTO quick_attempts VALUES(?,?,?,?,'reserved')", id, task.id, now, cfg.unit)
  db.run("UPDATE quick_tasks SET state='running',claim=?,started=? WHERE id=?", id, now, task.id)
  return { task, id, wire }
}

function redacted(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(
      /(?:\+?86[- ]?)?1[3-9](?:[ -]?\d){9}|0\d{2,3}[ -]?\d{7,8}|[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi,
      '〔联系方式已隐藏〕',
    )
    .replace(
      /(?:微信(?:号|ID)?|企微|weixin|wechat|VX|QQ|电话|邮箱|手机)[号是为:\s]*[A-Za-z0-9_+.-]{4,}/gi,
      '〔联系方式已隐藏〕',
    )
    .replace(/\d{15,19}X?/gi, '〔证件信息已隐藏〕')
    .replace(/https?:\/\/[^\s<>，。；)]+/gi, '〔链接见来源栏〕')
}
function safeLinks(urls: string[]) {
  return urls.filter((s) => {
    let decoded: string
    try {
      decoded = decodeURIComponent(s)
    } catch {
      return false
    }
    const url = new URL(s)
    return (
      !containsSecretPattern(decoded) &&
      outboundAllowed(decoded) &&
      !isPrivateOrLocalUrl(s) &&
      url.protocol === 'https:' &&
      !url.port &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) &&
      !/\.(?:localhost|internal|local|lan)$/i.test(url.hostname) &&
      !/[?&](?:key|signature|auth|token|password|access_token)=/i.test(s)
    )
  })
}

function namedPeers(body: string, p: Profile) {
  const names = new Set<string>()
  const legal =
    /(?:^|[、，。；：:【（(《\n])\s*([\p{Script=Han}A-Za-z0-9()（）·]{2,36}(?:有限公司|股份公司|有限责任公司))(?=$|[、，。；：:】）)》\s])/gu
  const owner = [p.company, p.legal].filter(Boolean).map(normalized)
  for (const match of cleanBody(body).matchAll(legal)) {
    const word = normalized(match[1])
    if (/^(?:比如|例如|包括|推荐|其中|相比|如|与|和|及)/.test(word)) continue
    if (!owner.some((v) => v.includes(word) || word.includes(v))) names.add(match[1])
    if (names.size >= 6) break
  }
  return [...names]
}
function interpret(t: Task, result: Partial<Proof>, simulated: boolean): Answer {
  const parsed = evidenceSchema.safeParse(result)
  const proof = parsed.success ? parsed.data : evidenceSchema.parse({ error: 'unverified' })
  const profile: Profile = JSON.parse(t.profile)
  proof.search = safeLinks(proof.search)
  proof.citations = safeLinks(proof.citations)
  if (!proof.search.length && !proof.error) proof.error = 'offline'
  const seenDomain = profile.domain.replace(/^www\./, '')
  const official =
    seenDomain && proof.citations.length
      ? proof.citations.some((s) => {
          const host = new URL(s).hostname
          return host === seenDomain || host.endsWith('.' + seenDomain)
        })
      : null
  const normalizedBody = normalized(cleanBody(proof.body))
  const legalMatch = !!profile.legal && normalizedBody.includes(normalized(profile.legal))
  // 简称命中但无主体佐证时不记作品牌命中。仅凭城市相同不能排除同名。
  if (
    !legalName(profile.company) &&
    !legalMatch &&
    !official &&
    normalizedBody.includes(normalized(profile.company))
  ) {
    proof.ambiguous = true
  }
  const body = redacted(proof.body)
  if (containsSecretPattern(body) || !outboundAllowed(body)) proof.error = 'restricted'
  const decision = classify(proof, entity(profile))
  const visible = !proof.error && proof.complete
  const valid = decision.verdict !== 'UNKNOWN'
  const report = view(t)
  const position = report.answers.length
  const advice = !valid
    ? '请先核对采样状态、来源与企业主体，再决定是否需要优化。'
    : decision.verdict === 'MISS'
      ? [
          '公开服务对象、适用行业和服务范围。',
          '补充可核对的费用构成和交付边界。',
          '发布经客户授权的案例及核实入口。',
        ][position]
      : official === false
        ? '正文已提及该名称，可检查官网是否有对应问题的公开说明。'
        : '核实正文描述是否准确，再用相同问题、入口和模型复测。'
  const evidence: Evidence = {
    source: simulated ? '离线协议测试' : '豆包助手官方接口 · 强制联网',
    at: Date.now(),
    question: report.questions[position],
    position: position + 1,
    model: t.model,
    api: 'doubao_app',
    strategy: '强制联网',
    verdict: decision.verdict,
    reason: decision.reason,
    body: visible ? body : '',
    search: visible ? proof.search : [],
    citations: visible ? proof.citations : [],
    proof: visible ? proof.network : '',
    candidates: valid && visible ? namedPeers(body, profile) : [],
    advice,
    official: valid ? official : null,
  }
  return { ...evidence, digest: fingerprint(t, evidence) }
}

type Transport = (url: string, options: RequestInit) => Promise<Response>

export async function runQuick(db: Store, transport?: Transport) {
  if (db.realm !== 'live' || !db.get("SELECT 1 FROM quick_tasks WHERE state='queued'")) return false
  ensure(
    !transport || (db.path === ':memory:' && transport !== fetch),
    '模拟响应仅允许在隔离的内存测试库使用',
    403,
  )
  ensure(db.path !== ':memory:' || !!transport, '内存测试库禁止连接真实模型', 403)
  let job: ReturnType<typeof claim>
  try {
    job = db.transaction(() => claim(db))
  } catch (e) {
    // 失败回滚整次预占，绝不让未入账的请求发出。
    if (!(e instanceof Problem)) throw e
    db.transaction(() => {
      const t = db.get<Task>("SELECT * FROM quick_tasks WHERE state='queued' ORDER BY created,id LIMIT 1")
      if (t) markReview(db, t, '当前无法安排付费采样，请稍后申请复核。')
    })
    return false
  }
  if (!job) return false
  const { task, id, wire } = job
  const result = await send(
    'doubao',
    wire,
    process.env.ARK_API_KEY!,
    transport,
    captureReceipt(db, id, '初查', 'doubao', !!transport),
  )
  const uncertain = !!result.error && ['broken', 'timeout', 'failed'].includes(result.error)
  db.transaction(() => {
    db.run(
      "UPDATE quick_attempts SET status=? WHERE id=? AND status='reserved'",
      uncertain ? 'uncertain' : 'returned',
      id,
    )
    if (!db.get('SELECT 1 FROM quick_tasks WHERE id=? AND claim=? AND expires>?', task.id, id, Date.now()))
      return
    const cfg = options(db)
    if (!cfg.enabled || cfg.fingerprint !== task.fingerprint) {
      markReview(db, task, '授权变化，已停止采样，本次结果未留存。')
      return
    }
    const answers = [...view(task).answers, interpret(task, result, !!transport)]
    const valid = answers.filter((a) => a.verdict !== 'UNKNOWN').length
    const stop = uncertain || result.error === 'rate' || result.error === 'restricted'
    const state =
      !stop && answers.length < 3 ? 'queued' : valid === 3 ? 'complete' : valid ? 'partial' : 'failed'
    const note = stop ? '未继续调用，请等待人工核查。' : ''
    db.run(
      'UPDATE quick_tasks SET answers=?,valid=?,state=?,note=?,claim=NULL WHERE id=? AND claim=?',
      json(answers),
      valid,
      state,
      note,
      task.id,
      id,
    )
  })
  return true
}

export function cleanQuick(db: Store, now = Date.now()) {
  if (db.realm !== 'live') return
  db.transaction(() => {
    // 进程中断后保留费用，独立核账，禁止自动重放。已删除报告的在途请求也适用。
    db.run(
      "UPDATE quick_attempts SET status='uncertain' WHERE status='reserved' AND created<?",
      now - 600_000,
    )
    for (const t of db.all<Task>(
      "SELECT * FROM quick_tasks WHERE state='running' AND started<?",
      now - 600_000,
    )) {
      markReview(db, t, '采样中断，等待人工核查。')
    }
    db.run('DELETE FROM quick_tasks WHERE expires<=?', now)
    db.run('DELETE FROM quick_visits WHERE expires<=?', now)
    db.run('DELETE FROM quick_quota WHERE expires<=?', now)
    db.run('DELETE FROM quick_salt WHERE dayStart<?', startOfDay(now))
  })
}
