import { safeModel } from '../adapters/privacy'
import { captureReceipt } from '../supplier-receipts'
import { assertEntitlement } from '../services/membership'
import { assistantSlot, checkCeiling, paidOpen } from '../spending'
import { modelInput, assistSchema, askModel } from './assist'
import { material } from '../services/research'
import { inspectWeb } from '../adapters/web'
import { safeURL, list } from '../../shared/project'
import { z } from 'zod'
import { type Ctx, type User, access, allow, audit, operations } from '../auth'
import { type Store, ensure, day, uid, json, sha, Problem } from '../db'
import { date, required } from '../../shared/project'
import { type Platform } from '../../shared/coverage'
import { byPlatform, readable } from '../../shared/monitor'
import { type Agent, type JobStatus, type JobType } from '../../shared/jobs'
import { providers, providerFingerprint, providerSettings, configured, send } from '../adapters'
import { policies } from '../services/rules'
import { capture, cellInfo } from '../services/evidence'
import { local, localParams } from './local'

export const limitSchema = z.object({
  active: z.boolean(),
  maxCalls: z.number().int().min(0).max(100000),
  maxCents: z.number().int().min(0).max(10000000),
  concurrent: z.number().int().min(1).max(8),
  perMinute: z.number().int().min(1).max(600),
  accountCalls: z.number().int().min(0).max(100000),
  accountCents: z.number().int().min(0).max(10000000),
})
export type Limits = z.infer<typeof limitSchema>
type Job = {
  id: string
  pid: string
  agent: Agent
  kind: JobType
  jobKey: string
  uid: string
  cell: string | null
  payload: string
  status: JobStatus
  due: number
  tries: number
  note: string
  started: number | null
  created: number
  updated: number
}
type Usage = { calls: number; cents: number }
type Dispatch = NonNullable<Parameters<typeof send>[3]>
const defaults: Limits = {
  active: false,
  maxCalls: 0,
  maxCents: 0,
  perMinute: 5,
  concurrent: 1,
  accountCalls: 0,
  accountCents: 0,
}
function limits({ db, pid }: Ctx) {
  const config = db.get<Omit<Limits, 'active'> & { active: number }>(
    'SELECT * FROM limits WHERE pid=?',
    pid,
  )
  return config ? { ...config, active: !!config.active } : defaults
}
export function saveLimits(ctx: Ctx, body: unknown) {
  allow(ctx, 'admin')
  ensure(ctx.db.realm === 'demo' || ctx.user.admin === 1, '仅平台管理员可管理调用预算及核账', 403)
  const c = limitSchema.parse(body)
  ensure(!c.active || ctx.db.realm === 'live', '演示环境禁止付费调用')
  ctx.db.run(
    `INSERT INTO limits VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(pid) DO UPDATE SET
 active=excluded.active,maxCalls=excluded.maxCalls,maxCents=excluded.maxCents,concurrent=excluded.concurrent,perMinute=excluded.perMinute,
 accountCalls=excluded.accountCalls,accountCents=excluded.accountCents,updated=excluded.updated`,
    ctx.pid,
    Number(c.active),
    c.maxCalls,
    c.maxCents,
    c.concurrent,
    c.perMinute,
    c.accountCalls,
    c.accountCents,
    Date.now(),
  )
  return ctx.pid
}
function midnight(at = Date.now()) {
  return Math.floor((at + 8 * 3600000) / day) * day - 8 * 3600000
}
function usage(ctx: Ctx, account = false, at = Date.now()) {
  const start = midnight(at)
  return ctx.db.one<Usage>(
    'SELECT count(*) calls,coalesce(sum(max(c.cents,coalesce(s.cents,0))),0) cents FROM costs c LEFT JOIN settlements s ON c.job=s.job WHERE ' +
      (account ? 'c.uid' : 'c.pid') +
      '=? AND c.created>=? AND c.created<?',
    account ? ctx.user.id : ctx.pid,
    start,
    start + day,
  )
}
function billing(ctx: Ctx) {
  return ctx.db.one<{ actual: number; unchecked: number }>(
    'SELECT coalesce(sum(s.cents),0) actual,count(c.id)-count(s.job) unchecked FROM costs c LEFT JOIN settlements s ON c.job=s.job WHERE c.pid=? AND c.created>=?',
    ctx.pid,
    midnight(),
  )
}
export function settle(ctx: Ctx, body: unknown) {
  allow(ctx, 'admin')
  ensure(ctx.db.realm === 'demo' || ctx.user.admin === 1, '仅平台管理员可管理调用预算及核账', 403)
  const { db, pid, user } = ctx
  const input = z
    .object({
      id: required(),
      cents: z.number().int().min(0).max(100000000),
      reference: required(160).min(4, '请填写脱敏账单行号或核对依据'),
    })
    .parse(body)
  ensure(
    !/(?:Bearer\s|api[_-]?key|access_token|sessionid|https?:\/\/)/i.test(input.reference),
    '请勿提交访问凭据、链接或账单原文',
  )
  const row = db.one<{ status: JobStatus; cents: number }>(
    `SELECT j.status,c.cents FROM costs c JOIN jobs j ON c.pid=j.pid AND c.job=j.id
 WHERE c.job=? AND c.pid=? AND NOT EXISTS(SELECT 1 FROM settlements s WHERE s.job=c.job)`,
    input.id,
    pid,
  )
  ensure(['done', 'failed', 'uncertain'].includes(row.status), '任务尚未结束，暂不可核账')
  const now = Date.now()
  db.run(
    'INSERT INTO settlements VALUES(?,?,?,?,?,?)',
    input.id,
    pid,
    input.cents,
    input.reference,
    user.id,
    now,
  )
  db.run("UPDATE costs SET status='settled' WHERE job=? AND pid=?", input.id, pid)
  if (row.status === 'uncertain')
    db.run(
      "UPDATE jobs SET status='reconciled',note='本任务已核账，响应未确认，未重放且不补造证据',updated=? WHERE id=? AND pid=?",
      now,
      input.id,
      pid,
    )
  audit(db, pid, user.id, '核对企业模型账单', input.id)
  if (input.cents > row.cents) {
    db.run('UPDATE limits SET active=0,updated=? WHERE pid=?', now, pid)
    audit(db, pid, user.id, '实付超过预占，自动停用预算', input.id)
  }
  return input.id
}
export function queueState(ctx: Ctx) {
  const { db, pid } = ctx
  const staff = ['admin', 'operator'].includes(ctx.role)
  const jobs = staff
    ? db.all<
        Omit<Job, 'payload' | 'jobKey'> & {
          qid: string | null
          platform: Platform | null
          rid: string | null
          reserved: number | null
          billed: number | null
        }
      >(
        `SELECT j.id,j.pid,j.uid,j.agent,j.kind,j.cell,j.status,j.due,j.tries,j.note,j.started,j.created,j.updated,c.qid,c.platform,c.rid,k.cents reserved,s.cents billed FROM jobs j LEFT JOIN cells c ON c.id=j.cell AND c.pid=j.pid LEFT JOIN costs k ON k.job=j.id AND k.pid=j.pid LEFT JOIN settlements s ON s.job=k.job AND s.pid=j.pid WHERE j.pid=? ORDER BY j.created DESC,j.rowid DESC LIMIT 500`,
        pid,
      )
    : []
  const counts = staff
    ? db.one<{ total: number; active: number }>(
        "SELECT count(*) total,coalesce(sum(status IN ('waiting','running')),0) active FROM jobs WHERE pid=?",
        pid,
      )
    : { total: 0, active: 0 }
  const roundJobs = staff
    ? db.all<{ rid: string; paused: number; waiting: number }>(
        `SELECT c.rid,sum(j.status='paused') paused,sum(j.status='waiting') waiting FROM jobs j JOIN cells c ON c.id=j.cell AND c.pid=j.pid
 WHERE j.pid=? AND j.status IN ('waiting','paused') AND (?='admin' OR j.uid=?) GROUP BY c.rid`,
        pid,
        ctx.role,
        ctx.user.id,
      )
    : []
  const pendingBills =
    ctx.role === 'admin'
      ? db.all<{
          id: string
          kind: JobType
          created: number
          reserved: number
          platform: Platform | null
          status: JobStatus
        }>(
          `SELECT j.id,j.kind,j.created,k.cents reserved,c.platform,j.status FROM jobs j JOIN costs k ON k.job=j.id AND k.pid=j.pid
 LEFT JOIN cells c ON c.id=j.cell AND c.pid=j.pid LEFT JOIN settlements s ON s.job=k.job
 WHERE j.pid=? AND s.job IS NULL AND j.status IN ('done','failed','uncertain') ORDER BY j.status='uncertain' DESC,j.created LIMIT 200`,
          pid,
        )
      : []
  const current = staff && db.realm === 'live' ? policies(ctx, 'api') : null
  const connections = byPlatform((p) => {
    const bound = staff && db.realm === 'live' && configured(p)
    const verified =
      bound &&
      current &&
      readable(current[p]) &&
      db.get(
        `SELECT a.id FROM attempts a JOIN cells c ON a.cell=c.id JOIN rounds r ON r.id=c.rid
   WHERE a.pid=? AND c.platform=? AND a.channel='官方直连' AND c.selected=a.id AND c.verdict IN ('HIT','MISS') AND a.expires>? AND proof_ok(a.proof,a.digest) AND json_extract(r.config,?)=? LIMIT 1`,
        pid,
        p,
        Date.now(),
        '$.provider.' + p,
        providerFingerprint(p),
      )
    const latest = bound
      ? db.get<{ status: JobStatus; updated: number }>(
          `SELECT j.status,j.updated FROM jobs j JOIN cells c ON c.id=j.cell AND c.pid=j.pid
           JOIN rounds r ON r.id=c.rid AND r.pid=j.pid
           WHERE j.pid=? AND c.platform=? AND j.kind='detection'
           AND j.status IN ('done','failed','uncertain','reconciled') AND json_extract(r.config,?)=?
           ORDER BY j.updated DESC,j.rowid DESC LIMIT 1`,
          pid,
          p,
          '$.provider.' + p,
          providerFingerprint(p),
        )
      : undefined
    const failed = latest && latest.status !== 'done'
    return {
      bound: staff && bound,
      lastChecked: staff && latest ? latest.updated : null,
      lastOutcome: staff && latest ? latest.status : null,
      status: !bound ? '未配置' : failed ? '受限或失败' : verified ? '真实单题联调已通过' : '已有解析测试',
      enabled:
        staff && bound && paidOpen(db) && approvedProvider(p) && process.env.ALLOW_DETECTION === 'true',
    }
  })
  const generation = staff && db.realm === 'live' && paidOpen(db) && generationOn()
  const web =
    staff && db.realm === 'live' && process.env.ALLOW_RESEARCH === 'true' && !!process.env.RESEARCH_HOSTS
  const suggestions = staff
    ? db
        .all<{
          id: string
          agent: Agent
          ref: string
          created: number
          output: string
          applied: string | null
        }>('SELECT * FROM suggestions WHERE pid=? ORDER BY created DESC LIMIT 100', pid)
        .map((s) => ({ ...s, output: JSON.parse(s.output) as Record<string, string> }))
    : []
  return {
    jobs,
    counts,
    roundJobs,
    connections,
    suggestions,
    pendingBills,
    bill: staff ? billing(ctx) : { actual: 0, unchecked: 0 },
    generation,
    generationProvider: generation ? (process.env.GENERATION_PROVIDER === 'ark' ? '火山方舟' : '百炼') : '',
    web,
    model: generation ? safeModel(process.env.GENERATION_MODEL) : '',
    price: generation ? Number(process.env.GENERATION_MAX_CENTS) : null,
    limits: staff ? limits(ctx) : defaults,
    spent: staff ? usage(ctx) : { calls: 0, cents: 0 },
    accountSpent: staff ? usage(ctx, true) : { calls: 0, cents: 0 },
  }
}
function budget(ctx: Ctx, calls: number, cents: number, at = Date.now()) {
  const cfg = limits(ctx),
    p = usage(ctx, false, at),
    u = usage(ctx, true, at)
  ensure(cfg.active, '该项目尚未启用调用预算')
  ensure(p.calls + calls <= cfg.maxCalls && p.cents + cents <= cfg.maxCents, '企业当日次数或费用上限不足')
  ensure(
    u.calls + calls <= cfg.accountCalls && u.cents + cents <= cfg.accountCents,
    '账号当日次数或费用上限不足',
  )
}
function reserve(ctx: Ctx, job: Job, cents: number) {
  assertEntitlement(ctx, job.kind === 'generation' ? 'generation' : 'detection', job.cell || undefined)
  const at = Date.now()
  budget(ctx, 1, cents, at)
  checkCeiling(ctx.db, job.kind === 'generation' ? 'generation' : 'detection', cents, at)
  ctx.db.run(
    "INSERT INTO costs VALUES(?,?,?,?,?,?,'reserved')",
    uid('cost'),
    ctx.pid,
    ctx.user.id,
    job.id,
    cents,
    at,
  )
}
type ExistingJob = Pick<Job, 'id' | 'status' | 'uid' | 'payload' | 'due'> & { spent: number }
function existingJob({ db, pid }: Ctx, key: string) {
  return (
    db.get<ExistingJob>(
      `SELECT j.id,j.status,j.uid,j.payload,j.due,EXISTS(SELECT 1 FROM costs c WHERE c.job=j.id) spent
    FROM jobs j WHERE j.pid=? AND j.jobKey=?`,
      pid,
      key,
    ) ?? null
  )
}
function queue(
  ctx: Ctx,
  agent: Agent,
  kind: JobType,
  key: string,
  due: number,
  data: unknown,
  cell: string | null = null,
  saved: ExistingJob | null = existingJob(ctx, key),
) {
  const { db, pid, user } = ctx,
    id = uid('job'),
    now = Date.now()
  if (saved) {
    if (
      (saved.status === 'cancelled' || (kind === 'detection' && saved.status === 'failed')) &&
      !saved.spent
    )
      db.run(
        "UPDATE jobs SET status='waiting',due=?,uid=?,updated=?,payload=?,started=NULL,note='' WHERE id=?",
        due,
        user.id,
        now,
        json(data),
        saved.id,
      )
    return saved.id
  }
  db.run(
    "INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,'waiting',?,0,'',NULL,?,?)",
    id,
    pid,
    agent,
    kind,
    key,
    user.id,
    cell,
    json(data),
    due,
    now,
    now,
  )
  return id
}
export function localJob(ctx: Ctx, body: unknown) {
  operations(ctx)
  const data = localParams.parse(body)
  const { due = Date.now() } = z.object({ due: date.optional() }).parse(body)
  const key = 'local:' + sha(json([data, Math.floor(due / 60000), ctx.user.id]))
  return queue(ctx, data.agent, 'local', key, due, data)
}
function approvedProvider(p: Platform) {
  if (p === 'doubao') return process.env.DOUBAO_TERMS_CONFIRMED === 'true'
  if (p === 'yuanbao') return process.env.ALLOW_YUANBAO_RETENTION === 'true'
  return true
}

function generationOn() {
  const val = process.env.GENERATION_MAX_CENTS
  return (
    process.env.ALLOW_GENERATION === 'true' &&
    ['ark', 'bailian'].includes(process.env.GENERATION_PROVIDER || 'bailian') &&
    !!process.env.GENERATION_API_KEY?.trim() &&
    !!safeModel(process.env.GENERATION_MODEL) &&
    !!val &&
    Number.isSafeInteger(Number(val)) &&
    process.env.GENERATION_MODEL?.trim() !== process.env.GENERATION_API_KEY?.trim() &&
    Number(val) > 0 &&
    Number(val) <= 1000000
  )
}
export function modelJob(ctx: Ctx, body: unknown) {
  operations(ctx)
  assertEntitlement(ctx, 'generation')
  ensure(ctx.db.realm === 'live' && generationOn(), '服务端尚未核准模型与费用')
  const data = assistSchema.extend({ approved: z.literal(true) }).parse(body)
  const input = modelInput(ctx, data)
  const cents = Number(process.env.GENERATION_MAX_CENTS)
  budget(ctx, 1, cents)
  checkCeiling(ctx.db, 'generation', cents)
  const model = process.env.GENERATION_MODEL
  const digest = sha(json([input, model, process.env.GENERATION_PROVIDER || 'bailian']))
  return queue(ctx, data.agent, 'generation', digest, Date.now(), { ...data, cents, digest })
}
export function researchJob(ctx: Ctx, body: unknown) {
  operations(ctx)
  ensure(ctx.db.realm === 'live' && process.env.ALLOW_RESEARCH === 'true', '网页读取尚未启用')
  const data = z
    .object({
      url: safeURL,
      approved: z.literal(true),
      permission: required(500),
      category: z.enum(['行业资料', '同行页面', '企业官网', '产品页', '报价页']),
    })
    .parse(body)
  const url = new URL(data.url)
  ensure(
    !url.search &&
      !url.hash &&
      !url.port &&
      url.protocol === 'https:' &&
      list(process.env.RESEARCH_HOSTS || '').includes(url.hostname),
    '仅能读取已配置的公开 HTTPS 网页，不含参数或片段',
  )
  return queue(ctx, 'B', 'research', sha(json([data, Math.floor(Date.now() / 60000)])), Date.now(), data)
}
function detection(ctx: Ctx, id: string) {
  const { cell, r, rule } = cellInfo(ctx, id),
    p = cell.platform
  ensure(
    ctx.db.realm === 'live' && r.entry === 'api' && !r.sealed && !cell.locked,
    '非开放的官方 API 计划格',
  )
  ensure(process.env.ALLOW_DETECTION === 'true' && configured(p), '服务端尚未启用此平台')
  ensure(rule.paid && readable(rule) && rule.unitCents !== null, '缺少调用授权、证据权限或费用上界')
  ensure(r.config.provider?.[p] === providerFingerprint(p), '平台配置已变化，请新建轮次')
  ensure(Date.now() < r.ends, '采样窗口已经结束')
  ensure(
    !ctx.db.get(
      `SELECT 1 FROM jobs j LEFT JOIN supplier_receipts r ON r.call=j.id
       LEFT JOIN settlements s ON s.job=j.id AND s.pid=j.pid
       WHERE j.pid=? AND j.cell=? AND
         (j.status='uncertain' OR (j.status='failed' AND r.http>=500 AND s.job IS NULL))`,
      ctx.pid,
      id,
    ),
    '上一笔调用待核账，禁止重发',
  )
  const seq = ctx.db.count('SELECT count(*) n FROM attempts WHERE cell=?', id) + 1
  ensure(seq <= r.config.retries + 1, '尝试次数已达上限')
  assertEntitlement(ctx, 'detection', id)
  if (ctx.db.path !== ':memory:') {
    ensure(approvedProvider(p), '请核实平台商业与数据使用授权')
    if (p === 'doubao') ensure(r.config.strategy === '强制搜索', '豆包助手搜索需单独选择强制搜索')
    if (p === 'deepseek') ensure(r.config.strategy === '自然触发', 'DeepSeek 仅支持自然触发')
  }
  const req = providers[p].request(cell.text, r.config.strategy, process.env)
  return { p, r, cents: rule.unitCents, req, seq }
}
export function enqueue(ctx: Ctx, body: unknown) {
  operations(ctx)
  const {
    rid,
    cells,
    approved,
    autoRetry,
    due = Date.now(),
  } = z
    .object({
      rid: required(),
      cells: z.array(required()).min(1).max(8000),
      approved: z.literal(true),
      autoRetry: z.boolean().default(false),
      due: date.optional(),
    })
    .parse(body)
  ensure(approved && ctx.db.realm === 'live', '演示空间不允许外部调用')
  const prepared = [...new Set(cells)].map((id) => {
    const d = detection(ctx, id)
    ensure(d.r.id === rid && due < d.r.ends, '计划格不属于本轮或时间超出窗口')
    const saved = existingJob(ctx, id + ':' + d.seq)
    const scheduled = Math.max(due, d.r.starts)
    let tries = autoRetry ? d.r.config.retries + 2 - d.seq : 1
    if (saved) {
      ensure(saved.status !== 'uncertain', '该计划格的调用状态待核账，不能重复提交')
      ensure(saved.status !== 'paused', '该计划格已暂停，请在任务调度中恢复')
      if (saved.status === 'waiting' || saved.status === 'running') {
        const prior = JSON.parse(saved.payload)
        ensure(!['paused', 'cancelled'].includes(prior.retryControl), '本轮已暂停或取消后续重试')
        ensure(prior.autoRetry === autoRetry, '已在队列中，不能重复提交不同的重试设置')
        ensure(
          saved.due === scheduled || Math.max(saved.due, scheduled) <= Date.now(),
          '已在队列中，请先取消原预约再变更时间',
        )
        tries = 0
      } else {
        ensure(
          !saved.spent && (saved.status === 'cancelled' || saved.status === 'failed'),
          '已有外发或核账记录，禁止重放，请另建补测',
        )
        ensure(saved.uid === ctx.user.id || ctx.role === 'admin', '仅创建人或管理员可以重新提交此任务')
      }
    }
    return { id, ...d, tries, saved, scheduled }
  })
  // 幂等命中不重复计价。按实际预约日做预检，外发前仍在事务内按执行日逐次预占。
  const attempts = prepared.reduce((sum, j) => sum + j.tries, 0)
  if (attempts) {
    checkCeiling(
      ctx.db,
      'detection',
      prepared.reduce((sum, j) => sum + j.cents * j.tries, 0),
      Math.max(Date.now(), prepared[0].scheduled),
    )
    budget(
      ctx,
      attempts,
      prepared.reduce((sum, j) => sum + j.cents * j.tries, 0),
      Math.max(Date.now(), prepared[0].scheduled),
    )
  }
  let first = ''
  for (const j of prepared) {
    const id = queue(
      ctx,
      'D',
      'detection',
      j.id + ':' + j.seq,
      j.scheduled,
      { autoRetry, seq: j.seq, cents: j.cents },
      j.id,
      j.saved,
    )
    if (!first) first = id
  }
  return first
}
export function control(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { id, action } = z
    .object({ id: required(), action: z.enum(['pause', 'resume', 'cancel', 'retry']) })
    .parse(body)
  const { db, pid } = ctx
  const j = db.one<Job>('SELECT * FROM jobs WHERE pid=? AND id=?', pid, id)
  ensure(j.uid === ctx.user.id || ctx.role === 'admin', '仅创建人或管理员可以更改此任务')
  const changes = {
    pause: ['waiting', 'paused'],
    resume: ['paused', 'waiting'],
    cancel: ['waiting|paused', 'cancelled'],
    retry: ['failed', 'waiting'],
  }
  const [from, to] = changes[action]
  ensure(from.split('|').includes(j.status), '当前任务状态不支持此操作')
  if (action === 'retry')
    ensure(!db.get('SELECT 1 FROM costs WHERE job=?', id), '已外发的任务不能重放，请按计划另建补测')
  db.run("UPDATE jobs SET status=?,updated=?,note='' WHERE id=? AND pid=?", to, Date.now(), id, pid)
  return id
}
export function controlRound(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { rid, action } = z
    .object({ rid: required(), action: z.enum(['pause', 'resume', 'cancel']) })
    .parse(body)
  const { db, pid, user } = ctx
  const statuses = { pause: 'waiting', resume: 'paused', cancel: 'waiting|paused' }[action].split('|')
  const next = { pause: 'paused', resume: 'waiting', cancel: 'cancelled' }[action]
  const rows = db.run(
    `UPDATE jobs SET status=?,updated=?,note='' WHERE pid=? AND kind='detection'
 AND cell IN (SELECT id FROM cells WHERE pid=? AND rid=?) AND status IN (?,?) AND (?='admin' OR uid=?)`,
    next,
    Date.now(),
    pid,
    pid,
    rid,
    statuses[0],
    statuses[1] ?? statuses[0],
    ctx.role,
    user.id,
  )
  // 在途请求不能撤销，但后续限流重试还没有外发。把整轮控制指令保存在对应在途任务中。
  const pending = db.run(
    `UPDATE jobs SET payload=json_set(payload,'$.retryControl',?),updated=?
    WHERE pid=? AND kind='detection' AND status='running' AND json_extract(payload,'$.autoRetry')=1
      AND cell IN (SELECT id FROM cells WHERE pid=? AND rid=?) AND (?='admin' OR uid=?)
      AND coalesce(json_extract(payload,'$.retryControl'),'waiting') IN (?,?)`,
    next,
    Date.now(),
    pid,
    pid,
    rid,
    ctx.role,
    user.id,
    statuses[0],
    statuses[1] ?? statuses[0],
  )
  ensure(rows.changes || pending.changes, '没有可操作的排队任务')
  audit(
    db,
    pid,
    user.id,
    { pause: '按轮暂停', resume: '按轮恢复', cancel: '按轮取消' }[action] +
      ' ' +
      rows.changes +
      ' 次' +
      (pending.changes ? '，同步控制 ' + pending.changes + ' 个在途任务的后续重试' : ''),
    rid,
  )
  return rid
}
function executor(db: Store, j: Job) {
  const user = db.one<User>(
    'SELECT id,username,displayName,admin FROM users WHERE id=? AND active=1',
    j.uid,
  )
  const ctx = access(db, user, j.pid)
  operations(ctx)
  return ctx
}
function finish(db: Store, j: Job, status: JobStatus, note: string) {
  db.run(
    'UPDATE jobs SET status=?,note=?,updated=? WHERE id=? AND pid=?',
    status,
    note.slice(0, 300),
    Date.now(),
    j.id,
    j.pid,
  )
  audit(db, j.pid, j.uid, '任务 ' + j.agent + ' · ' + status, j.id)
}
function claim(db: Store) {
  if (!db.get("SELECT 1 FROM jobs WHERE status='waiting' AND due<=? LIMIT 1", Date.now())) return
  return db.transaction(() => {
    const now = Date.now()
    const jobs = db.all<Job>(
      `SELECT j.* FROM jobs j LEFT JOIN limits l ON j.pid=l.pid WHERE j.status='waiting' AND j.due<=?
   AND (SELECT count(*) FROM jobs z WHERE z.pid=j.pid AND z.status='running')<coalesce(l.concurrent,1)
   AND (j.kind='local' OR (SELECT count(*) FROM jobs z WHERE z.pid=j.pid AND z.started>? AND z.kind<>'local')<coalesce(l.perMinute,5))
   AND (j.kind NOT IN ('generation','detection') OR ?=1)
   AND (j.kind<>'generation' OR (SELECT count(*) FROM jobs z WHERE z.status='running' AND z.kind='generation')<?)
   AND (j.kind<>'detection' OR EXISTS (
     SELECT 1 FROM cells c WHERE c.id=j.cell AND c.pid=j.pid AND (c.platform<>'doubao' OR ?=1) AND
      (SELECT count(*) FROM jobs z JOIN cells other ON other.id=z.cell AND other.pid=z.pid
       WHERE z.status='running' AND other.platform=c.platform)
      + CASE WHEN c.platform='doubao' THEN (SELECT count(*) FROM quick_tasks WHERE state='running') ELSE 0 END
      < CASE c.platform WHEN 'doubao' THEN ? WHEN 'qwen' THEN ? WHEN 'yuanbao' THEN ? ELSE ? END))
   ORDER BY j.due,j.created LIMIT 1`,
      now,
      now - 60000,
      Number(paidOpen(db)),
      Math.min(8, Math.max(1, Number(process.env.GENERATION_CONCURRENCY) || 1)),
      Number(db.path === ':memory:' || assistantSlot(db, now)),
      providerSettings('doubao').concurrency,
      providerSettings('qwen').concurrency,
      providerSettings('yuanbao').concurrency,
      providerSettings('deepseek').concurrency,
    )
    const j = jobs[0]
    if (j)
      db.run(
        "UPDATE jobs SET status='running',tries=tries+1,started=?,updated=? WHERE id=?",
        now,
        now,
        j.id,
      )
    return j
  })
}
// claim 返回认领前的记录；迟到响应不能覆盖已核账、已恢复或已经重新认领的任务。
function currentClaim(db: Store, j: Job) {
  return db.get<{ retryControl: string | null }>(
    "SELECT json_extract(payload,'$.retryControl') retryControl FROM jobs WHERE id=? AND pid=? AND status='running' AND tries=?",
    j.id,
    j.pid,
    j.tries + 1,
  )
}
export function recover(db: Store) {
  const now = Date.now()
  db.transaction(() => {
    db.run(
      `UPDATE jobs SET status=CASE WHEN EXISTS(SELECT 1 FROM costs WHERE job=jobs.id) THEN 'uncertain'
    WHEN kind='detection' AND json_extract(payload,'$.retryControl') IN ('paused','cancelled') THEN json_extract(payload,'$.retryControl')
    ELSE 'waiting' END,
  payload=CASE WHEN kind='detection' THEN json_remove(payload,'$.retryControl') ELSE payload END,
  note='执行进程中断，已预占的任务须核账，不会自动重复调用',updated=? WHERE status='running' AND started<?`,
      now,
      now - 120000,
    )
  })
}
export async function runNext(db: Store, transport?: Dispatch) {
  ensure(!transport || db.path === ':memory:', '固定响应只能用于隔离的内存测试库')
  const j = claim(db)
  if (!j) return false
  try {
    if (db.path === ':memory:' && (j.kind === 'generation' || j.kind === 'detection'))
      ensure(transport && transport !== fetch, '内存测试库只允许注入隔离传输，禁止外发', 403)
    const ctx = executor(db, j),
      data = JSON.parse(j.payload)
    if (j.kind === 'local') {
      db.transaction(() => finish(db, j, 'done', local(ctx, data)))
    } else if (j.kind === 'research') {
      ensure(ctx.db.realm === 'live', '演示空间不允许外发')
      const page = await inspectWeb(data.url)
      db.transaction(() => {
        if (!currentClaim(db, j)) return
        const active = executor(db, j)
        const id = material(active, {
          kind: 'supply',
          category: data.category,
          locator: page.url,
          occurred: Date.now(),
          content: page.content,
          unit: '授权公开网页',
          dedup: '按正文归并',
          permission: data.permission,
        })
        db.run(
          'INSERT INTO web_checks VALUES(?,?,?,?,?,?,?)',
          uid('web'),
          j.pid,
          page.url,
          '已提取公开文本',
          page.digest,
          Date.now(),
          j.uid,
        )
        finish(db, j, 'done', '已导入供给资料 ' + id + '，仍需人工核查')
      })
    } else if (j.kind === 'generation') {
      ensure(ctx.db.realm === 'live' && generationOn(), '已关闭在线生成')
      const model = process.env.GENERATION_MODEL!
      const input = modelInput(ctx, data)
      ensure(
        sha(json([input, model, process.env.GENERATION_PROVIDER || 'bailian'])) === data.digest &&
          data.cents === Number(process.env.GENERATION_MAX_CENTS),
        '模型、资料或费用变化，请重新授权',
      )
      db.transaction(() => reserve(ctx, j, data.cents))
      const provider = process.env.GENERATION_PROVIDER || 'bailian'
      const output = await askModel(
        input,
        model,
        process.env.GENERATION_API_KEY!,
        transport,
        provider,
        captureReceipt(db, j.id, '生成', provider, !!transport),
      )
      db.transaction(() => {
        if (!currentClaim(db, j)) return
        const active = executor(db, j)
        ensure(
          sha(json([modelInput(active, data), model, process.env.GENERATION_PROVIDER || 'bailian'])) ===
            data.digest,
          '授权内容改变',
        )
        db.run(
          'INSERT INTO suggestions VALUES(?,?,?,?,?,?,?,?,NULL)',
          uid('ai'),
          j.pid,
          j.id,
          j.agent,
          input.ref,
          json(output),
          j.uid,
          Date.now(),
        )
        db.run("UPDATE costs SET status='attempted' WHERE job=?", j.id)
        finish(db, j, 'done', '已生成待人工核查建议')
      })
    } else if (j.kind === 'detection') {
      const d = db.transaction(() => {
        const d = detection(ctx, j.cell!)
        ensure(
          d.seq === data.seq && d.cents === data.cents && d.r.starts <= Date.now(),
          '任务配置与当前计划不一致',
        )
        reserve(ctx, j, d.cents)
        return d
      })
      const response = await send(
        d.p,
        d.req,
        process.env[providers[d.p].key]!,
        transport,
        captureReceipt(db, j.id, '检测', d.p, !!transport),
      )
      db.transaction(() => {
        const current = currentClaim(db, j)
        if (!current) return
        const live = executor(db, j)
        const id = capture(live, { ...response, cell: j.cell }, true, !!transport)
        const a = db.one<{ verdict: string; reason: string }>(
          'SELECT verdict,reason FROM attempts WHERE id=?',
          id,
        )
        db.run("UPDATE costs SET status='attempted' WHERE job=?", j.id)
        const unsure = response.error === 'timeout' || response.error === 'broken'
        finish(
          db,
          j,
          unsure ? 'uncertain' : a.verdict === 'UNKNOWN' ? 'failed' : 'done',
          unsure ? '响应状态不明，核账前不得重发 · ' + id : a.reason + ' · ' + id,
        )
        if (
          data.autoRetry &&
          current.retryControl !== 'cancelled' &&
          response.error === 'rate' &&
          data.seq <= d.r.config.retries
        ) {
          const due = Date.now() + 30000 * 2 ** (data.seq - 1)
          if (due < d.r.ends) {
            const retry = queue(
              live,
              'D',
              'detection',
              j.cell + ':' + (data.seq + 1),
              due,
              { autoRetry: true, cents: data.cents, seq: data.seq + 1 },
              j.cell,
            )
            if (current.retryControl === 'paused')
              db.run(
                "UPDATE jobs SET status='paused' WHERE id=? AND pid=? AND status='waiting'",
                retry,
                j.pid,
              )
          }
        }
      })
    } else throw new Problem('任务类型未启用')
  } catch (e) {
    db.transaction(() => {
      if (!currentClaim(db, j)) return
      const spent = db.get('SELECT 1 FROM costs WHERE job=?', j.id)
      finish(
        db,
        j,
        spent ? 'uncertain' : 'failed',
        spent
          ? '外部调用状态待核对，禁止自动重放'
          : e instanceof Problem
            ? e.message
            : '任务未完成，请核对输入与授权',
      )
    })
  }
  return true
}
