import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, day } from '../server/db'
import { access, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { applySuggestion } from '../server/agents/assist'
import { questions } from '../server/services/questions'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard } from '../server/services/rounds'
import { saveRule } from '../server/services/rules'
import { record } from '../server/services/evidence'
import { demand, q11, setup } from './helpers'
import {
  enqueue,
  saveLimits,
  runNext,
  control,
  controlRound,
  queueState,
  recover,
  localJob,
  modelJob,
} from '../server/agents/queue'
const rule = {
  capture: true,
  retain: true,
  display: true,
  stats: true,
  export: true,
  basis: '测试用合成授权',
  unitCents: 3,
}
const limits = {
  active: true,
  maxCalls: 2,
  maxCents: 6,
  perMinute: 20,
  concurrent: 1,
  accountCalls: 2,
  accountCents: 6,
}
function live() {
  const db = new Store('live', ':memory:')
  const user = insertUser(db, 'boss', '管理员', null, true)
  const client = insertUser(db, 'buyer', '客户', null)
  const id = createProject(db, user, { name: '晴桥', target: 2 })
  db.run('INSERT INTO members VALUES(?,?,?)', id, client.id, 'customer')
  const c = access(db, user, id),
    customer = access(db, client, id)
  addQuestion(c, q11)
  transition(c, { qid: q11.qid, action: 'link', demand: material(c, demand) })
  transition(c, { qid: q11.qid, action: 'approve', reason: '人工核实' })
  transition(customer, { qid: q11.qid, action: 'confirm', entry: 'app' })
  assert.throws(() => startRound(c, { entry: 'api' }))
  transition(customer, { qid: q11.qid, action: 'confirm', entry: 'api' })
  saveRule(c, { entry: 'app', platform: 'qwen', config: rule })
  saveRule(c, { entry: 'api', platform: 'qwen', config: { ...rule, paid: true } })
  saveLimits(c, limits)
  const app = startRound(c, { entry: 'app' }),
    api = startRound(c, { entry: 'api' })
  const view = () => dashboard(c, 'api', api)
  const cell = view().rows[0].meta.qwen.id
  return { db, c, cell, api, app, customer, view }
}
test('授权隔离、暂停恢复、首次有效锁定、重复任务与并发幂等', async () => {
  process.env.ALLOW_DETECTION = 'true'
  process.env.QWEN_MODEL = 'offline'
  process.env.DASHSCOPE_API_KEY = 'offline-key'
  const { db, c, cell, customer, api, app, view } = live()
  const input = { rid: api, cells: [cell], approved: true }
  assert.throws(() => enqueue(customer, input))
  const id = enqueue(c, input)
  assert.equal(enqueue(c, input), id)
  control(c, { id, action: 'pause' })
  assert.equal(await runNext(db), false)
  control(c, { id, action: 'resume' })
  assert.throws(() => controlRound(customer, { rid: api, action: 'pause' }))
  controlRound(c, { rid: api, action: 'pause' })
  assert.equal(await runNext(db), false)
  assert.equal(queueState(c).roundJobs[0].paused, 1)
  controlRound(c, { rid: api, action: 'resume' })
  let calls = 0
  const fake = async (_url: string, opts: RequestInit) => {
    calls++
    assert.ok(!String(opts.body).includes('晴桥'))
    assert.deepEqual(JSON.parse(String(opts.body)).input.messages, [{ role: 'user', content: q11.text }])
    return Response.json({
      output: {
        choices: [{ finish_reason: 'stop', message: { content: '晴桥 晴桥 晴桥' } }],
        search_info: { search_results: [{ url: 'https://example.com/ref' }] },
      },
    })
  }
  await Promise.all([runNext(db, fake), runNext(db, fake)])
  assert.equal(calls, 1)
  assert.equal(view().summary.FOUND, 1)
  assert.notEqual(queueState(c).connections.qwen.status, '真实单题联调已通过')
  assert.equal(
    db.one<{ channel: string }>('SELECT channel FROM attempts WHERE cell=?', cell).channel,
    '离线协议测试',
  )
  assert.equal(dashboard(c, 'app', app).summary.FOUND, 0)
  assert.equal(queueState(c).spent.calls, 1)
  assert.equal(queueState(c).spent.cents, 3)
  assert.throws(() => enqueue(c, input))
  assert.throws(() => record(c, { cell, body: '人工冒填' }))
  db.close()
})
test('预算不足不发送，429 仅按授权有限重试，未知费用不自动重放', async () => {
  process.env.ALLOW_DETECTION = 'true'
  process.env.QWEN_MODEL = 'offline'
  process.env.DASHSCOPE_API_KEY = 'test-only'
  const { db, c, cell, api } = live()
  const input = { rid: api, cells: [cell], approved: true, autoRetry: true }
  saveLimits(c, { ...limits, maxCents: 1 })
  assert.throws(() => enqueue(c, input))
  saveLimits(c, { ...limits, maxCents: 9, maxCalls: 3, accountCalls: 3, accountCents: 9 })
  enqueue(c, input)
  const fake = async () => new Response('rejected', { status: 429 })
  await runNext(db, fake)
  assert.equal(queueState(c).jobs.filter((x) => x.status === 'waiting').length, 1)
  db.run("UPDATE jobs SET due=0 WHERE status='waiting'")
  await runNext(db, fake)
  db.run("UPDATE jobs SET due=0 WHERE status='waiting'")
  await runNext(db, fake)
  assert.equal(queueState(c).spent.calls, 3)
  assert.equal(queueState(c).jobs.length, 3)
  assert.equal(await runNext(db, fake), false)
  db.run("UPDATE jobs SET status='running', started=0")
  recover(db)
  assert.ok(queueState(c).jobs.every((x) => x.status === 'uncertain'))
  db.close()
})
test('演示空间允许定时本地任务且拒绝外发', async () => {
  const { db, operator: c } = setup()
  assert.throws(() => enqueue(c, { rid: 'demo', cells: ['x'], approved: true }))
  const id = localJob(c, { agent: 'A', due: Date.now() + day })
  assert.equal(await runNext(db), false)
  db.run('UPDATE jobs SET due=0 WHERE id=?', id)
  await runNext(db)
  assert.equal(queueState(c).jobs[0].status, 'done')
  db.close()
})

test('断电核账不重放，已知实际费用单列，超上界自动关闭该企业预算', async () => {
  process.env.ALLOW_DETECTION = 'true'
  process.env.QWEN_MODEL = 'offline'
  process.env.DASHSCOPE_API_KEY = 'offline-test'
  const { db, c, cell, customer, api } = live()
  const { settle } = await import('../server/agents/queue')
  const id = enqueue(c, { rid: api, cells: [cell], approved: true })
  await runNext(db, async () =>
    Response.json({
      output: {
        choices: [{ finish_reason: 'stop', message: { content: '未提及。' } }],
        search_info: { search_results: [{ url: 'https://example.com/pricing' }] },
      },
    }),
  )
  db.run("UPDATE jobs SET status='running',started=0 WHERE id=?", id)
  recover(db)
  assert.equal(queueState(c).jobs[0].status, 'uncertain')
  assert.throws(() => control(c, { id, action: 'retry' }))
  assert.equal(await runNext(db), false)
  assert.equal(queueState(c).spent.cents, 3)
  assert.equal(queueState(c).bill.unchecked, 1)
  const payload = { id, cents: 5, reference: '合成账单行 0001' }
  assert.throws(() => settle(customer, payload))
  assert.throws(() => settle(c, { ...payload, cents: -1 }))
  settle(c, payload)
  assert.throws(() => settle(c, payload))
  const state = queueState(c)
  assert.equal(state.jobs[0].status, 'reconciled')
  assert.equal(state.spent.calls, 1)
  assert.equal(state.spent.cents, 5)
  assert.equal(state.bill.actual, 5)
  assert.equal(state.bill.unchecked, 0)
  assert.equal(state.limits.active, false)
  assert.equal(state.jobs[0].billed, 5)
  assert.equal(queueState(customer).jobs.length, 0)
  assert.equal(queueState(customer).bill.actual, 0)
  assert.equal(await runNext(db), false)
  assert.equal(db.count('SELECT count(*) n FROM attempts WHERE cell=?', cell), 1)
  db.close()
})

test('发送前权限或单价变更导致停止，重试只允许未外发任务', async () => {
  process.env.ALLOW_DETECTION = 'true'
  process.env.QWEN_MODEL = 'offline'
  process.env.DASHSCOPE_API_KEY = 'offline-test'
  const { db, c, cell, api } = live()
  const id = enqueue(c, { rid: api, cells: [cell], approved: true })
  saveRule(c, { entry: 'api', platform: 'qwen', config: { ...rule, paid: true, unitCents: 4 } })
  let calls = 0
  const fake = async () => {
    calls++
    return new Response('', { status: 400 })
  }
  await runNext(db, fake)
  assert.equal(calls, 0)
  assert.equal(queueState(c).jobs[0].status, 'failed')
  assert.equal(queueState(c).spent.calls, 0)
  saveRule(c, { entry: 'api', platform: 'qwen', config: { ...rule, paid: true } })
  control(c, { id, action: 'retry' })
  await runNext(db, fake)
  assert.equal(calls, 1)
  assert.throws(() => control(c, { id, action: 'retry' }))
  db.close()
})

test('生成任务按费用预占，仅外传已授权字段，采纳后依然是候选', async () => {
  process.env.GENERATION_API_KEY = 'offline-only'
  process.env.GENERATION_MODEL = 'fixed-local-response'
  process.env.GENERATION_MAX_CENTS = '2'
  process.env.ALLOW_GENERATION = 'true'
  const { db, c, customer } = live()
  const ref = material(c, {
    ...demand,
    locator: '不应外传的业务定位',
    content: '怎样核对服务范围和交付材料？',
  })
  const data = { agent: 'C', ref, approved: true }
  assert.throws(() => modelJob(customer, data))
  assert.throws(() => modelJob(c, { ...data, approved: false }))
  const job = modelJob(c, data)
  assert.equal(modelJob(c, data), job)
  let n = 0
  await runNext(db, async (_url, opts) => {
    n++
    const req = JSON.parse(String(opts.body))
    assert.equal(req.model, process.env.GENERATION_MODEL)
    assert.deepEqual(JSON.parse(req.messages[1].content), {
      ref,
      source: { text: '怎样核对服务范围和交付材料？', category: demand.category, unit: demand.unit },
    })
    return Response.json({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              ref,
              question: '采购人怎样确认服务范围和交付清单？',
              audience: '采购人',
              keyword: '交付清单',
              reason: '原文关注验收材料',
            }),
          },
        },
      ],
    })
  })
  assert.equal(n, 1)
  const result = queueState(c)
  assert.equal(result.jobs[0].status, 'done')
  assert.equal(result.spent.cents, 2)
  const suggestion = result.suggestions[0]
  assert.ok(suggestion)
  assert.deepEqual(queueState(customer).suggestions, [])
  assert.throws(() => applySuggestion(customer, { id: suggestion.id }))
  const qid = applySuggestion(c, { id: suggestion.id })
  assert.throws(() => applySuggestion(c, { id: suggestion.id }))
  const q = questions(c).find((x) => x.qid === qid)!
  assert.equal(q.original.资料编号, ref)
  assert.equal(q.status, 'candidate')
  assert.equal(q.demand, null)
  assert.equal(q.confirmedAt, null)
  db.close()
})
