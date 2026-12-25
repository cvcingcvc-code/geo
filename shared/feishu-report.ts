import { entries } from './coverage'
import { beijingTime } from './expenses'
import { flags, labels } from './portfolio'
import type { PortfolioData } from '../server/services/portfolio'

const ALLOWED_FEISHU_HOSTS = new Set(['open.feishu.cn', 'open.larksuite.com'])
const HOOK_PATH_RE = /^\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]{8,128}$/

export interface FeishuWebhookValidation {
  ok: boolean
  host: string | null
  reason?: string
}

export function validateFeishuWebhookUrl(raw: string): FeishuWebhookValidation {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, host: null, reason: '未配置 FEISHU_WEBHOOK_URL' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, host: null, reason: 'FEISHU_WEBHOOK_URL 格式无效' }
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, host: null, reason: '飞书 Webhook 必须使用 HTTPS 协议' }
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { ok: false, host: null, reason: '飞书 Webhook 地址不得包含鉴权参数、查询串或锚点' }
  }
  const host = parsed.hostname.toLowerCase()
  if (!ALLOWED_FEISHU_HOSTS.has(host)) {
    return {
      ok: false,
      host: null,
      reason: '仅允许飞书/Lark 官方域名（open.feishu.cn / open.larksuite.com）',
    }
  }
  if (!HOOK_PATH_RE.test(parsed.pathname)) {
    return {
      ok: false,
      host: null,
      reason: '路径必须为 /open-apis/bot/v2/hook/<token> 格式',
    }
  }
  return { ok: true, host }
}

export interface FeishuSummaryStats {
  totalCompanies: number
  riskCompanies: number
  deliveryAlerts: number
  lossCompanies: number
  retestDue: number
  uncheckedBilling: number
  totalFound: number
  totalQuestions: number
  comparableNet: number
}

export interface FeishuInteractiveCardPayload {
  msg_type: 'interactive'
  card: {
    config: { wide_screen_mode: boolean; enable_forward: boolean }
    header: {
      title: { tag: 'plain_text'; content: string }
      template: 'blue' | 'orange' | 'red' | 'green'
    }
    elements: Array<
      | { tag: 'div'; text: { tag: 'lark_md'; content: string } }
      | { tag: 'hr' }
      | { tag: 'note'; elements: Array<{ tag: 'plain_text'; content: string }> }
      | {
          tag: 'action'
          actions: Array<{
            tag: 'button'
            text: { tag: 'plain_text'; content: string }
            type: 'primary' | 'default'
            url: string
          }>
        }
    >
  }
}

export interface FeishuPortfolioReport {
  generatedAt: number
  beijingTime: string
  entry: PortfolioData['entry']
  realm: 'demo' | 'live'
  stats: FeishuSummaryStats
  markdownPreview: string
  payload: FeishuInteractiveCardPayload
}

function signed(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return n > 0 ? `+${n}` : String(n)
}

function safePortalUrl(raw?: string): string | null {
  if (!raw?.trim()) return null
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.origin
  } catch {
    return null
  }
}

/**
 * 基于已授权的多客户运营总览数据构造飞书交互卡片与可读 Markdown 汇总。
 * 严格脱敏：仅包含聚合覆盖率、净变化、交付/复测状态等运营统计，不含原始回答、手机号或任何密钥。
 */
export function buildFeishuPortfolioReport(
  data: PortfolioData,
  options?: {
    title?: string
    portalUrl?: string
    realm?: 'demo' | 'live'
  },
): FeishuPortfolioReport {
  const realm = options?.realm ?? 'live'
  const stamp = beijingTime(data.at)
  const entryLabel = entries[data.entry]

  let riskCompanies = 0
  let deliveryAlerts = 0
  let lossCompanies = 0
  let retestDue = 0
  let uncheckedBilling = 0
  let totalFound = 0
  let totalQuestions = 0
  let comparableNet = 0

  const rows = data.items.map((item) => {
    const itemRisks = flags(item).filter((f) => f !== 'quiet')
    if (itemRisks.length > 0) riskCompanies++
    if (itemRisks.includes('delivery')) deliveryAlerts++
    if (itemRisks.includes('loss')) lossCompanies++
    retestDue += item.retests.due
    uncheckedBilling += item.cost.unchecked
    if (item.coverage) {
      totalFound += item.coverage.FOUND
      totalQuestions += item.coverage.total
      if (item.coverage.net !== null) comparableNet += item.coverage.net
    }
    return { item, itemRisks }
  })

  // 高优先级企业靠前：先排交付异常，再排覆盖流失，最后按风险数排序
  rows.sort((a, b) => {
    const score = (r: string[]) =>
      (r.includes('delivery') ? 100 : 0) + (r.includes('loss') ? 50 : 0) + r.length * 5
    return score(b.itemRisks) - score(a.itemRisks)
  })

  const stats: FeishuSummaryStats = {
    totalCompanies: data.items.length,
    riskCompanies,
    deliveryAlerts,
    lossCompanies,
    retestDue,
    uncheckedBilling,
    totalFound,
    totalQuestions,
    comparableNet,
  }

  const realmTag = realm === 'demo' ? '【模拟演练】' : ''
  const title =
    options?.title || `${realmTag}基连互动 GEO 运营汇总报告 · ${stamp.slice(0, 10)}（${entryLabel}）`

  const template: 'red' | 'orange' | 'green' | 'blue' =
    deliveryAlerts > 0 ? 'red' : lossCompanies > 0 || riskCompanies > 0 ? 'orange' : 'green'

  const hitRate = totalQuestions > 0 ? ((totalFound / totalQuestions) * 100).toFixed(1) + '%' : '—'

  const summaryMd = [
    `**统计时间**：${stamp}（北京时间） · **入口**：${entryLabel}`,
    `**覆盖总览**：纳管 ${stats.totalCompanies} 家企业 · 独立题命中 **${stats.totalFound}/${stats.totalQuestions}**（${hitRate}） · 可比净变化 **${signed(stats.comparableNet)}**`,
    `**风险与待办**：交付异常：${stats.deliveryAlerts} 家 ｜ 覆盖流失：${stats.lossCompanies} 家 ｜ 到期复测：${stats.retestDue} 项 ｜ 待核账：${stats.uncheckedBilling} 笔`,
  ].join('\n')

  const topRows = rows.slice(0, 12)
  const detailLines = topRows.map(({ item, itemRisks }, idx) => {
    const c = item.coverage
    const covText = c
      ? `覆盖 ${c.FOUND}/${c.total}（可比净变化 ${signed(c.net)}，新增 ${c.gained} / 掉出 ${c.lost}）`
      : '暂无正式检测轮次'
    const riskText = itemRisks.length > 0 ? itemRisks.map((k) => labels[k]).join('、') : '状态平稳'
    const delivText = `交付 ${item.delivery.ready}/${item.delivery.total}${item.delivery.failed ? `（失败 ${item.delivery.failed}）` : ''}`
    return `${idx + 1}. **${item.name}** — ${covText} ｜ ${delivText} ｜ ${riskText}`
  })
  if (rows.length > topRows.length) {
    detailLines.push(`… 其余 ${rows.length - topRows.length} 家企业请在管理后台「多客户运营总览」查看。`)
  }
  const detailMd = detailLines.length > 0 ? detailLines.join('\n') : '当前账号授权范围内暂无纳管企业。'

  const elements: FeishuInteractiveCardPayload['card']['elements'] = [
    { tag: 'div', text: { tag: 'lark_md', content: summaryMd } },
    { tag: 'hr' },
    { tag: 'div', text: { tag: 'lark_md', content: `**重点企业明细**\n${detailMd}` } },
  ]

  const portalOrigin = safePortalUrl(options?.portalUrl)
  if (portalOrigin) {
    elements.push({
      tag: 'action',
      actions: [
        {
          tag: 'button',
          text: { tag: 'plain_text', content: '打开多客户运营总览' },
          type: 'primary',
          url: `${portalOrigin}/#page=company&focus=portfolio`,
        },
      ],
    })
  }

  elements.push({
    tag: 'note',
    elements: [
      {
        tag: 'plain_text',
        content:
          realm === 'demo'
            ? '模拟数据，非平台实测 · 仅汇总独立问题计数，不含原始回答与敏感凭据。'
            : '口径遵循 shared/coverage.ts 同入口独立问题统计，仅作内部运营汇总，不自动外发客户。',
      },
    ],
  })

  const markdownPreview = [`# ${title}`, '', summaryMd, '', '## 重点企业明细', detailMd].join('\n')

  return {
    generatedAt: data.at,
    beijingTime: stamp,
    entry: data.entry,
    realm,
    stats,
    markdownPreview,
    payload: {
      msg_type: 'interactive',
      card: {
        config: { wide_screen_mode: true, enable_forward: true },
        header: {
          title: { tag: 'plain_text', content: title },
          template,
        },
        elements,
      },
    },
  }
}
