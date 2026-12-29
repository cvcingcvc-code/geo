import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, day } from '../server/db'
import { access, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { saveRule } from '../server/services/rules'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard } from '../server/services/rounds'
import {
  enqueue,
  controlRound,
  control,
  runNext,
  queueState,
  recover,
  settle,
  saveLimits,
} from '../server/agents/queue'
import { demand, q11 } from './helpers'
import { providerFixture } from './provider-fixture'

const limits = {
  active: true,
  maxCalls: 4,
  maxCents: 12,
  perMinute: 30,
  concurrent: 1,
  accountCalls: 4,
  accountCents: 12,
}
const fakeAnswer = async () => Response.json(providerFixture('可查看晴桥的公开说明。').qwen)
function fixture() {
  // 使用隔离的内存库和固定响应，所有调用均注入本地传输函数。
  process.env.ALLOW_DETECTION = 'true'
  process.env.QWEN_MODEL = 'synthetic-only'
  process.env.DASHSCOPE_API_KEY = 'mock-only'
  const db = new Store('live', ':memory:')
  const manager = insertUser(db, 'operator.alpha', '演练运营', null, true)
  const owner = insertUser(db, 'customer.alpha', '演练客户', null)
  const pid = createProject(db, manager, { name: '晴桥', target: 2 })
  db.run('INSERT INTO members VALUES(?,?,?)', pid, owner.id, 'customer')
  const ctx = access(db, manager, pid),
    customer = access(db, owner, pid)
  saveRule(ctx, {
    entry: 'api',
    platform: 'qwen',
    config: {
      capture: true,
      retain: true,
      display: true,
      stats: true,
      export: true,
      paid: true,
      basis: '仅用于内存测试',
      unitCents: 3,
    },
  })
  saveLimits(ctx, limits)
  for (const [qid, text] of [
    ['J1', q11.text],
    ['J2', '课程结束后如何验收成品？'],
  ]) {
    addQuestion(ctx, { ...q11, qid, text })
    transition(ctx, {
      qid,
      action: 'link',
      demand: material(ctx, { ...demand, content: text, locator: '独立合成问题 ' + qid }),
    })
    transition(ctx, { qid, action: 'approve', reason: '验收和计费需求不同' })
    transition(customer, { qid, action: 'confirm', entry: 'api' })
  }
  const rid = startRound(ctx, { entry: 'api', retries: 1 })
  const cells = dashboard(ctx, 'api', rid).rows.map((row) => row.meta.qwen.id)
  const input = { rid, cells, approved: true, autoRetry: true }
  return { ctx, db, cells, rid, input }
}

for (const action of ['pause', 'cancel', 'resume'] as const) {
  test('限流响应返回前控制整轮，后续重试遵循 ' + action, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    const { db, ctx, rid, input } = fixture()
    t.after(() => db.close())
    enqueue(ctx, input)
    let controlled = false
    await runNext(db, async () => {
      db.transaction(() => {
        controlRound(ctx, { rid, action: action === 'resume' ? 'pause' : action })
        if (action === 'resume') controlRound(ctx, { rid, action: 'resume' })
      })
      controlled = true
      return new Response('rate limit', { status: 429 })
    })
    assert.ok(controlled)
    const state = queueState(ctx)
    assert.equal(state.spent.calls, 1)
    assert.equal(state.jobs.filter((j) => j.status === 'failed').length, 1)
    if (action === 'cancel') assert.equal(state.jobs.length, 2)
    else {
      assert.equal(state.jobs.length, 3)
      assert.equal(
        state.jobs.filter((j) => j.status === (action === 'pause' ? 'paused' : 'waiting')).length,
        2,
      )
    }
    t.mock.timers.tick(31000)
    if (action !== 'resume') assert.equal(await runNext(db, fakeAnswer), false)
    if (action === 'cancel') return
    if (action === 'pause') controlRound(ctx, { rid, action: 'resume' })
    assert.equal(await runNext(db, fakeAnswer), true)
    assert.equal(await runNext(db, fakeAnswer), true)
    assert.equal(await runNext(db, fakeAnswer), false)
    assert.equal(queueState(ctx).spent.calls, 3)
    assert.equal(queueState(ctx).jobs.filter((j) => j.status === 'done').length, 2)
  })
}

test('重复排队不二次预占，暂停不可擅自解除，发送前失败经重新授权后能真正排队', async (t) => {
  const { db, ctx, cells, input } = fixture()
  t.after(() => db.close())
  const one = { ...input, cells: [cells[0]], autoRetry: false }
  const id = enqueue(ctx, one)
  assert.equal(enqueue(ctx, one), id)
  control(ctx, { id, action: 'pause' })
  assert.throws(() => enqueue(ctx, one), /暂停/)
  control(ctx, { id, action: 'resume' })
  saveLimits(ctx, { ...limits, active: false })
  let calls = 0
  const fake = async () => {
    calls++
    return fakeAnswer()
  }
  await runNext(db, fake)
  assert.equal(calls, 0)
  assert.equal(queueState(ctx).jobs[0].status, 'failed')
  saveLimits(ctx, { ...limits, maxCalls: 1, accountCalls: 1 })
  assert.equal(enqueue(ctx, one), id)
  assert.equal(queueState(ctx).jobs[0].status, 'waiting')
  let duplicate = ''
  await runNext(db, async () => {
    duplicate = enqueue(ctx, one)
    return fake()
  })
  assert.equal(duplicate, id)
  assert.equal(calls, 1)
  assert.equal(queueState(ctx).spent.calls, 1)
  assert.equal(queueState(ctx).jobs[0].status, 'done')
})

test('已核账的中断请求不会因旧响应或再次提交恢复外发', async (t) => {
  const { db, ctx, cells, input } = fixture()
  t.after(() => db.close())
  const one = { ...input, cells: [cells[0]] }
  const id = enqueue(ctx, one)
  let recovered = false
  await runNext(db, async () => {
    db.run('UPDATE jobs SET started=0 WHERE id=?', id)
    recover(db)
    assert.throws(() => enqueue(ctx, one), /核账/)
    settle(ctx, { id, cents: 3, reference: '演练账单 001' })
    recovered = true
    return new Response('late', { status: 429 })
  })
  assert.equal(recovered, true)
  assert.equal(queueState(ctx).jobs[0].status, 'reconciled')
  assert.throws(() => enqueue(ctx, one), /补测|核账/)
  assert.equal(await runNext(db, fakeAnswer), false)
  assert.equal(db.count('SELECT count(*) n FROM attempts'), 0)
  assert.equal(db.count('SELECT count(*) n FROM costs'), 1)
})

test('今日额度耗尽仍可预约次日，出队时再次核对当天预算', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { db, ctx, cells, input } = fixture()
  t.after(() => db.close())
  saveLimits(ctx, { ...limits, maxCalls: 1, accountCalls: 1 })
  const first = { ...input, cells: [cells[0]], autoRetry: false }
  const second = { ...input, cells: [cells[1]], autoRetry: false }
  enqueue(ctx, first)
  await runNext(db, fakeAnswer)
  assert.throws(() => enqueue(ctx, second), /上限/)
  const future = { ...second, due: Date.now() + day }
  const id = enqueue(ctx, future)
  assert.equal(enqueue(ctx, future), id)
  assert.throws(() => enqueue(ctx, { ...future, due: future.due + day }), /预约|时间/)
  assert.equal(await runNext(db, fakeAnswer), false)
  t.mock.timers.tick(day)
  assert.equal(queueState(ctx).spent.calls, 0)
  saveLimits(ctx, { ...limits, maxCalls: 0 })
  await runNext(db, fakeAnswer)
  assert.equal(queueState(ctx).jobs.find((x) => x.id === id)?.status, 'failed')
  assert.equal(queueState(ctx).spent.calls, 0)
})

test('RC07 服务端异常无自动重放，核账前不能另行提交，切换型号后不沿用旧结果', async () => {
  for (const status of [500, 502, 503, 504]) {
    const { db, ctx, cells, input } = fixture()
    try {
      const request = { ...input, cells: [cells[0]] }
      enqueue(ctx, request)
      let calls = 0
      await runNext(db, async () => {
        calls++
        return new Response('', { status })
      })
      assert.equal(calls, 1)
      assert.equal(queueState(ctx).bill.unchecked, 1)
      assert.equal(queueState(ctx).connections.qwen.status, '受限或失败')
      assert.throws(() => enqueue(ctx, request), /核账/)
      assert.equal(await runNext(db, fakeAnswer), false)
      assert.equal(db.count('SELECT count(*) n FROM costs'), 1)
      process.env.QWEN_MODEL = 'synthetic-switched'
      assert.equal(queueState(ctx).connections.qwen.lastOutcome, null)
      assert.equal(queueState(ctx).connections.qwen.lastChecked, null)
    } finally {
      db.close()
    }
  }
})

test('RC08 生成型号误填另一通道凭据时关闭生成、不回传凭据', () => {
  const env = { ...process.env }
  const { db, ctx } = fixture()
  try {
    Object.assign(process.env, {
      ALLOW_GENERATION: 'true',
      GENERATION_MODEL: process.env.DASHSCOPE_API_KEY,
      GENERATION_API_KEY: 'synthetic-generation-only',
      GENERATION_MAX_CENTS: '1',
    })
    assert.equal(queueState(ctx).generation, false)
    assert.equal(queueState(ctx).model, '')
  } finally {
    process.env = env
    db.close()
  }
})

test('内存库付费检测无注入传输时在预占前停止', async () => {
  const { db, ctx, cells, input } = fixture()
  try {
    enqueue(ctx, { ...input, cells: [cells[0]] })
    const original = globalThis.fetch
    let calls = 0
    try {
      globalThis.fetch = async () => {
        calls++
        throw new Error('禁止外部调用')
      }
      await runNext(db)
    } finally {
      globalThis.fetch = original
    }
    assert.equal(calls, 0)
    assert.equal(queueState(ctx).spent.calls, 0)
    assert.match(queueState(ctx).jobs[0].note, /内存测试库/)
  } finally {
    db.close()
  }
})
