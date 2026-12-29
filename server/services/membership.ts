import { z } from 'zod'
import { type Ctx, operations } from '../auth'
import { commercialMode, ensure, uid } from '../db'
import {
  computeExpiry,
  evaluateQuotaUsage,
  planByTier,
  type BillingMonths,
  type MembershipStatus,
  type MembershipTier,
  type OrderStatus,
  type ServiceGrant,
  type PaymentChannel,
} from '../../shared/membership'
import { platforms } from '../../shared/coverage'
import { list } from '../../shared/project'
import { containsSecretPattern } from '../../shared/sampling-assist'
import { project } from './enterprise'

export interface ProjectMembershipRecord {
  pid: string
  tier: MembershipTier
  status: MembershipStatus
  questionLimit: number
  competitorLimit: number
  brandLimit: number
  startedAt: number | null
  expiresAt: number | null
  updatedAt: number | null
}

export interface BillingOrderRecord {
  id: string
  tier: MembershipTier
  months: BillingMonths
  amountFen: number
  currency: string
  paymentChannel: PaymentChannel
  status: OrderStatus
  contractRef: string
  note: string
  createdAt: number
  paidAt: number | null
}

export function getMembershipState(ctx: Ctx) {
  const { db, pid } = ctx
  const now = Date.now()
  const row = db.get<{
    pid: string
    tier: MembershipTier
    status: MembershipStatus
    question_limit: number
    competitor_limit: number
    brand_limit: number
    started_at: number
    expires_at: number
    updated_at: number
  }>('SELECT * FROM project_memberships WHERE pid=?', pid)

  const trial = planByTier('trial')
  const membership: ProjectMembershipRecord = row
    ? {
        pid: row.pid,
        tier: row.tier,
        status: row.status === 'active' && row.expires_at <= now ? 'expired' : row.status,
        questionLimit: row.question_limit,
        competitorLimit: row.competitor_limit,
        brandLimit: row.brand_limit,
        startedAt: row.started_at,
        expiresAt: row.expires_at,
        updatedAt: row.updated_at,
      }
    : {
        pid,
        tier: 'trial',
        status: 'active',
        questionLimit: trial.questionLimit,
        competitorLimit: trial.competitorLimit,
        brandLimit: trial.brandLimit,
        startedAt: null,
        expiresAt: null,
        updatedAt: null,
      }

  const questionUsed = db.count(
    "SELECT count(*) n FROM questions WHERE pid=? AND retiredAt IS NULL AND status NOT IN ('retired','excluded','variant')",
    pid,
  )
  const p = project(ctx)
  const competitorUsed = list(p.competitors || '').length
  const quota = evaluateQuotaUsage({
    questionUsed,
    questionLimit: membership.questionLimit,
    competitorUsed,
    competitorLimit: membership.competitorLimit,
    expiresAt: membership.expiresAt,
    now,
  })

  const orders = db.all<BillingOrderRecord>(
    `SELECT id, tier, months, amount_fen AS amountFen, currency, payment_channel AS paymentChannel,
            status, contract_ref AS contractRef, note, created_at AS createdAt, paid_at AS paidAt
       FROM billing_orders WHERE pid=? ORDER BY created_at DESC LIMIT 50`,
    pid,
  )

  return {
    membership,
    quota,
    orders:
      ctx.role === 'reviewer'
        ? []
        : ctx.role === 'customer' || (ctx.db.realm === 'live' && !ctx.user.admin && contractRequired(ctx))
          ? orders.map((o) => ({ ...o, contractRef: '', note: '' }))
          : orders,
  }
}

export type MembershipState = ReturnType<typeof getMembershipState>

export function createBillingOrder(ctx: Ctx, body: unknown): string {
  ensure(ctx.role !== 'reviewer', '审核人员不能下单', 403)
  const parsed = z
    .object({
      tier: z.enum(['trial', 'standard', 'flagship']),
      months: z.union([z.literal(1), z.literal(3), z.literal(12), z.literal(24)]).default(1),
      amountFen: z.number().int().min(0).max(100_000_000).default(0),
      paymentChannel: z
        .enum(['offline_contract', 'wechat_pending', 'alipay_pending'])
        .default('offline_contract'),
      note: z.string().max(400).optional().default(''),
    })
    .parse(body)

  ensure(
    parsed.paymentChannel === 'offline_contract',
    '微信支付与支付宝商户号尚未接入，当前仅支持「对公转账 / 合同核销」创建本地订单',
    400,
  )

  const id = uid('ORD')
  const cleanNote = parsed.note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  ensure(!containsSecretPattern(cleanNote), '订单备注不得包含密钥、令牌或私钥等敏感凭据', 400)
  ctx.db.run(
    `INSERT INTO billing_orders(id, pid, tier, months, amount_fen, currency, payment_channel, status, contract_ref, note, created_by, created_at)
     VALUES(?,?,?,?,?,'CNY',?,'pending_payment','',?,?,?)`,
    id,
    ctx.pid,
    parsed.tier,
    parsed.months,
    parsed.amountFen,
    parsed.paymentChannel,
    cleanNote,
    ctx.user.id,
    Date.now(),
  )
  return id
}

// 核销或退款即使在同一毫秒内恢复了原始起止日，也不能让旧审批重新生效。
function changedAfterGrant(ctx: Ctx, now: number) {
  const grant = ctx.db.get<{ created: number }>(
    'SELECT created FROM service_grants WHERE pid=? ORDER BY revision DESC LIMIT 1',
    ctx.pid,
  )
  return grant ? Math.max(now, grant.created + 1) : now
}

function requireBillingAuthority(ctx: Ctx) {
  operations(ctx)
  if (ctx.db.realm !== 'live') return
  if (contractRequired(ctx) || ctx.db.get('SELECT 1 FROM service_grants WHERE pid=? LIMIT 1', ctx.pid)) {
    ensure(ctx.user.admin === 1, '仅平台管理员可核销、取消或登记退款', 403)
  }
}

export function confirmBillingOrder(ctx: Ctx, body: unknown): string {
  requireBillingAuthority(ctx)
  const parsed = z
    .object({
      id: z.string().min(1),
      contractRef: z.string().min(2, '请填写合同编号或对公转账流水号（2–80 字）').max(80),
      amountFen: z.number().int().min(0).max(100_000_000).optional(),
    })
    .parse(body)

  const order = ctx.db.get<{
    id: string
    tier: MembershipTier
    months: BillingMonths
    amount_fen: number
    status: OrderStatus
  }>(
    'SELECT id, tier, months, amount_fen, status FROM billing_orders WHERE pid=? AND id=?',
    ctx.pid,
    parsed.id,
  )
  ensure(order, '订单不存在', 404)
  ensure(order.status === 'pending_payment', '仅待核销收款的订单可以确认收款', 409)

  const cleanRef = parsed.contractRef.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  ensure(cleanRef.length >= 2, '请填写有效的合同编号或银行流水号', 400)
  ensure(!containsSecretPattern(cleanRef), '合同编号或流水号不得包含密钥、令牌或私钥等敏感凭据', 400)

  const now = Date.now()
  const finalAmount = parsed.amountFen ?? order.amount_fen
  if (ctx.db.realm === 'live') {
    ensure(order.tier === 'trial' || finalAmount > 0, '付费服务需核实实际收款金额')
    ensure(!order.amount_fen || order.amount_fen === finalAmount, '核销金额与订单不符，请核实后重新开单')
    ensure(
      !ctx.db.get(
        "SELECT 1 FROM billing_orders WHERE (pid=? OR ?=1) AND contract_ref=? COLLATE NOCASE AND status IN ('paid','refunded')",
        ctx.pid,
        Number(contractRequired(ctx)),
        cleanRef,
      ),
      '此核销凭证已使用，请提供唯一的本期流水号',
      409,
    )
  }
  ctx.db.run(
    "UPDATE billing_orders SET status='paid', contract_ref=?, amount_fen=?, paid_by=?, paid_at=? WHERE pid=? AND id=?",
    cleanRef,
    finalAmount,
    ctx.user.id,
    now,
    ctx.pid,
    order.id,
  )

  const spec = planByTier(order.tier)
  const existing = ctx.db.get<{
    tier: MembershipTier
    status: MembershipStatus
    started_at: number
    expires_at: number
  }>('SELECT tier, status, started_at, expires_at FROM project_memberships WHERE pid=?', ctx.pid)

  const extendFrom =
    existing && existing.status === 'active' && existing.tier === order.tier && existing.expires_at > now
      ? existing.expires_at
      : now
  const startedAt =
    existing && existing.status === 'active' && existing.tier === order.tier && existing.expires_at > now
      ? existing.started_at
      : now
  const expiresAt = computeExpiry(extendFrom, order.months)

  ctx.db.run(
    `INSERT INTO project_memberships(pid, tier, status, question_limit, competitor_limit, brand_limit, started_at, expires_at, updated_by, updated_at)
     VALUES(?,?,'active',?,?,?,?,?,?,?)
     ON CONFLICT(pid) DO UPDATE SET
       tier=excluded.tier,
       status='active',
       question_limit=excluded.question_limit,
       competitor_limit=excluded.competitor_limit,
       brand_limit=excluded.brand_limit,
       started_at=excluded.started_at,
       expires_at=excluded.expires_at,
       updated_by=excluded.updated_by,
       updated_at=excluded.updated_at`,
    ctx.pid,
    order.tier,
    spec.questionLimit,
    spec.competitorLimit,
    spec.brandLimit,
    startedAt,
    expiresAt,
    ctx.user.id,
    changedAfterGrant(ctx, now),
  )
  return order.id
}

export function cancelBillingOrder(ctx: Ctx, body: unknown): string {
  requireBillingAuthority(ctx)
  const parsed = z
    .object({
      id: z.string().min(1),
      reason: z.string().max(200).optional().default(''),
    })
    .parse(body)

  const order = ctx.db.get<{ id: string; status: OrderStatus; note: string }>(
    'SELECT id, status, note FROM billing_orders WHERE pid=? AND id=?',
    ctx.pid,
    parsed.id,
  )
  ensure(order, '订单不存在', 404)
  ensure(order.status === 'pending_payment' || order.status === 'paid', '该订单已终止，无法重复操作', 409)

  const nextStatus: OrderStatus = order.status === 'paid' ? 'refunded' : 'cancelled'
  const cleanReason = parsed.reason.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  ensure(!containsSecretPattern(cleanReason), '取消或退款原因不得包含密钥、令牌或私钥等敏感凭据', 400)
  const nextNote = cleanReason ? `${order.note ? `${order.note} | ` : ''}${cleanReason}` : order.note
  ctx.db.run(
    'UPDATE billing_orders SET status=?, note=? WHERE pid=? AND id=?',
    nextStatus,
    nextNote.slice(0, 400),
    ctx.pid,
    order.id,
  )

  if (nextStatus === 'refunded') {
    // 将剩余已核销订单按原始收款顺序重新计算。只剩部分订单也不能继续享有退款期。
    const rows = ctx.db.all<{ tier: MembershipTier; months: BillingMonths; paidTime: number }>(
      "SELECT tier,months,paid_at AS paidTime FROM billing_orders WHERE pid=? AND status='paid' AND paid_at IS NOT NULL ORDER BY paid_at,rowid",
      ctx.pid,
    )
    const now = Date.now()
    if (!rows.length) {
      ctx.db.run(
        "UPDATE project_memberships SET status='suspended', updated_by=?, updated_at=? WHERE pid=?",
        ctx.user.id,
        changedAfterGrant(ctx, now),
        ctx.pid,
      )
    } else {
      let started = 0
      let ends = 0
      let tier: MembershipTier | null = null
      for (const item of rows) {
        if (item.tier !== tier || item.paidTime >= ends) {
          started = item.paidTime
          ends = item.paidTime
        }
        ends = computeExpiry(ends, item.months)
        tier = item.tier
      }
      const restored = planByTier(rows[rows.length - 1].tier)
      ctx.db.run(
        `UPDATE project_memberships SET tier=?,status=?,question_limit=?,competitor_limit=?,brand_limit=?,
         started_at=?,expires_at=?,updated_by=?,updated_at=? WHERE pid=?`,
        restored.id,
        ends <= now ? 'expired' : 'active',
        restored.questionLimit,
        restored.competitorLimit,
        restored.brandLimit,
        started,
        ends,
        ctx.user.id,
        changedAfterGrant(ctx, now),
        ctx.pid,
      )
    }
  }
  return order.id
}

export function grantOf({ db, pid }: Ctx): ServiceGrant | null {
  const saved = db.get<Omit<ServiceGrant, 'models' | 'downloads'> & { models: string; downloads: number }>(
    `SELECT revision,tier,starts,ends,detections,generations,models,downloads,created
      FROM service_grants WHERE pid=? ORDER BY revision DESC LIMIT 1`,
    pid,
  )
  if (!saved) return null
  return {
    ...saved,
    models: z.array(z.enum(platforms)).parse(JSON.parse(saved.models)),
    downloads: !!saved.downloads,
  }
}

export function measuredUsage({ db, pid }: Ctx, starts: number, ends: number) {
  return db.one<{ generation: number; detection: number }>(
    `SELECT count(CASE WHEN j.kind='generation' THEN 1 END) generation,
     count(CASE WHEN j.kind='detection' THEN 1 END) detection
     FROM costs c JOIN jobs j ON j.pid=c.pid AND c.job=j.id
     WHERE c.pid=? AND c.created>=? AND c.created<?`,
    pid,
    starts,
    ends,
  )
}

// 老项目明确启用后才受限。由公开咨询转入的项目，即使对应联系方式已经过期也必须核准。
export function contractRequired(ctx: Ctx) {
  return (
    commercialMode() ||
    !!ctx.db.get('SELECT 1 FROM sales_conversions WHERE pid=? LIMIT 1', ctx.pid)
  )
}

// 在实际预占的同一写事务内检查，含扣费未知与重试，避免仅按已成功的回答计数。
export function assertEntitlement(
  ctx: Ctx,
  action: 'generation' | 'detection' | 'questions' | 'download',
  value?: string | number,
) {
  if (ctx.db.realm !== 'live') return
  const grant = grantOf(ctx)
  if (!grant) {
    ensure(!contractRequired(ctx), '项目未核准合同权益，请管理员确认', 403)
    return
  }
  const m = ctx.db.one<{
    tier: string
    status: string
    started_at: number
    expires_at: number
    updated_at: number
    question_limit: number
  }>(
    'SELECT tier,status,started_at,expires_at,updated_at,question_limit FROM project_memberships WHERE pid=?',
    ctx.pid,
  )
  const now = Date.now()
  ensure(
    m.status === 'active' && m.started_at <= now && now < m.expires_at && now < grant.ends,
    '服务已暂停或到期，请核对续费与权益',
    403,
  )
  ensure(
    grant.tier === m.tier &&
      grant.starts === m.started_at &&
      grant.ends === m.expires_at &&
      grant.created >= m.updated_at,
    '账务、套餐或服务期变化，请重新核准合同权益',
    403,
  )
  if (action === 'questions') {
    ensure(
      typeof value === 'number' && value > 0 && value <= m.question_limit,
      '本轮题数超过合同套餐限额',
      403,
    )
    return
  }
  if (action === 'download') {
    ensure(grant.downloads, '合同未授权报告下载', 403)
    return
  }
  const used = measuredUsage(ctx, grant.starts, grant.ends)
  if (action === 'generation') {
    ensure(used.generation < grant.generations, '模型生成额度已用完', 403)
    return
  }
  ensure(typeof value === 'string', '缺少检测计划格')
  const cell = ctx.db.one<{ platform: ServiceGrant['models'][number]; questions: number }>(
    `SELECT c.platform,(SELECT count(*) FROM items WHERE pid=c.pid AND bank=c.bank) questions
      FROM cells c WHERE c.pid=? AND c.id=?`,
    ctx.pid,
    value,
  )
  ensure(cell.questions <= m.question_limit, '检测轮次超出当前合同题数', 403)
  ensure(grant.models.includes(cell.platform), '合同未授权该检测平台', 403)
  ensure(used.detection < grant.detections, '检测额度已用完', 403)
}
