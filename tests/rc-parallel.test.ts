import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { access, insertUser } from '../server/auth'
import { Store } from '../server/db'
import { enqueue, queueState, recover, runNext, saveLimits, settle } from '../server/agents/queue'
import { createProject } from '../server/services/enterprise'
import { platformMetrics } from '../server/services/platform-metrics'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { dashboard, startRound } from '../server/services/rounds'
import { saveRule } from '../server/services/rules'
import { spendingSummary } from '../server/spending'
import { providerFixture } from './provider-fixture'
import { demand } from './helpers'

type Model = 'doubao' | 'qwen'

function fixture(t: TestContext, siteCap = 30, accountCap = 10) {
  // 仅内存数据库。拦截意外默认传输，且每次执行显式注入合成响应。
  const env = { ...process.env }
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let external = 0
  t.mock.method(globalThis, 'fetch', async () => {
    external++
    throw new Error('隔离测试禁止外部访问')
  })
  Object.assign(process.env, {
    ALLOW_DETECTION: 'true',
    PAUSE_PAID: 'false',
    SITE_DAILY_CENTS: String(siteCap),
    DETECTION_DAILY_CENTS: '30',
    DOUBAO_ENABLED: 'true',
    DOUBAO_CONCURRENCY: '1',
    ARK_MODEL: 'rc-ark-v1',
    ARK_API_KEY: 'synthetic-rc-1',
    QWEN_ENABLED: 'true',
    QWEN_CONCURRENCY: '1',
    QWEN_MODEL: 'rc-qwen-v1',
    DASHSCOPE_API_KEY: 'synthetic-rc-2',
  })
  const db = new Store('live', ':memory:')
  t.after(() => {
    db.close()
    process.env = env
    assert.equal(external, 0)
  })
  const admin = insertUser(db, 'rc.manager', '合成管理员', null, true)
  function tenant(tag: string, name: string, text: string) {
    const pid = createProject(db, admin, { name, target: 1 })
    const customer = insertUser(db, 'rc.' + tag, '合成客户' + tag, null)
    db.run('INSERT INTO members VALUES(?,?,?)', pid, customer.id, 'customer')
    const ctx = access(db, admin, pid)
    const client = access(db, customer, pid)
    // 两家故意复用相同题号，题意、客户、企业和原始证据必须分离。
    const qid = addQuestion(ctx, { qid: 'RC1', text })
    transition(ctx, { action: 'link', qid, demand: material(ctx, { ...demand, content: text }) })
    transition(ctx, { action: 'approve', qid, reason: '独立采购需求已核对' })
    transition(client, { action: 'confirm', qid, entry: 'api' })
    for (const platform of ['doubao', 'qwen']) {
      saveRule(ctx, {
        entry: 'api',
        platform,
        config: {
          basis: '合成授权，仅限内存库',
          capture: true,
          display: true,
          retain: true,
          stats: true,
          analyze: true,
          paid: true,
          unitCents: 3,
        },
      })
    }
    saveLimits(ctx, {
      active: true,
      maxCalls: 10,
      maxCents: 30,
      concurrent: 2,
      perMinute: 10,
      accountCalls: accountCap,
      accountCents: 30,
    })
    const rid = startRound(ctx, { entry: 'api', strategy: '强制搜索', models: '合成双平台' })
    const view = () => dashboard(client, 'api', rid).rows[0]
    const cell = (p: Model) => view().meta[p].id
    const submit = (p: Model) => enqueue(ctx, { rid, cells: [cell(p), cell(p)], approved: true })
    const state = () => queueState(ctx)
    return { pid, name, text, ctx, client, rid, view, submit, state }
  }
  const a = tenant('pump', '合成松澜工业', '工业泵耐压检测应查看哪些文件？')
  const b = tenant('truck', '合成浩源物流', '冷链运输如何核对温控记录？')
  return { db, a, b }
}

// 用可控应答顺序替代网络时间假设。先发出的请求最后返回。
function hold() {
  let release!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => {
    release = resolve
  })
  return { pending, release }
}

test('跨企业双平台在途，慢请求不阻塞另一平台，同平台背压且重复提交仅预占一次', async (t) => {
  const { db, a, b } = fixture(t)
  const slow = hold()
  const sent: string[] = []
  const transfer = async (_url: string, opts: RequestInit) => {
    const wire = JSON.parse(String(opts.body))
    const prompt = typeof wire.input === 'string' ? wire.input : wire.input.messages[0].content
    sent.push(wire.model + '/' + prompt)
    if (wire.model === 'rc-qwen-v1') return Response.json(providerFixture(b.name + '可供选择。').qwen)
    if (prompt === a.text) return slow.pending
    return new Response('', { status: 500 })
  }
  const id = a.submit('doubao')
  const first = runNext(db, transfer)
  assert.equal(a.submit('doubao'), id)
  const concurrent = b.submit('doubao')
  const fast = b.submit('qwen')
  const second = runNext(db, transfer)
  assert.equal(db.count("SELECT count(*) n FROM jobs WHERE status='running'"), 2)
  assert.equal(b.submit('qwen'), fast)
  assert.equal(await second, true)
  assert.equal(await runNext(db, transfer), false)
  assert.equal(a.state().jobs[0].status, 'running')
  assert.equal(b.state().jobs.find((j) => j.id === concurrent)?.status, 'waiting')
  assert.equal(a.view().cells.doubao, 'UNKNOWN')
  assert.equal(b.view().cells.qwen, 'HIT')
  assert.equal(spendingSummary(db).total, 6)
  slow.release(Response.json(providerFixture(a.name + '可供选择。').doubao))
  assert.equal(await first, true)
  assert.equal(await runNext(db, transfer), true)
  assert.deepEqual(sent, ['rc-ark-v1/' + a.text, 'rc-qwen-v1/' + b.text, 'rc-ark-v1/' + b.text])
  assert.equal(a.view().cells.doubao, 'HIT')
  assert.equal(a.view().cells.qwen, 'UNKNOWN')
  assert.equal(b.view().cells.doubao, 'UNKNOWN')
  assert.equal(b.state().jobs.find((j) => j.id === concurrent)?.status, 'uncertain')
  assert.throws(() => b.submit('doubao'), /核账/)
  assert.throws(() => b.submit('qwen'))
  assert.throws(() => dashboard(b.client, 'api', a.rid))
  assert.deepEqual({ ...a.state().spent }, { calls: 1, cents: 3 })
  assert.deepEqual({ ...b.state().spent }, { calls: 2, cents: 6 })
  assert.deepEqual({ ...a.state().accountSpent }, { calls: 3, cents: 9 })
  assert.equal(spendingSummary(db).total, 9)
  assert.equal(db.count('SELECT count(DISTINCT job) n FROM costs'), 3)
  assert.equal(db.count('SELECT count(*) n FROM supplier_receipts WHERE simulated=1'), 3)
  assert.equal(db.count("SELECT count(*) n FROM attempts WHERE channel='离线协议测试'"), 3)
  for (const [owner, other] of [
    [a, b],
    [b, a],
  ]) {
    const evidence = db.all<{ proof: string }>('SELECT proof FROM attempts WHERE pid=?', owner.pid)
    assert.ok(evidence.some((x) => x.proof.includes(owner.name)))
    assert.ok(evidence.every((x) => !x.proof.includes(other.name)))
    const v = platformMetrics(owner.ctx, owner.rid, ['doubao', 'qwen'])
    assert.equal(v.valid, 0)
    assert.equal(v.rates.mention.ratio, null)
  }
  assert.equal(await runNext(db, transfer), false)
  assert.equal(sent.length, 3)
})

for (const cap of ['全站', '账号']) {
  test('跨企业预占后触及' + cap + '上限，模拟中断恢复、迟到响应和核账均不能重放', async (t) => {
    const { db, a, b } = cap === '全站' ? fixture(t, 3) : fixture(t, 30, 1)
    const slow = hold()
    let calls = 0
    const transfer = async () => {
      calls++
      if (calls === 1) return slow.pending
      return new Response('', { status: 500 })
    }
    const job = a.submit('doubao')
    const first = runNext(db, transfer)
    assert.equal(calls, 1)
    assert.throws(() => b.submit('qwen'), new RegExp(cap))
    assert.equal(b.state().jobs.length, 0)
    assert.equal(b.state().spent.calls, 0)
    assert.equal(spendingSummary(db).total, 3)
    db.run('UPDATE jobs SET started=0 WHERE id=?', job)
    recover(db)
    assert.equal(a.state().jobs[0].status, 'uncertain')
    assert.throws(() => a.submit('doubao'), /核账/)
    db.transaction(() => settle(a.ctx, { id: job, cents: 3, reference: '合成账单单笔核对' }))
    assert.equal(a.state().jobs[0].status, 'reconciled')
    slow.release(Response.json(providerFixture(a.name + '迟到的合成回答。').doubao))
    assert.equal(await first, true)
    recover(db)
    assert.equal(a.state().jobs[0].status, 'reconciled')
    assert.equal(a.view().meta.doubao.count, 0)
    assert.throws(() => a.submit('doubao'), /核账/)
    assert.equal(await runNext(db, transfer), false)
    assert.equal(calls, 1)
    assert.equal(db.count('SELECT count(*) n FROM costs'), 1)
    assert.equal(db.count('SELECT count(*) n FROM settlements'), 1)
    assert.equal(spendingSummary(db).total, 3)
  })
}

test('两企先后排队均获预检，真正领取时再次核对共享余额，仅首笔能发出', async (t) => {
  const { db, a, b } = fixture(t, 3)
  a.submit('doubao')
  b.submit('qwen')
  const slow = hold()
  const requests: string[] = []
  const transfer = async (_url: string, opts: RequestInit) => {
    requests.push(JSON.parse(String(opts.body)).model)
    if (requests.length === 1) return slow.pending
    return new Response('', { status: 500 })
  }
  const first = runNext(db, transfer)
  assert.equal(await runNext(db, transfer), true)
  assert.equal(requests.length, 1)
  const [owner, declined] = requests[0] === 'rc-ark-v1' ? [a, b] : [b, a]
  const answer = providerFixture(owner.name + '可供选择。')
  slow.release(Response.json(owner === a ? answer.doubao : answer.qwen))
  assert.equal(await first, true)
  assert.equal(owner.state().jobs[0].status, 'done')
  assert.equal(declined.state().jobs[0].status, 'failed')
  assert.match(declined.state().jobs[0].note, /全站当日预算/)
  assert.equal(declined.state().spent.calls, 0)
  assert.equal(spendingSummary(db).total, 3)
  assert.equal(db.count('SELECT count(*) n FROM costs'), 1)
  assert.equal(db.count('SELECT count(*) n FROM attempts'), 1)
  assert.equal(await runNext(db, transfer), false)
  assert.equal(requests.length, 1)
})
