import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../server/db'
import { access, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { saveRule } from '../server/services/rules'
import { startRound, dashboard } from '../server/services/rounds'
import { controlRound, enqueue, queueState, recover, runNext, saveLimits } from '../server/agents/queue'
import { platforms, type Platform } from '../shared/coverage'
import { scenarios } from '../server/demo-questions'
import { sample } from '../server/fixtures'
import { samplingProgress } from '../server/services/progress'
import { providerFixture } from './provider-fixture'
import { demand } from './helpers'

test('150 个签认问题 × 四平台，经队列调度 600 格，按独立问题统计且不触达真实接口', async (t) => {
  const db = new Store('live', ':memory:')
  const env = {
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
  const saved = Object.keys(env).map((k) => [k, process.env[k]] as const)
  Object.assign(process.env, env)
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('测试禁止联网')
  })
  try {
    const user = insertUser(db, 'boss', '管理员', null, true)
    const buyer = insertUser(db, 'buyer', '客户', null)
    const pid = createProject(db, user, { name: '晴桥', brand: '晴桥', target: 150 })
    db.run('INSERT INTO members VALUES(?,?,?)', pid, buyer.id, 'customer')
    const ctx = access(db, user, pid),
      customer = access(db, buyer, pid)
    const all: string[] = []
    db.transaction(() => {
      for (const [topic, list] of scenarios)
        for (const text of list) {
          const qid = 'S' + String(all.push(text)).padStart(3, '0')
          addQuestion(ctx, { qid, text, topic, kind: '知识题', intent: topic })
          transition(ctx, {
            qid,
            action: 'link',
            demand: material(ctx, { ...demand, content: text, locator: '合成样本 / ' + qid }),
          })
          transition(ctx, { qid, action: 'approve', reason: '已按独立意图复核' })
          transition(customer, { qid, action: 'confirm', entry: 'api' })
        }
      for (const platform of platforms)
        saveRule(ctx, {
          entry: 'api',
          platform,
          config: {
            capture: true,
            retain: true,
            display: true,
            stats: true,
            export: true,
            basis: '合成测试，无真实授权',
            paid: true,
            unitCents: 1,
          },
        })
      saveLimits(ctx, {
        active: true,
        maxCalls: 600,
        maxCents: 600,
        accountCalls: 600,
        accountCents: 600,
        perMinute: 600,
        concurrent: 4,
      })
    })
    const rid = startRound(ctx, { entry: 'api' })
    const view = () => dashboard(ctx, 'api', rid)
    const cells = view().rows.flatMap((row) => platforms.map((p) => row.meta[p].id))
    assert.equal(cells.length, 600)
    db.transaction(() => enqueue(ctx, { rid, cells, approved: true }))
    controlRound(ctx, { rid, action: 'pause' })
    assert.equal(queueState(ctx).roundJobs[0].paused, 600)
    assert.equal(samplingProgress(ctx, view()).paused, 600)
    const truth = sample(false)
    const calls = new Set<string>()
    const fake = async (url: string, opts: RequestInit) => {
      const p: Platform = url.includes('tencentcloud')
        ? 'yuanbao'
        : url.includes('volces')
          ? 'doubao'
          : url.includes('deepseek')
            ? 'deepseek'
            : 'qwen'
      const i = all.findIndex((q) => String(opts.body).includes(JSON.stringify(q)))
      if (i < 0) throw new Error('未知原问')
      calls.add(p + i)
      const result = truth[i][p]
      if (result === 'UNKNOWN') return new Response('暂不可用', { status: 503 })
      return Response.json(
        providerFixture(
          result === 'HIT' ? '示例服务商包括晴桥。' : '可根据服务范围、报价与履约证明综合考察。',
        )[p],
      )
    }
    assert.equal(await runNext(db, fake), false)
    controlRound(ctx, { rid, action: 'resume' })
    db.run("UPDATE jobs SET status='running',started=0 WHERE id IN(SELECT id FROM jobs LIMIT 7)")
    recover(db)
    assert.equal(queueState(ctx).roundJobs[0].waiting, 600)
    for (let i = 0; i < 150; i++) await Promise.all(Array.from({ length: 4 }, () => runNext(db, fake)))
    const q = queueState(ctx)
    assert.equal(q.counts.active, 0)
    assert.equal(calls.size, 600)
    assert.equal(q.spent.calls, 600)
    const matrix = view()
    const progress = samplingProgress(ctx, matrix)
    assert.equal(samplingProgress(customer, matrix).expense, null)
    assert.deepEqual(
      [
        progress.complete,
        progress.failed,
        progress.remaining,
        progress.expense?.unchecked,
        progress.stats.yuanbao.valid,
      ],
      [600, 20, 0, 600, 130],
    )
    const s = matrix.summary
    assert.deepEqual(
      [s.total, s.FOUND, s.NOT_FOUND, s.PENDING, s.valid, s.planned],
      [150, 68, 62, 20, 580, 600],
    )
    assert.equal(db.count("SELECT count(*) n FROM jobs WHERE status='failed'"), 20)
    assert.equal(db.count("SELECT count(*) n FROM attempts WHERE channel='官方直连'"), 0)
    assert.equal(dashboard(customer, 'app').summary.FOUND, 0)
    assert.equal(network.mock.callCount(), 0)
  } finally {
    db.close()
    for (const [k, v] of saved)
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
  }
})
