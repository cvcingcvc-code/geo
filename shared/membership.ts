export type MembershipTier = 'trial' | 'standard' | 'flagship'
export type MembershipStatus = 'active' | 'expired' | 'suspended'
export type BillingMonths = 1 | 3 | 12 | 24
export type PaymentChannel = 'offline_contract' | 'wechat_pending' | 'alipay_pending'
export type OrderStatus = 'pending_payment' | 'paid' | 'cancelled' | 'refunded'

export interface MembershipPlanSpec {
  id: MembershipTier
  name: string
  tagline: string
  priceLabel: '待定' | '¥0（试用）'
  questionLimit: number
  competitorLimit: number
  brandLimit: number
  platforms: string
  frequency: string
}

export const membershipPlans: readonly MembershipPlanSpec[] = [
  {
    id: 'trial',
    name: '试用版',
    tagline: '适合首次体验防作弊问句体检与零费用人工采样模板',
    priceLabel: '¥0（试用）',
    questionLimit: 10,
    competitorLimit: 1,
    brandLimit: 1,
    platforms: '4 个主流入口（人工采样模板，零 API 费用）',
    frequency: '手动单轮体验',
  },
  {
    id: 'standard',
    name: '标准版',
    tagline: '适合单品牌启动首轮可见度基线与按月复测',
    priceLabel: '待定',
    questionLimit: 50,
    competitorLimit: 3,
    brandLimit: 1,
    platforms: '4 个主流入口（豆包/千问/元宝/DeepSeek，当前均待联调）',
    frequency: '按轮次人工采样或每月计划复测',
  },
  {
    id: 'flagship',
    name: '旗舰版',
    tagline: '适合多产线品牌持续监测、竞品追踪与知识库协同',
    priceLabel: '待定',
    questionLimit: 150,
    competitorLimit: 10,
    brandLimit: 5,
    platforms: '4 个主流入口全覆盖（后续扩展入口须单独授权）',
    frequency: '每周 / 每两周计划复测 + 完整交付包',
  },
]

export const billingMonthOptions: readonly { months: BillingMonths; label: string; note: string }[] = [
  { months: 1, label: '1 个月', note: '单月试点周期' },
  { months: 3, label: '3 个月（季度）', note: '适合完成基线 + 2 次复测闭环' },
  { months: 12, label: '1 年（12 个月）', note: '年度持续监测（商务协议价待定）' },
  { months: 24, label: '2 年（24 个月）', note: '长期战略合作（商务协议价待定）' },
]

export const paymentChannels: readonly {
  id: PaymentChannel
  label: string
  ready: boolean
  detail: string
}[] = [
  {
    id: 'offline_contract',
    label: '对公转账 / 合同核销（可用）',
    ready: true,
    detail: '创建本地订单后由运营凭合同编号或银行流水核销生效，零第三方支付网关调用。',
  },
  {
    id: 'wechat_pending',
    label: '微信支付（待接入商户号）',
    ready: false,
    detail: '需完成企业微信支付商户号资质审核与受控服务端凭据配置后启用。',
  },
  {
    id: 'alipay_pending',
    label: '支付宝（待接入商户号）',
    ready: false,
    detail: '需完成支付宝当面付/电脑网站支付签约与受控服务端密钥配置后启用。',
  },
]

export const orderStatusLabels: Record<OrderStatus, string> = {
  pending_payment: '待核销收款',
  paid: '已收款生效',
  cancelled: '已取消',
  refunded: '已退款作废',
}

export const membershipStatusLabels: Record<MembershipStatus, string> = {
  active: '生效中',
  expired: '已到期',
  suspended: '已暂停',
}

export function planByTier(tier: MembershipTier): MembershipPlanSpec {
  return membershipPlans.find((p) => p.id === tier) ?? membershipPlans[0]
}

export function formatYuanFromFen(amountFen: number): string {
  if (!amountFen) return '待商务核定（¥0 演示）'
  return `¥${(amountFen / 100).toFixed(2)}`
}

export function computeExpiry(baseMs: number, months: BillingMonths): number {
  return baseMs + months * 30 * 24 * 60 * 60 * 1000
}

export function evaluateQuotaUsage(input: {
  questionUsed: number
  questionLimit: number
  competitorUsed: number
  competitorLimit: number
  expiresAt: number | null
  now?: number
}) {
  const now = input.now ?? Date.now()
  const remainingDays =
    input.expiresAt && input.expiresAt > now
      ? Math.ceil((input.expiresAt - now) / (24 * 60 * 60 * 1000))
      : 0
  return {
    questionUsed: input.questionUsed,
    questionLimit: input.questionLimit,
    questionExceeded: input.questionUsed > input.questionLimit,
    competitorUsed: input.competitorUsed,
    competitorLimit: input.competitorLimit,
    competitorExceeded: input.competitorUsed > input.competitorLimit,
    remainingDays,
  }
}

/** 只有服务端确认后的合同版本才代表权益，界面不预填或推定付费次数。 */
export type ServiceGrant = {
  revision: number
  tier: MembershipTier
  starts: number
  ends: number
  detections: number
  generations: number
  models: import('./coverage').Platform[]
  downloads: boolean
  created: number
}
export const expiryNotice = (status: MembershipStatus, expires: number | null, now = Date.now()) => {
  if (status === 'suspended') return '服务已暂停，请核对退款和在途任务。'
  if (!expires) return '尚无已核准服务期。'
  if (expires <= now || status === 'expired') return '服务已到期，请复核续约及交付范围。'
  const remaining = Math.ceil((expires - now) / 86_400_000)
  return remaining <= 30 ? '还有 ' + remaining + ' 天到期，请核对续约意向。' : '服务周期内'
}
