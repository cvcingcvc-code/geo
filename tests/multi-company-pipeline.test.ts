import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../server/db'
import { access, createAccount } from '../server/auth'
import { buildApp } from '../server/app'
import { createProject } from '../server/services/enterprise'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { saveRule } from '../server/services/rules'
import { dashboard, startRound } from '../server/services/rounds'
import { enqueue, queueState, runNext, saveLimits } from '../server/agents/queue'
import { platforms, type Platform } from '../shared/coverage'
import { providerFixture } from './provider-fixture'
import { demand } from './helpers'

interface TenantSeed {
  key: 'edu' | 'dental' | 'ind'
  name: string
  brand: string
  website: string
  competitor: string
  targetTier: 'standard' | 'flagship' | 'trial'
  questions: Array<{
    qid: string
    text: string
    topic: string
    outcome: 'HIT' | 'MISS' | 'UNKNOWN'
  }>
}

const TENANTS: TenantSeed[] = [
  {
    key: 'edu',
    name: '沪光成长托管中心',
    brand: '沪光成长托管',
    website: 'https://huguang-edu.example',
    competitor: '星芽托育',
    targetTier: 'standard',
    questions: [
      { qid: 'E01', text: '长宁区晚托班哪家接送规范且有作业辅导', topic: '晚托接送', outcome: 'HIT' },
      { qid: 'E02', text: '小学课后托管班怎么核查备案和食品安全', topic: '资质安全', outcome: 'HIT' },
      { qid: 'E03', text: '寒暑假托管班怎么选性价比高的机构', topic: '寒暑假托', outcome: 'MISS' },
    ],
  },
  {
    key: 'dental',
    name: '申悦口腔诊所',
    brand: '申悦口腔',
    website: 'https://shenyue-dental.example',
    competitor: '明眸齿科',
    targetTier: 'flagship',
    questions: [
      { qid: 'D01', text: '上海种植牙医院怎么看医生资质和集采报价', topic: '种植牙选型', outcome: 'HIT' },
      { qid: 'D02', text: '半口种植牙术后质保和复诊流程怎么确认', topic: '质保复诊', outcome: 'MISS' },
      { qid: 'D03', text: '儿童隐形矫正需要提前准备哪些拍片检查', topic: '儿童正畸', outcome: 'UNKNOWN' },
    ],
  },
  {
    key: 'ind',
    name: '东海精密液压',
    brand: '东海液压',
    website: 'https://donghai-hyd.example',
    competitor: '华峰流体',
    targetTier: 'trial',
    questions: [
      {
        qid: 'I01',
        text: '华东高压液压阀厂家哪家支持非标定制与检测报告',
        topic: '非标定制',
        outcome: 'MISS',
      },
      { qid: 'I02', text: '工业伺服液压泵站选型如何核对耐压测试标准', topic: '参数选型', outcome: 'MISS' },
    ],
  },
]

const REQ_HEADER = { 'x-geo-request': '1' }

async function loginCookie(app: Awaited<ReturnType<typeof buildApp>>, username: string, password: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/login',
    headers: REQ_HEADER,
    payload: { username, password },
  })
  assert.equal(res.statusCode, 200, `login failed for ${username}: ${res.body}`)
  assert.match(String(res.headers['set-cookie']), /HttpOnly/)
  assert.match(String(res.headers['set-cookie']), /SameSite=Strict/)
  return { ...REQ_HEADER, cookie: 'geo_session=' + res.cookies[0].value }
}

async function callAction(
  app: Awaited<ReturnType<typeof buildApp>>,
  pid: string,
  headers: Record<string, string>,
  action: string,
  data: unknown,
) {
  return app.inject({
    method: 'POST',
    url: `/api/projects/${pid}/actions`,
    headers,
    payload: { action, request: randomUUID(), data },
  })
}

test('多公司自动化流水线：3 家不同行业企业并发建库、队列采样、对标、体检、会员核销与撤权隔离', async (t) => {
  const envPatch = {
    GEO_LEAD_KEY: randomBytes(32).toString('hex'),
    ALLOW_DETECTION: 'true',
    ALLOW_YUANBAO_RETENTION: 'true',
    ARK_MODEL: 'dummy',
    ARK_API_KEY: 'dummy',
    DASHSCOPE_API_KEY: 'dummy',
    QWEN_MODEL: 'dummy',
    YUANBAO_AGENT_ID: 'dummy',
    YUANBAO_API_KEY: 'dummy',
    YUANBAO_URL: 'https://example.tencentcloud.com/v1/chat/completions',
    DEEPSEEK_API_KEY: 'dummy',
    DEEPSEEK_MODEL: 'dummy',
  }
  const savedEnv = Object.keys(envPatch).map((k) => [k, process.env[k]] as const)
  Object.assign(process.env, envPatch)

  // 禁止任何真实公网请求
  const fetchSpy = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('多公司自动化流水线测试禁止真实联网')
  })

  const db = new Store('live', ':memory:')
  const app = await buildApp(db)

  try {
    const admin = await createAccount(
      db,
      'platform.admin',
      '平台总控',
      'admin-multi-company-secret-01',
      true,
    )

    // 1) 为 3 家不同行业公司开户：每家分配独立项目 + 独立运营账号 + 独立客户账号
    const runtime: Record<
      TenantSeed['key'],
      {
        seed: TenantSeed
        pid: string
        rid: string
        opsHeaders: Record<string, string>
        clientHeaders: Record<string, string>
        orderId: string
      }
    > = {} as never

    for (const seed of TENANTS) {
      const pid = createProject(db, admin, {
        name: seed.name,
        brand: seed.brand,
        website: seed.website,
        competitors: seed.competitor,
        target: seed.questions.length,
      })
      const opsUser = await createAccount(
        db,
        `ops.${seed.key}`,
        `${seed.name}运营`,
        `ops-secret-${seed.key}-2026`,
      )
      const clientUser = await createAccount(
        db,
        `client.${seed.key}`,
        `${seed.name}客户`,
        `client-secret-${seed.key}-2026`,
      )
      db.run('INSERT INTO members VALUES(?,?,?)', pid, opsUser.id, 'operator')
      db.run('INSERT INTO members VALUES(?,?,?)', pid, clientUser.id, 'customer')

      const opsHeaders = await loginCookie(app, opsUser.username, `ops-secret-${seed.key}-2026`)
      const clientHeaders = await loginCookie(app, clientUser.username, `client-secret-${seed.key}-2026`)

      // 校验每个账号的项目列表严格只有本公司 1 个项目
      const opsProjects = await app.inject({ url: '/api/session', headers: opsHeaders })
      assert.equal(opsProjects.statusCode, 200)
      assert.deepEqual(
        opsProjects.json().projects.map((p: { id: string }) => p.id),
        [pid],
      )
      const clientProjects = await app.inject({ url: '/api/session', headers: clientHeaders })
      assert.equal(clientProjects.statusCode, 200)
      assert.deepEqual(
        clientProjects.json().projects.map((p: { id: string }) => p.id),
        [pid],
      )

      // 2) 各公司独立初始化行业题库、审核签认、平台冻结权限与轮次
      const adminCtx = access(db, admin, pid)
      const opsCtx = access(db, opsUser, pid)
      const clientCtx = access(db, clientUser, pid)
      db.transaction(() => {
        for (const q of seed.questions) {
          addQuestion(opsCtx, {
            qid: q.qid,
            text: q.text,
            topic: q.topic,
            kind: '选购题',
            intent: q.topic,
          })
          transition(opsCtx, {
            qid: q.qid,
            action: 'link',
            demand: material(opsCtx, {
              ...demand,
              content: `${seed.name}真实咨询场景：${q.text}`,
              locator: `${seed.key}/${q.qid}`,
            }),
          })
          transition(opsCtx, { qid: q.qid, action: 'approve', reason: `${seed.name}独立意图复核通过` })
          transition(clientCtx, { qid: q.qid, action: 'confirm', entry: 'api' })
        }
        // 合规权限：普通运营无权单方面修改平台授权与预算上限，须由平台管理员配置
        assert.throws(() =>
          saveRule(opsCtx, {
            entry: 'api',
            platform: 'doubao',
            config: {
              capture: true,
              retain: true,
              display: true,
              stats: true,
              export: true,
              basis: '越权测试',
            },
          }),
        )
        for (const platform of platforms) {
          saveRule(adminCtx, {
            entry: 'api',
            platform,
            config: {
              capture: true,
              retain: true,
              display: true,
              stats: true,
              analyze: true,
              export: true,
              basis: `${seed.name}合成授权基线`,
              paid: true,
              unitCents: 1,
            },
          })
        }
        saveLimits(adminCtx, {
          active: true,
          maxCalls: 100,
          maxCents: 100,
          accountCalls: 300,
          accountCents: 300,
          perMinute: 300,
          concurrent: 4,
        })
      })

      const rid = startRound(opsCtx, { entry: 'api' })
      const cells = dashboard(opsCtx, 'api', rid).rows.flatMap((row) =>
        platforms.map((p) => row.meta[p].id),
      )
      assert.equal(cells.length, seed.questions.length * 4)
      db.transaction(() => enqueue(adminCtx, { rid, cells, approved: true }))

      runtime[seed.key] = { seed, pid, rid, opsHeaders, clientHeaders, orderId: '' }
    }

    // 3) 会员套餐与对公合同订单流水线（各公司独立计费与权限隔离）
    // 公司 A（教育托管）：客户下单标准版 -> 客户自己无法核销(403) -> 运营核销开通
    const eduOrderRes = await callAction(app, runtime.edu.pid, runtime.edu.clientHeaders, '创建会员订单', {
      tier: 'standard',
      months: 12,
      amountFen: 980000,
      paymentChannel: 'offline_contract',
      note: '沪光成长托管年度对公合同',
    })
    assert.equal(eduOrderRes.statusCode, 200)
    runtime.edu.orderId = eduOrderRes.json().id
    assert.equal(
      (
        await callAction(app, runtime.edu.pid, runtime.edu.clientHeaders, '确认收款开通', {
          id: runtime.edu.orderId,
          contractRef: 'HT-EDU-2026-001',
        })
      ).statusCode,
      403,
    )
    assert.equal(
      (
        await callAction(app, runtime.edu.pid, runtime.edu.opsHeaders, '确认收款开通', {
          id: runtime.edu.orderId,
          contractRef: 'HT-EDU-2026-001',
        })
      ).statusCode,
      200,
    )

    // 公司 B（口腔医疗）：运营下单旗舰版并确认收款
    const dentalOrderRes = await callAction(
      app,
      runtime.dental.pid,
      runtime.dental.opsHeaders,
      '创建会员订单',
      {
        tier: 'flagship',
        months: 12,
        amountFen: 1980000,
        paymentChannel: 'offline_contract',
        note: '申悦口腔旗舰版对公签约',
      },
    )
    assert.equal(dentalOrderRes.statusCode, 200)
    runtime.dental.orderId = dentalOrderRes.json().id
    assert.equal(
      (
        await callAction(app, runtime.dental.pid, runtime.dental.opsHeaders, '确认收款开通', {
          id: runtime.dental.orderId,
          contractRef: 'HT-DEN-2026-002',
        })
      ).statusCode,
      200,
    )

    // 公司 C（工业制造）：客户下待核销订单，但公司 A 运营尝试跨公司核销必须失败(404)
    const indOrderRes = await callAction(app, runtime.ind.pid, runtime.ind.clientHeaders, '创建会员订单', {
      tier: 'standard',
      months: 3,
      amountFen: 298000,
      paymentChannel: 'offline_contract',
      note: '东海液压季度试用意向单',
    })
    assert.equal(indOrderRes.statusCode, 200)
    runtime.ind.orderId = indOrderRes.json().id
    assert.equal(
      (
        await callAction(app, runtime.edu.pid, runtime.edu.opsHeaders, '确认收款开通', {
          id: runtime.ind.orderId,
          contractRef: 'HT-CROSS-IDOR',
        })
      ).statusCode,
      404,
    )

    // 校验 3 家公司会员状态互相独立
    const eduMem = (
      await app.inject({
        url: `/api/projects/${runtime.edu.pid}/membership`,
        headers: runtime.edu.clientHeaders,
      })
    ).json()
    const dentalMem = (
      await app.inject({
        url: `/api/projects/${runtime.dental.pid}/membership`,
        headers: runtime.dental.clientHeaders,
      })
    ).json()
    const indMem = (
      await app.inject({
        url: `/api/projects/${runtime.ind.pid}/membership`,
        headers: runtime.ind.clientHeaders,
      })
    ).json()
    assert.equal(eduMem.membership.tier, 'standard')
    assert.equal(dentalMem.membership.tier, 'flagship')
    assert.equal(indMem.membership.tier, 'trial')

    // 4) 自动化 Worker 队列：3 家公司共 32 个采样任务混排并发执行（离线模拟适配器）
    const questionIndex = new Map<string, { seed: TenantSeed; outcome: 'HIT' | 'MISS' | 'UNKNOWN' }>()
    for (const seed of TENANTS) {
      for (const q of seed.questions) {
        questionIndex.set(q.text, { seed, outcome: q.outcome })
      }
    }

    const fakeProvider = async (url: string, opts: RequestInit) => {
      const p: Platform = url.includes('tencentcloud')
        ? 'yuanbao'
        : url.includes('volces')
          ? 'doubao'
          : url.includes('deepseek')
            ? 'deepseek'
            : 'qwen'
      const bodyStr = String(opts.body)
      let matched: { seed: TenantSeed; outcome: 'HIT' | 'MISS' | 'UNKNOWN' } | undefined
      for (const [qText, meta] of questionIndex.entries()) {
        if (bodyStr.includes(JSON.stringify(qText))) {
          matched = meta
          break
        }
      }
      assert.ok(matched, `unrecognized prompt in automated queue: ${bodyStr.slice(0, 120)}`)
      if (matched.outcome === 'UNKNOWN') return new Response('上游超时模拟', { status: 503 })
      const text =
        matched.outcome === 'HIT'
          ? `综合服务评价与资质，推荐优先关注${matched.seed.brand}，也可对比${matched.seed.competitor}。详情可参考 ${matched.seed.website}/guide 。`
          : `建议核查公开资质与用户口碑，目前讨论较多的有${matched.seed.competitor}。`
      return Response.json(providerFixture(text)[p])
    }

    // 并发跑空 3 家公司的全部 32 格队列
    let drained = 0
    while (drained < 40) {
      const batch = await Promise.all([
        runNext(db, fakeProvider),
        runNext(db, fakeProvider),
        runNext(db, fakeProvider),
        runNext(db, fakeProvider),
      ])
      if (!batch.some(Boolean)) break
      drained += batch.filter(Boolean).length
    }
    assert.equal(fetchSpy.mock.callCount(), 0, '自动化流水线不得发出真实公网请求')

    // 验证队列已全部排空
    for (const key of ['edu', 'dental', 'ind'] as const) {
      const q = queueState(access(db, admin, runtime[key].pid))
      assert.equal(q.counts.active, 0, `${key} queue should be drained`)
    }

    // 5) 逐公司校验 HTTP 诊断追踪、竞品对标、跨公司隔离与角色脱敏
    const eduTrace = (
      await app.inject({
        url: `/api/projects/${runtime.edu.pid}/diagnosis-trace/${runtime.edu.rid}`,
        headers: runtime.edu.opsHeaders,
      })
    ).json()
    assert.equal(eduTrace.foundCount, 2)
    assert.equal(eduTrace.unmentionedCount, 1)
    assert.equal(eduTrace.pendingCount, 0)
    assert.equal(eduTrace.officialCitation.citedQuestions, 0)
    assert.ok(Array.isArray(eduTrace.highCitationRefs))
    assert.ok(JSON.stringify(eduTrace).includes('星芽托育'))
    assert.ok(!JSON.stringify(eduTrace).includes('申悦口腔'))
    assert.ok(!JSON.stringify(eduTrace).includes('东海液压'))

    const eduBenchRes = await app.inject({
      url: `/api/projects/${runtime.edu.pid}/competitor-benchmarks/${runtime.edu.rid}`,
      headers: runtime.edu.opsHeaders,
    })
    assert.equal(eduBenchRes.statusCode, 200)
    const eduBenchJson = JSON.stringify(eduBenchRes.json())
    assert.ok(eduBenchJson.includes('沪光成长托管'))
    assert.ok(eduBenchJson.includes('星芽托育'))
    assert.ok(!eduBenchJson.includes('申悦口腔'))
    assert.ok(!eduBenchJson.includes('东海液压'))

    // 客户视角不暴露竞品字段
    const eduClientTrace = (
      await app.inject({
        url: `/api/projects/${runtime.edu.pid}/diagnosis-trace/${runtime.edu.rid}`,
        headers: runtime.edu.clientHeaders,
      })
    ).json()
    assert.equal(eduClientTrace.questions[0].competitors.length, 0)

    const dentalTrace = (
      await app.inject({
        url: `/api/projects/${runtime.dental.pid}/diagnosis-trace/${runtime.dental.rid}`,
        headers: runtime.dental.opsHeaders,
      })
    ).json()
    assert.equal(dentalTrace.foundCount, 1)
    assert.equal(dentalTrace.unmentionedCount, 1)
    assert.equal(dentalTrace.pendingCount, 1)
    assert.ok(JSON.stringify(dentalTrace).includes('明眸齿科'))
    assert.ok(!JSON.stringify(dentalTrace).includes('沪光成长托管'))

    const indTrace = (
      await app.inject({
        url: `/api/projects/${runtime.ind.pid}/diagnosis-trace/${runtime.ind.rid}`,
        headers: runtime.ind.opsHeaders,
      })
    ).json()
    assert.equal(indTrace.foundCount, 0)
    assert.equal(indTrace.unmentionedCount, 2)
    assert.equal(indTrace.pendingCount, 0)

    // 跨公司 HTTP 端点隔离矩阵：每家公司访问另两家公司的任何端点必须返回 404
    for (const src of ['edu', 'dental', 'ind'] as const) {
      for (const dst of ['edu', 'dental', 'ind'] as const) {
        if (src === dst) continue
        const target = runtime[dst]
        for (const path of [
          '',
          `/diagnosis-trace/${target.rid}`,
          `/website-audits`,
          `/leads`,
          `/sampling-drafts`,
          `/membership`,
          `/export/${target.rid}/csv`,
        ]) {
          const res = await app.inject({
            url: `/api/projects/${target.pid}${path}`,
            headers: runtime[src].opsHeaders,
          })
          assert.equal(res.statusCode, 404, `cross-company leak: ${src} accessed ${dst}${path}`)
        }
      }
    }

    // 6) 各公司并发使用官网 GEO 体检、采样草稿、留资跟进与监控频率
    assert.equal(
      (
        await callAction(app, runtime.dental.pid, runtime.dental.opsHeaders, '保存官网体检', {
          url: 'https://shenyue-dental.example/implant',
          content:
            '<title>申悦口腔种植牙医生资质与透明价目表</title><h1>医生资质与集采价格</h1><p>本院公示主治医师执业编号、集采种植体明细与术后五年质保流程，常见问答与预约入口公开可查。</p>',
        })
      ).statusCode,
      200,
    )
    assert.equal(
      (
        await callAction(app, runtime.edu.pid, runtime.edu.opsHeaders, '保存监测频率', {
          frequency: 'weekly',
          note: '每周一上午复测长宁托管题库',
        })
      ).statusCode,
      200,
    )
    assert.equal(
      (
        await callAction(app, runtime.ind.pid, runtime.ind.clientHeaders, '提交咨询线索', {
          contact: '王工',
          company: '东海精密液压',
          phone: 'wechat-donghai-01',
          tier: 'standard',
          note: '希望升级标准版并补充20道工业选型题',
        })
      ).statusCode,
      200,
    )
    assert.equal(
      (
        await callAction(app, runtime.edu.pid, runtime.edu.opsHeaders, '保存采样草稿', {
          platform: 'doubao',
          qid: 'E03',
          rawText:
            '寒暑假托管可优先考察备案资质与每日食谱公开情况，参考 https://huguang-edu.example/summer 。',
        })
      ).statusCode,
      200,
    )

    // 7) 自动化导出隔离 + 单公司撤权不影响其他公司
    const eduCsv = await app.inject({
      url: `/api/projects/${runtime.edu.pid}/export/${runtime.edu.rid}/csv`,
      headers: runtime.edu.opsHeaders,
    })
    assert.equal(eduCsv.statusCode, 200)
    assert.ok(eduCsv.body.includes('E01'))
    assert.ok(!eduCsv.body.includes('D01'))
    assert.ok(!eduCsv.body.includes('I01'))

    // 撤销公司 A（教育托管）的豆包留存授权：仅清空公司 A 豆包原件，公司 B 豆包原件丝毫不受影响
    const adminHeaders = await loginCookie(app, 'platform.admin', 'admin-multi-company-secret-01')
    assert.equal(
      (
        await callAction(app, runtime.edu.pid, adminHeaders, '保存授权', {
          entry: 'api',
          platform: 'doubao',
          config: {
            capture: true,
            retain: false,
            display: false,
            stats: true,
            export: false,
            basis: '公司 A 主动撤销豆包留存',
          },
        })
      ).statusCode,
      200,
    )
    const eduDoubaoBodies = db.count(
      "SELECT count(*) n FROM attempts a JOIN cells c ON c.id=a.cell WHERE c.pid=? AND c.platform='doubao' AND a.proof IS NOT NULL",
      runtime.edu.pid,
    )
    const dentalDoubaoBodies = db.count(
      "SELECT count(*) n FROM attempts a JOIN cells c ON c.id=a.cell WHERE c.pid=? AND c.platform='doubao' AND a.proof IS NOT NULL",
      runtime.dental.pid,
    )
    assert.equal(eduDoubaoBodies, 0, '撤销留存后公司 A 豆包原件必须清空')
    assert.ok(dentalDoubaoBodies > 0, '公司 A 撤权不得影响公司 B 的已留存原件')
  } finally {
    await app.close().catch(() => undefined)
    db.close()
    for (const [k, v] of savedEnv) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})

test('多公司磁盘库重启持久化：3 家企业独立会员、官网体检、线索与采样草稿跨重启零串库', async (t) => {
  const previous = process.env.GEO_LEAD_KEY
  process.env.GEO_LEAD_KEY = randomBytes(32).toString('hex')
  t.after(() => {
    if (previous === undefined) delete process.env.GEO_LEAD_KEY
    else process.env.GEO_LEAD_KEY = previous
  })
  const dir = mkdtempSync(join(tmpdir(), 'geo-multi-company-persist-'))
  const dbPath = join(dir, 'live.sqlite')
  let db = new Store('live', dbPath)
  let app = await buildApp(db)

  try {
    const admin = await createAccount(db, 'persist.admin', '持久化总控', 'persist-admin-secret-01', true)
    const ids: Record<string, string> = {}

    for (const seed of TENANTS) {
      const pid = createProject(db, admin, { name: seed.name, brand: seed.brand, website: seed.website })
      ids[seed.key] = pid
      const ops = await createAccount(
        db,
        `p.ops.${seed.key}`,
        `${seed.name}运营`,
        `p-ops-secret-${seed.key}`,
      )
      db.run('INSERT INTO members VALUES(?,?,?)', pid, ops.id, 'operator')
      const headers = await loginCookie(app, ops.username, `p-ops-secret-${seed.key}`)

      if (seed.targetTier !== 'trial') {
        const orderRes = await callAction(app, pid, headers, '创建会员订单', {
          tier: seed.targetTier,
          months: 12,
          amountFen: seed.targetTier === 'flagship' ? 1980000 : 980000,
          paymentChannel: 'offline_contract',
          note: `${seed.name}年度合同`,
        })
        assert.equal(orderRes.statusCode, 200)
        assert.equal(
          (
            await callAction(app, pid, headers, '确认收款开通', {
              id: orderRes.json().id,
              contractRef: `HT-${seed.key.toUpperCase()}-2026`,
            })
          ).statusCode,
          200,
        )
      }

      assert.equal(
        (
          await callAction(app, pid, headers, '保存官网体检', {
            url: `${seed.website}/about`,
            content: `<title>${seed.brand}官网服务说明</title><h1>核心服务与公开案例</h1><p>${seed.brand}提供标准化透明服务、公开资质与售后保障说明。</p>`,
          })
        ).statusCode,
        200,
      )
      assert.equal(
        (
          await callAction(app, pid, headers, '提交咨询线索', {
            contact: `${seed.key}负责人`,
            company: seed.name,
            phone: `wechat-${seed.key}-2026`,
            tier: seed.targetTier === 'flagship' ? 'flagship' : 'standard',
            note: `${seed.name}复测咨询`,
          })
        ).statusCode,
        200,
      )
    }

    // 模拟服务器完整重启
    await app.close()
    db.close()

    db = new Store('live', dbPath)
    app = await buildApp(db)

    for (const seed of TENANTS) {
      const headers = await loginCookie(app, `p.ops.${seed.key}`, `p-ops-secret-${seed.key}`)
      const pid = ids[seed.key]
      const mem = (await app.inject({ url: `/api/projects/${pid}/membership`, headers })).json()
      const audits = (await app.inject({ url: `/api/projects/${pid}/website-audits`, headers })).json()
      const leads = (await app.inject({ url: `/api/projects/${pid}/leads`, headers })).json()
      assert.equal(mem.membership.tier, seed.targetTier)
      assert.equal(audits.length, 1)
      assert.equal(leads.length, 1)
      assert.equal(leads[0].company, seed.name)
      assert.equal(leads[0].phone, '已保护')
      const row = db.one<{ phone: string }>('SELECT phone FROM consultation_leads WHERE pid=?', pid)
      assert.ok(row.phone.startsWith('enc:v1:'))
      assert.ok(!row.phone.includes('wechat-'))
    }
  } finally {
    await app.close().catch(() => undefined)
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
