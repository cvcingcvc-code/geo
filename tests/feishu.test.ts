import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { buildFeishuPortfolioReport, validateFeishuWebhookUrl } from '../shared/feishu-report'
import {
  feishuConfigStatus,
  notifyDailyFeishuSummary,
  sendFeishuSummary,
  signFeishuPayload,
} from '../server/services/feishu'
import { Store } from '../server/db'
import { insertUser, access, demoAccounts } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { portfolio, type PortfolioData } from '../server/services/portfolio'
import { seedDemo } from '../server/demo'

const samplePortfolio: PortfolioData = {
  entry: 'app',
  at: Date.UTC(2026, 11, 24, 0, 0, 0), // 2026-12-24 08:00:00 北京时间
  items: [
    {
      id: 'P_DEMO_1',
      name: '青岚数字科技',
      role: 'operator',
      start: '2026-12-01',
      end: '2027-01-10',
      daysLeft: 17,
      target: 150,
      confirmed: 150,
      missing: 0,
      changes: 0,
      facts: 12,
      coverage: {
        id: 'R2',
        no: 2,
        sealed: 1,
        baseline: 60,
        baselineTotal: 150,
        FOUND: 68,
        NOT_FOUND: 62,
        PENDING: 20,
        gained: 10,
        lost: 2,
        kept: 58,
        missed: 60,
        incomparable: 20,
        valid: 580,
        hits: 100,
        total: 150,
        target: 150,
        gap: 0,
        planned: 600,
        comparable: 130,
        net: 8,
      },
      cost: { todayReserved: 1200, todayActual: 800, unchecked: 1, outstanding: 400 },
      delivery: { total: 1, ready: 1, late: 0, failed: 0, reissue: 0, earliest: null },
      jobs: { failed: 0, uncertain: 0, paused: 0, stalled: 0 },
      retests: { due: 2, blocked: 0, next: null },
    },
    {
      id: 'P_DEMO_2',
      name: '云溪咨询示例',
      role: 'operator',
      start: '2026-11-01',
      end: '2026-12-31',
      daysLeft: 7,
      target: 50,
      confirmed: 40,
      missing: 10,
      changes: 1,
      facts: 0,
      coverage: {
        id: 'R1',
        no: 1,
        sealed: 0,
        baseline: 10,
        baselineTotal: 40,
        FOUND: 8,
        NOT_FOUND: 22,
        PENDING: 10,
        gained: 0,
        lost: 2,
        kept: 8,
        missed: 20,
        incomparable: 10,
        valid: 120,
        hits: 12,
        total: 40,
        target: 50,
        gap: 10,
        planned: 160,
        comparable: 30,
        net: -2,
      },
      cost: { todayReserved: 0, todayActual: 0, unchecked: 0, outstanding: 0 },
      delivery: {
        total: 1,
        ready: 0,
        late: 1,
        failed: 1,
        reissue: 0,
        earliest: Date.UTC(2026, 11, 23, 16, 0, 0),
      },
      jobs: { failed: 1, uncertain: 0, paused: 0, stalled: 0 },
      retests: { due: 1, blocked: 1, next: null },
    },
  ],
}

test('validateFeishuWebhookUrl strictly enforces official Feishu/Lark HTTPS bot hook endpoints', () => {
  assert.equal(
    validateFeishuWebhookUrl('https://open.feishu.cn/open-apis/bot/v2/hook/abc-123-xyz').ok,
    true,
  )
  assert.equal(
    validateFeishuWebhookUrl('https://open.larksuite.com/open-apis/bot/v2/hook/lark_token_01').ok,
    true,
  )
  assert.equal(validateFeishuWebhookUrl('').ok, false)
  assert.equal(validateFeishuWebhookUrl('http://open.feishu.cn/open-apis/bot/v2/hook/abc-123').ok, false)
  assert.equal(validateFeishuWebhookUrl('https://127.0.0.1/open-apis/bot/v2/hook/abc-123').ok, false)
  assert.equal(validateFeishuWebhookUrl('https://evil.example/open-apis/bot/v2/hook/abc-123').ok, false)
  assert.equal(validateFeishuWebhookUrl('https://open.feishu.cn/open-apis/bot/v2/hook/').ok, false)
  assert.equal(
    validateFeishuWebhookUrl('https://open.feishu.cn/open-apis/bot/v2/hook/abc?extra=1').ok,
    false,
  )
})

test('buildFeishuPortfolioReport builds valid Feishu v2 interactive card with accurate aggregate metrics and demo label', () => {
  const report = buildFeishuPortfolioReport(samplePortfolio, {
    realm: 'demo',
    portalUrl: 'https://geo.example.com',
  })

  assert.equal(report.stats.totalCompanies, 2)
  assert.equal(report.stats.deliveryAlerts, 1)
  assert.equal(report.stats.lossCompanies, 2)
  assert.equal(report.stats.retestDue, 3)
  assert.equal(report.stats.totalFound, 76)
  assert.equal(report.stats.totalQuestions, 190)
  assert.equal(report.stats.comparableNet, 6)

  assert.equal(report.payload.msg_type, 'interactive')
  assert.equal(report.payload.card.header.template, 'red')
  assert.ok(report.payload.card.header.title.content.includes('模拟演练'))
  assert.ok(report.markdownPreview.includes('青岚数字科技'))
  assert.ok(report.markdownPreview.includes('云溪咨询示例'))
  assert.ok(report.markdownPreview.includes('交付异常：1 家'))
  assert.ok(report.markdownPreview.includes('+8'))
  assert.ok(report.markdownPreview.includes('-2'))
})

test('signFeishuPayload matches official Feishu v2 HMAC-SHA256 webhook signature algorithm', () => {
  const ts = 1766534400
  const secret = 'synthetic-test-secret-001'
  const expected = createHmac('sha256', `${ts}\n${secret}`).update('').digest('base64')
  assert.equal(signFeishuPayload(secret, ts), expected)
})

test('feishuConfigStatus and sendFeishuSummary block unenabled or invalid hooks and sign valid requests without leaking secrets', async () => {
  const report = buildFeishuPortfolioReport(samplePortfolio, { realm: 'live' })

  // 1. 默认关闭时不发任何请求
  let calls = 0
  const fakeFetch: typeof fetch = async () => {
    calls++
    return new Response(JSON.stringify({ code: 0 }), { status: 200 })
  }
  const disabledStatus = feishuConfigStatus({})
  assert.equal(disabledStatus.enabled, false)
  assert.equal(disabledStatus.configured, false)
  const skipped = await sendFeishuSummary(report, { env: {}, fetchImpl: fakeFetch })
  assert.equal(skipped.sent, false)
  assert.equal(skipped.skipped, true)
  assert.equal(calls, 0)

  // 2. 开启但地址非法（SSRF/内网）时拒绝且不触发 fetch
  const badEnv = {
    ALLOW_FEISHU_NOTIFY: 'true',
    FEISHU_WEBHOOK_URL: 'http://127.0.0.1:9999/hook',
  }
  const badStatus = feishuConfigStatus(badEnv)
  assert.equal(badStatus.enabled, true)
  assert.equal(badStatus.configured, false)
  const badResult = await sendFeishuSummary(report, { env: badEnv, fetchImpl: fakeFetch })
  assert.equal(badResult.sent, false)
  assert.equal(calls, 0)

  // 3. 开启且配置合法 Webhook + 签名密钥时正确签名并发送
  const hookUrl = 'https://open.feishu.cn/open-apis/bot/v2/hook/synthetic-hook-token-999'
  const secret = 'synthetic-secret-xyz'
  const validEnv = {
    ALLOW_FEISHU_NOTIFY: 'true',
    FEISHU_WEBHOOK_URL: hookUrl,
    FEISHU_WEBHOOK_SECRET: secret,
  }
  const okStatus = feishuConfigStatus(validEnv)
  assert.equal(okStatus.enabled, true)
  assert.equal(okStatus.configured, true)
  assert.equal(okStatus.signed, true)
  assert.equal(okStatus.host, 'open.feishu.cn')
  // 状态摘要绝不泄露完整 webhook token 或密钥
  const statusJson = JSON.stringify(okStatus)
  assert.ok(!statusJson.includes('synthetic-hook-token-999'))
  assert.ok(!statusJson.includes(secret))

  let sentBody: Record<string, unknown> | null = null
  const captureFetch: typeof fetch = async (input, init) => {
    calls++
    assert.equal(String(input), hookUrl)
    assert.equal(init?.method, 'POST')
    sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>
    return new Response(JSON.stringify({ code: 0, msg: 'success' }), { status: 200 })
  }
  const nowMs = 1766534400_000
  const okResult = await sendFeishuSummary(report, {
    env: validEnv,
    fetchImpl: captureFetch,
    now: nowMs,
  })
  assert.equal(okResult.sent, true)
  assert.equal(calls, 1)
  assert.ok(sentBody)
  assert.equal(sentBody!['timestamp'], '1766534400')
  assert.equal(sentBody!['sign'], signFeishuPayload(secret, 1766534400))
  assert.equal(sentBody!['msg_type'], 'interactive')

  // 4. 远端飞书返回非 0 错误码时准确报错且不泄露 webhook token
  const errFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ code: 19021, msg: 'sign match fail' }), { status: 200 })
  const errResult = await sendFeishuSummary(report, {
    env: validEnv,
    fetchImpl: errFetch,
    now: nowMs,
  })
  assert.equal(errResult.sent, false)
  assert.ok(errResult.reason.includes('19021'))
  assert.ok(!errResult.reason.includes('synthetic-hook-token-999'))
})

test('notifyDailyFeishuSummary sends at most once per Beijing day in live realm and refuses demo realm', async () => {
  // Demo 库绝不自动外发
  const demoDb = new Store('demo', ':memory:')
  try {
    seedDemo(demoDb)
    let calls = 0
    const fakeFetch: typeof fetch = async () => {
      calls++
      return new Response(JSON.stringify({ code: 0 }), { status: 200 })
    }
    const env = {
      ALLOW_FEISHU_NOTIFY: 'true',
      FEISHU_WEBHOOK_URL: 'https://open.feishu.cn/open-apis/bot/v2/hook/synthetic-demo-check',
    }
    const demoRes = await notifyDailyFeishuSummary(demoDb, Date.UTC(2026, 11, 24, 0, 0, 0), {
      env,
      fetchImpl: fakeFetch,
    })
    assert.equal(demoRes.sent, false)
    assert.equal(calls, 0)

    // 验证演示库 portfolio 数据也能直接构造预览报告
    const admin = demoAccounts(demoDb).admin
    const pid = demoDb.one<{ id: string }>('SELECT id FROM projects LIMIT 1').id
    const pf = portfolio(access(demoDb, admin, pid), 'demo')
    const preview = buildFeishuPortfolioReport(pf, { realm: 'demo' })
    assert.ok(preview.stats.totalCompanies >= 1)
  } finally {
    demoDb.close()
  }

  // Live 库：07:45 北京时间首次推送成功，同日再次触发幂等跳过
  const liveDb = new Store('live', ':memory:')
  try {
    const admin = insertUser(liveDb, 'feishu-admin', '飞书管理员', null, true)
    createProject(liveDb, admin, { name: '合成试点企业A', brand: '试点A', target: 50 })

    let calls = 0
    const okFetch: typeof fetch = async () => {
      calls++
      return new Response(JSON.stringify({ code: 0 }), { status: 200 })
    }
    const env = {
      ALLOW_FEISHU_NOTIFY: 'true',
      FEISHU_WEBHOOK_URL: 'https://open.feishu.cn/open-apis/bot/v2/hook/synthetic-live-001',
    }
    // 北京时间 07:45 = UTC 23:45 (前一日)
    const bj0745 = Date.UTC(2026, 11, 23, 23, 45, 0)
    const first = await notifyDailyFeishuSummary(liveDb, bj0745, { env, fetchImpl: okFetch })
    assert.equal(first.sent, true)
    assert.equal(calls, 1)

    // 同一北京时间自然日 08:10 不重复发送
    const second = await notifyDailyFeishuSummary(liveDb, bj0745 + 25 * 60_000, {
      env,
      fetchImpl: okFetch,
    })
    assert.equal(second.sent, false)
    assert.equal(second.skipped, true)
    assert.equal(calls, 1)
  } finally {
    liveDb.close()
  }
})
