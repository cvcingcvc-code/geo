import { createHmac } from 'node:crypto'
import { beijingDay } from '../../shared/cockpit'
import {
  buildFeishuPortfolioReport,
  validateFeishuWebhookUrl,
  type FeishuPortfolioReport,
} from '../../shared/feishu-report'
import type { Entry } from '../../shared/coverage'
import { access, audit, type Ctx, type User } from '../auth'
import type { Store } from '../db'
import { portfolio } from './portfolio'

export interface FeishuConfigStatus {
  enabled: boolean
  configured: boolean
  signed: boolean
  host: string | null
  reason?: string
}

export interface FeishuSendResult {
  sent: boolean
  skipped?: boolean
  reason: string
  beijingTime: string
}

export function feishuConfigStatus(
  env: Record<string, string | undefined> = process.env,
): FeishuConfigStatus {
  const enabled = env.ALLOW_FEISHU_NOTIFY === 'true'
  const rawUrl = env.FEISHU_WEBHOOK_URL || ''
  const check = validateFeishuWebhookUrl(rawUrl)
  const signed = Boolean((env.FEISHU_WEBHOOK_SECRET || '').trim())
  return {
    enabled,
    configured: check.ok,
    signed,
    host: check.host,
    reason: !enabled
      ? '默认关闭外发（需在受控服务端配置 ALLOW_FEISHU_NOTIFY=true）'
      : check.ok
        ? undefined
        : check.reason,
  }
}

/**
 * 飞书自定义机器人 Webhook v2 官方签名算法：
 * key = `${timestamp}\n${secret}`, HMAC-SHA256 空消息体后 Base64 编码。
 */
export function signFeishuPayload(secret: string, timestampSec: number): string {
  return createHmac('sha256', `${timestampSec}\n${secret}`).update('').digest('base64')
}

export async function sendFeishuSummary(
  report: FeishuPortfolioReport,
  options?: {
    env?: Record<string, string | undefined>
    fetchImpl?: typeof fetch
    now?: number
  },
): Promise<FeishuSendResult> {
  const env = options?.env ?? process.env
  const status = feishuConfigStatus(env)
  if (!status.enabled) {
    return {
      sent: false,
      skipped: true,
      reason: '未开启 ALLOW_FEISHU_NOTIFY，仅生成汇总预览，未触发外发',
      beijingTime: report.beijingTime,
    }
  }
  const hookUrl = (env.FEISHU_WEBHOOK_URL || '').trim()
  const check = validateFeishuWebhookUrl(hookUrl)
  if (!check.ok) {
    return {
      sent: false,
      reason: check.reason || '飞书 Webhook 配置无效',
      beijingTime: report.beijingTime,
    }
  }

  const secret = (env.FEISHU_WEBHOOK_SECRET || '').trim()
  const timestampSec = Math.floor((options?.now ?? Date.now()) / 1000)
  const body: Record<string, unknown> = { ...report.payload }
  if (secret) {
    body.timestamp = String(timestampSec)
    body.sign = signFeishuPayload(secret, timestampSec)
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch
  try {
    const res = await fetchImpl(hookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      return {
        sent: false,
        reason: `飞书接口返回 HTTP ${res.status}`,
        beijingTime: report.beijingTime,
      }
    }
    const data = (await res.json().catch(() => ({}))) as {
      code?: number
      StatusCode?: number
      msg?: string
      StatusMessage?: string
    }
    const code = data.code ?? data.StatusCode ?? 0
    if (code !== 0) {
      const msg = data.msg || data.StatusMessage || '未知错误'
      return {
        sent: false,
        reason: `飞书推送被拒（code=${code}：${String(msg).slice(0, 120)}）`,
        beijingTime: report.beijingTime,
      }
    }
    return {
      sent: true,
      reason: '已成功推送至飞书群机器人',
      beijingTime: report.beijingTime,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : '网络请求异常'
    return {
      sent: false,
      reason: `飞书请求失败（${message.replace(/https?:\/\/\S+/g, '[redacted]').slice(0, 120)}）`,
      beijingTime: report.beijingTime,
    }
  }
}

export function previewPortfolioFeishu(
  ctx: Ctx,
  entry: string,
  env: Record<string, string | undefined> = process.env,
) {
  const data = portfolio(ctx, entry)
  const report = buildFeishuPortfolioReport(data, {
    realm: ctx.db.realm,
    portalUrl: env.PUBLIC_ORIGIN,
  })
  return {
    status: feishuConfigStatus(env),
    realm: ctx.db.realm,
    report,
  }
}

export async function dispatchPortfolioFeishu(
  ctx: Ctx,
  entry: string,
  options?: {
    env?: Record<string, string | undefined>
    fetchImpl?: typeof fetch
    now?: number
  },
) {
  const env = options?.env ?? process.env
  const data = portfolio(ctx, entry)
  const report = buildFeishuPortfolioReport(data, {
    realm: ctx.db.realm,
    portalUrl: env.PUBLIC_ORIGIN,
  })
  if (ctx.db.realm !== 'live') {
    return {
      sent: false,
      skipped: true,
      reason: '演示环境禁止外发真实飞书群，已生成标准汇总卡片供预览或复制',
      beijingTime: report.beijingTime,
      report,
    }
  }
  const result = await sendFeishuSummary(report, options)
  if (result.sent) {
    audit(ctx.db, ctx.pid, ctx.user.id, '推送飞书汇总报告', data.entry)
  }
  return { ...result, report }
}

/**
 * 后台定时汇总完成后自动推送飞书日报（仅 live 库、默认关闭、同北京时间自然日幂等只发 1 次）。
 */
export async function notifyDailyFeishuSummary(
  db: Store,
  now = Date.now(),
  options?: {
    env?: Record<string, string | undefined>
    fetchImpl?: typeof fetch
    entry?: Entry
  },
): Promise<FeishuSendResult> {
  const env = options?.env ?? process.env
  const today = beijingDay(now)
  const stamp = new Date(now + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ')

  if (db.realm !== 'live') {
    return { sent: false, skipped: true, reason: '演示库不触发飞书自动推送', beijingTime: stamp }
  }
  const status = feishuConfigStatus(env)
  if (!status.enabled || !status.configured) {
    return {
      sent: false,
      skipped: true,
      reason: status.reason || '未启用飞书自动推送',
      beijingTime: stamp,
    }
  }
  // 每日北京时间 07:35 后才发汇总，给 07:00 汇总和 07:30 交付包留足窗口
  if (now < today + 455 * 60_000) {
    return { sent: false, skipped: true, reason: '未到每日飞书汇总推送窗口（07:35）', beijingTime: stamp }
  }

  const cursor = db.get<{ heartbeat: number }>(
    "SELECT heartbeat FROM worker_health WHERE name='feishu-daily-cursor'",
  )
  if (cursor && cursor.heartbeat >= today) {
    return { sent: false, skipped: true, reason: '今日飞书汇总报告已推送', beijingTime: stamp }
  }

  const admin = db.get<User>(
    'SELECT id,username,displayName,admin FROM users WHERE active=1 AND admin=1 ORDER BY id LIMIT 1',
  )
  const firstProject = db.get<{ id: string }>('SELECT id FROM projects ORDER BY id LIMIT 1')
  if (!admin || !firstProject) {
    return { sent: false, skipped: true, reason: '正式库尚无管理员或纳管企业', beijingTime: stamp }
  }

  const entry: Entry = options?.entry || (env.FEISHU_DAILY_ENTRY as Entry) || 'app'
  const ctx = access(db, admin, firstProject.id)
  const data = portfolio(ctx, entry)
  const report = buildFeishuPortfolioReport(data, {
    realm: 'live',
    portalUrl: env.PUBLIC_ORIGIN,
  })
  const result = await sendFeishuSummary(report, { env, fetchImpl: options?.fetchImpl, now })
  if (result.sent) {
    db.run("INSERT OR REPLACE INTO worker_health VALUES('feishu-daily-cursor',?,'')", today)
    audit(db, firstProject.id, admin.id, '定时推送飞书每日汇总报告', entry)
  }
  return result
}
