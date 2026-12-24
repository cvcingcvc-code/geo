import { z } from 'zod'
import { type Ctx, operations } from '../auth'
import { ensure, uid } from '../db'
import {
  computeExpiry,
  evaluateQuotaUsage,
  planByTier,
  type BillingMonths,
  type MembershipStatus,
  type MembershipTier,
  type OrderStatus,
  type PaymentChannel,
} from '../../shared/membership'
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
    orders,
  }
}

export type MembershipState = ReturnType<typeof getMembershipState>

export function createBillingOrder(ctx: Ctx, body: unknown): string {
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

export function confirmBillingOrder(ctx: Ctx, body: unknown): string {
  operations(ctx)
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
    now,
  )
  return order.id
}

export function cancelBillingOrder(ctx: Ctx, body: unknown): string {
  operations(ctx)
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
    const otherPaid = ctx.db.count(
      "SELECT count(*) n FROM billing_orders WHERE pid=? AND status='paid'",
      ctx.pid,
    )
    if (otherPaid === 0) {
      ctx.db.run(
        "UPDATE project_memberships SET status='suspended', updated_by=?, updated_at=? WHERE pid=?",
        ctx.user.id,
        Date.now(),
        ctx.pid,
      )
    }
  }
  return order.id
}
