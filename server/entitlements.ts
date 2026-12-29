import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { platforms } from '../shared/coverage'
import { expiryNotice, planByTier } from '../shared/membership'
import { access, audit, projects, sessionUser, type Ctx, type User } from './auth'
import { ensure, json, type Store } from './db'
import { createProject } from './services/enterprise'
import {
  contractRequired,
  createBillingOrder,
  getMembershipState,
  grantOf,
  measuredUsage,
} from './services/membership'

function identify(db: Store, req: FastifyRequest) {
  const token = req.cookies.geo_session || ''
  const user = db.realm === 'live' && token.startsWith('live.') && sessionUser(db, token)
  ensure(user, '请登录正式账号', 401)
  const { pid } = z.object({ pid: z.string().max(100).default('') }).parse(req.query)
  return { user, pid }
}

function summary(ctx: Ctx) {
  const { membership, quota } = getMembershipState(ctx)
  const { startedAt, expiresAt } = membership
  const policy = grantOf(ctx)
  const current =
    !!policy &&
    policy.tier === membership.tier &&
    policy.starts === startedAt &&
    policy.ends === expiresAt &&
    membership.status === 'active' &&
    policy.created >= (membership.updatedAt ?? 0)
  const used = startedAt && expiresAt ? measuredUsage(ctx, startedAt, expiresAt) : null
  return {
    ...membership,
    used,
    quota,
    policy,
    current,
    required: !!policy || contractRequired(ctx),
    notice: expiryNotice(membership.status, expiresAt),
  }
}

function read(db: Store, req: FastifyRequest) {
  const { user, pid } = identify(db, req)
  const available = projects(db, user).map(({ id, name }) => ({ id, name }))
  const active = pid || available[0]?.id
  const selected = active ? summary(access(db, user, active)) : null
  return { admin: !!user.admin, available, selected, policy: selected?.policy ?? null }
}

const conversion = z.object({
  lead: z.string().trim().min(1).max(128),
  tier: z.enum(['trial', 'standard', 'flagship']),
  months: z.union([z.literal(1), z.literal(3), z.literal(12), z.literal(24)]),
  amountFen: z.number().int().min(0).max(100_000_000),
})
function convert(db: Store, user: User, pid: string, body: unknown) {
  const x = conversion.parse(body)
  const lead = db.one<{ company: string; order_id: string | null }>(
    'SELECT company,order_id FROM sales_leads WHERE id=? AND expires>?',
    x.lead,
    Date.now(),
  )
  const saved = db.get<{ orderId: string; pid: string }>(
    'SELECT order_id orderId,pid FROM sales_conversions WHERE lead=?',
    x.lead,
  )
  if (saved) {
    ensure(!pid || saved.pid === pid, '该线索已转入其他企业，请人工核对', 409)
    const prior = db.one<{ tier: string; months: number; amount: number; status: string }>(
      'SELECT tier,months,amount_fen amount,status FROM billing_orders WHERE id=? AND pid=?',
      saved.orderId,
      saved.pid,
    )
    ensure(
      prior.tier === x.tier &&
        prior.months === x.months &&
        prior.amount === x.amountFen &&
        ['pending_payment', 'paid'].includes(prior.status),
      '原转单已终止或订单条件不一致，请核对原订单，不能重复开单',
      409,
    )
    return { pid: saved.pid, order: saved.orderId }
  }
  ensure(!lead.order_id, '该申请已绑定订单，请勿重复开单', 409)
  if (pid) {
    const selected = db.one<{ name: string; brand: string | null }>(
      "SELECT name,json_extract(profile,'$.brand') brand FROM projects WHERE id=?",
      pid,
    )
    ensure([selected.name, selected.brand].includes(lead.company), '主体不一致，请核对企业档案', 409)
  } else {
    ensure(
      !db.get(
        "SELECT 1 FROM projects WHERE name=? OR json_extract(profile,'$.brand')=?",
        lead.company,
        lead.company,
      ),
      '存在同名企业或品牌，请核实后选择已有档案',
      409,
    )
    pid = createProject(db, user, {
      name: lead.company,
      brand: lead.company,
      target: planByTier(x.tier).questionLimit,
    })
  }
  const order = createBillingOrder(access(db, user, pid), x)
  db.run(
    'INSERT INTO sales_conversions(order_id,lead,pid,operator,created) VALUES(?,?,?,?,?)',
    order,
    x.lead,
    pid,
    user.id,
    Date.now(),
  )
  audit(db, pid, user.id, '从已核实的咨询创建待核销订单', order)
  return { pid, order }
}
const approval = z.object({
  revision: z.number().int().min(0),
  detections: z.number().int().min(0).max(1_000_000),
  generations: z.number().int().min(0).max(1_000_000),
  models: z.array(z.enum(platforms)).max(platforms.length),
  downloads: z.boolean(),
})
function grant(ctx: Ctx, body: unknown) {
  const { db, pid, user } = ctx
  const x = approval.parse(body)
  const { membership: m } = getMembershipState(ctx)
  ensure(
    m.status === 'active' && m.startedAt && m.expiresAt && m.expiresAt > Date.now(),
    '需要先核销有效的服务订单',
    409,
  )
  const old = grantOf(ctx)
  ensure((old?.revision ?? 0) === x.revision, '权益版本已变化，请刷新后再核对', 409)
  ensure(m.tier !== 'trial' || (!x.detections && !x.generations), '试用版不含付费调用权限')
  const models = [...new Set(x.models)]
  ensure(!x.detections || models.length, '请选择合同允许的检测平台')
  const revision = x.revision + 1
  db.run(
    `INSERT INTO service_grants(pid,revision,tier,starts,ends,detections,generations,models,
      downloads,approved_by,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    pid,
    revision,
    m.tier,
    m.startedAt,
    m.expiresAt,
    x.detections,
    x.generations,
    json(models),
    Number(x.downloads),
    user.id,
    Math.max(Date.now(), m.updatedAt ?? 0),
  )
  audit(db, pid, user.id, '核准合同权益版本', String(revision))
  return { pid, revision }
}

export type EntitlementView = ReturnType<typeof read>

export function registerEntitlements(app: FastifyInstance, db: Store) {
  app.get('/api/entitlements', async (req) => db.transaction(() => read(db, req), true))
  app.post('/api/entitlements', { bodyLimit: 4096 }, async (req) =>
    db.transaction(() => {
      const { user, pid } = identify(db, req)
      ensure(user.admin, '只有平台管理员可以确认合同权益或转单', 403)
      const { op } = z
        .object({ op: z.enum(['grant', 'convert']), confirmed: z.literal(true) })
        .parse(req.body)
      if (op === 'convert') return convert(db, user, pid, req.body)
      return grant(access(db, user, pid), req.body)
    }),
  )
}
