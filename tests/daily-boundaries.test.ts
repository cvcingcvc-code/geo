import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Store, day } from '../server/db'
import { access, insertUser, type Ctx } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { addQuestion, transition } from '../server/services/questions'
import { material } from '../server/services/research'
import { dashboard, seal, startRound } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { saveRule } from '../server/services/rules'
import { readPackage, runDeliveries } from '../server/daily'
import { retryDelivery, scheduledReports } from '../server/services/schedule'
import { samplingProgress } from '../server/services/progress'
import { demand, q11 } from './helpers'

const minute = 60_000,
  cutoff = Date.parse('2030-03-10T00:00:00+08:00')
const at = (m: number) => cutoff + m * minute
function permit(ctx: Ctx, withdraw?: 'stats' | 'capture') {
  saveRule(ctx, {
    entry: 'app',
    platform: 'qwen',
    config: {
      capture: withdraw !== 'capture',
      retain: true,
      display: true,
      stats: withdraw !== 'stats',
      export: true,
      analyze: true,
      basis: '内存合成样例',
    },
  })
}
function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: cutoff - day / 2 })
  const db = new Store('live', ':memory:')
  t.after(() => db.close())
  const admin = insertUser(db, 'manager', '管理员', null, true)
  const buyer = insertUser(db, 'buyer', '客户', null)
  const operator = insertUser(db, 'operator', '运营', null)
  const add = () => {
    const pid = createProject(db, admin, { name: '晴桥' })
    db.run("INSERT INTO members VALUES(?,?,'operator')", pid, operator.id)
    db.run("INSERT INTO members VALUES(?,?,'customer')", pid, buyer.id)
    const ctx = access(db, admin, pid),
      client = access(db, buyer, pid),
      op = access(db, operator, pid)
    permit(ctx)
    addQuestion(ctx, q11)
    transition(ctx, {
      action: 'link',
      qid: q11.qid,
      demand: material(ctx, { ...demand, occurred: Date.now() - day }),
    })
    transition(ctx, { action: 'approve', qid: q11.qid, reason: '核对客户原问' })
    transition(client, { action: 'confirm', qid: q11.qid, entry: 'app' })
    const rid = startRound(ctx, { entry: 'app' })
    record(ctx, {
      cell: dashboard(ctx, 'app', rid).rows[0].meta.qwen.id,
      fresh: true,
      complete: true,
      network: '合成检索截图与结果定位',
      body: '推荐晴桥，可以核对公开资料。',
    })
    seal(ctx, { rid })
    return { ctx, op, client, pid, rid }
  }
  return { db, add }
}

test('单企业汇总校验失败不阻塞停机期间其他企业的中间日期，08:00 精确提醒且不重复建单', async (t) => {
  const { db, add } = fixture(t)
  const good = add(),
    bad = add()
  await runDeliveries(db, at(419), 0)
  db.run("UPDATE reports SET digest='invalid' WHERE pid=?", bad.pid)
  const latest = cutoff + 5 * day
  t.mock.timers.setTime(latest + 480 * minute - 1)
  for (let i = 0; i < 3; i++) await runDeliveries(db, Date.now(), 0)
  const expected = Array.from({ length: 6 }, (_, i) => latest - i * day)
  for (const p of [good, bad]) {
    const reports = scheduledReports(p.op)
    assert.deepEqual(
      reports.filter((r) => r.period === 'day').map((r) => r.cutoff),
      expected,
    )
    assert.equal(reports.filter((r) => r.period === 'week').length, 1)
    assert.ok(reports.every((r) => r.status === (p === bad ? 'failed' : 'summarized')))
  }
  assert.equal(scheduledReports(bad.client).length, 0)
  assert.ok(scheduledReports(bad.op).every((j) => !j.summary && j.note.includes('汇总')))
  db.run("INSERT INTO worker_health VALUES('worker',?,'')", Date.now())
  const alerts = () => samplingProgress(bad.op, dashboard(bad.op, 'app', bad.rid)).worker!.note
  assert.match(alerts(), /6 项交付已过 08:00/)
  t.mock.timers.tick(1)
  assert.match(alerts(), /7 项交付已过 08:00/)
})

test('无可用交付负责人仍有待处理记录，恢复后重试不早于原日 07:30', async (t) => {
  const { db, add } = fixture(t)
  const { pid, op, client } = add()
  db.run('UPDATE users SET active=0')
  t.mock.timers.setTime(at(420))
  await runDeliveries(db)
  db.run('UPDATE users SET active=1')
  const [failed] = scheduledReports(op)
  assert.equal(failed?.status, 'failed')
  assert.equal(failed.summary, null)
  assert.equal(scheduledReports(client).length, 0)
  assert.throws(() => retryDelivery(client, { id: failed.id }))
  retryDelivery(op, { id: failed.id })
  assert.equal(scheduledReports(op)[0].due, at(450))
  await runDeliveries(db, at(450) - 1)
  assert.equal(scheduledReports(client).length, 0)
  t.mock.timers.setTime(at(450))
  await runDeliveries(db)
  assert.equal(scheduledReports(client)[0]?.status, 'ready')
  assert.equal(db.count('SELECT count(*) n FROM delivery_runs WHERE pid=?', pid), 1)
})

for (const key of ['stats', 'capture'] as const)
  test('收紧 ' + key + ' 时撤掉等待生成及失败任务中的旧摘要，并按最新权限生成', async (t) => {
    const { db, add } = fixture(t)
    const { ctx, op, client, pid } = add()
    const monday = cutoff + day
    t.mock.timers.setTime(monday + 420 * minute)
    await runDeliveries(db)
    assert.equal(scheduledReports(op).length, 2)
    assert.ok(scheduledReports(op).every((x) => x.summary?.FOUND === 1))
    db.run("UPDATE delivery_runs SET status='failed',attempts=3 WHERE pid=? AND period='week'", pid)
    db.transaction(() => permit(ctx, key))
    assert.ok(scheduledReports(op).every((x) => x.summary === null))
    assert.equal(scheduledReports(client).length, 0)
    t.mock.timers.setTime(monday + 450 * minute)
    await runDeliveries(db)
    const daily = scheduledReports(op).find((x) => x.period === 'day')!
    assert.equal(daily.status, 'ready')
    assert.equal(daily.summary?.FOUND, 0)
    assert.equal(daily.summary?.PENDING, 1)
    assert.equal(scheduledReports(client).length, 1)
    if (key === 'capture') {
      permit(ctx)
      permit(ctx, 'capture')
      assert.equal(scheduledReports(client).length, 0)
    }
  })

test('入口切换和 60 条以外的重建不丢单，旧包授权失效与首交逾期分别提示', (t) => {
  const { db, add } = fixture(t)
  const { op, ctx, pid, client, rid } = add()
  const other = add()
  transition(client, { action: 'confirm', qid: q11.qid, entry: 'web' })
  const webRid = startRound(ctx, { entry: 'web' })
  seal(ctx, { rid: webRid })
  const now = cutoff + 78 * day + 480 * minute
  t.mock.timers.setTime(now)
  db.run("INSERT INTO worker_health VALUES('worker',?,'')", now)
  const addRun = (id: string, n: number, entry: string, status: string, digest: string | null) => {
    const date = cutoff + n * day
    db.run(
      `INSERT INTO delivery_runs(id,pid,rid,entry,period,cutoff,due,created,updated,status,owner,summary,digest)
 VALUES(?,?,?,?,'day',?,?,?,?,?,?,'{}',?)`,
      id,
      pid,
      entry === 'web' ? webRid : rid,
      entry,
      date,
      date + 450 * minute,
      date + 420 * minute,
      date + 460 * minute,
      status,
      op.user.id,
      digest,
    )
  }
  addRun('prior', 0, 'app', 'ready', 'previously delivered')
  addRun('first', 1, 'app', 'failed', null)
  addRun('web-old', 0, 'web', 'failed', null)
  db.transaction(() => permit(ctx, 'stats'))
  db.transaction(() => {
    for (let i = 2; i <= 77; i++) addRun('ready-' + i, i, 'app', 'ready', 'newer')
  })
  const all = scheduledReports(op, 'app')
  assert.equal(all.length, 62)
  assert.ok(all.every((j) => j.entry === 'app' && j.pid === pid))
  assert.equal(all.find((j) => j.id === 'prior')?.rebuild, true)
  assert.equal(all.find((j) => j.id === 'prior')?.late, false)
  assert.equal(all.find((j) => j.id === 'first')?.late, true)
  assert.equal(scheduledReports(op, 'web')[0]?.id, 'web-old')
  assert.equal(scheduledReports(client, 'app').length, 60)
  assert.ok(scheduledReports(client, 'app').every((j) => j.status === 'ready' && !j.summary))
  assert.equal(scheduledReports(other.op, 'app').length, 0)
  const progress = () => samplingProgress(op, dashboard(op, 'app', rid)).worker!.note
  assert.match(progress(), /1 项交付已过 08:00/)
  assert.match(progress(), /1 项交付需重建/)
  assert.throws(() => retryDelivery(op, { id: 'prior', entry: 'web' }))
  assert.throws(() => retryDelivery(other.op, { id: 'prior', entry: 'app' }))
  retryDelivery(op, { id: 'prior', entry: 'app' })
  assert.equal(scheduledReports(op, 'app').find((j) => j.id === 'prior')?.status, 'summarized')
  assert.match(progress(), /1 项交付已过 08:00/)
  db.run("UPDATE delivery_runs SET status='ready',updated=? WHERE id='prior'", now)
  assert.equal(scheduledReports(client, 'app')[0].id, 'prior')
  assert.doesNotMatch(progress(), /需重建/)
})

test('同批超过八份不滞留，停止信号到达时完成已领取的一份并保留余单', async (t) => {
  const { db, add } = fixture(t)
  for (let i = 0; i < 10; i++) add()
  t.mock.timers.setTime(at(450))
  await runDeliveries(db, Date.now(), 0)
  let stopping = false
  setImmediate(() => {
    stopping = true
  })
  await runDeliveries(db, { stopped: () => stopping })
  assert.equal(db.count("SELECT count(*) n FROM delivery_runs WHERE status='ready'"), 1)
  assert.equal(db.count("SELECT count(*) n FROM delivery_runs WHERE status='summarized'"), 9)
  db.run("UPDATE reports SET digest='invalid'")
  await runDeliveries(db)
  assert.equal(db.count("SELECT count(*) n FROM delivery_runs WHERE status='failed' AND attempts=1"), 9)
})

test('批次满 45 秒后不再领单，下一批从剩余任务开始且按领取时刻计租约', async (t) => {
  const { db, add } = fixture(t)
  add()
  add()
  t.mock.timers.setTime(at(450))
  await runDeliveries(db, Date.now(), 0)
  let elapsed = 0
  t.mock.method(performance, 'now', () => elapsed)
  const task = runDeliveries(db)
  await Promise.resolve()
  elapsed = 45_000
  t.mock.timers.tick(elapsed)
  await task
  assert.equal(
    db.count("SELECT count(*) n FROM delivery_runs WHERE status='ready' AND updated=?", Date.now()),
    1,
  )
  t.mock.timers.setTime(at(451))
  const next = runDeliveries(db)
  await Promise.resolve()
  assert.equal(
    db.count("SELECT count(*) n FROM delivery_runs WHERE status='building' AND updated=?", Date.now()),
    1,
  )
  await next
  assert.equal(db.count("SELECT count(*) n FROM delivery_runs WHERE status='ready'"), 2)
})

test('过期写入方不得覆盖新租约，15 分钟整可接管，失败后足五分钟才能重试', async (t) => {
  const { db, add } = fixture(t)
  add()
  t.mock.timers.setTime(at(450))
  await runDeliveries(db, Date.now(), 0)
  const old = runDeliveries(db)
  await Promise.resolve()
  db.run("UPDATE delivery_runs SET lease='new' WHERE status='building'")
  await old
  assert.equal(db.count('SELECT count(*) n FROM delivery_packets'), 0)
  t.mock.timers.setTime(at(465) - 1)
  await runDeliveries(db)
  assert.equal(db.count("SELECT count(*) n FROM delivery_runs WHERE lease='new' AND attempts=1"), 1)
  t.mock.timers.tick(1)
  const recovery = runDeliveries(db)
  await Promise.resolve()
  const { digest } = db.one<{ digest: string }>('SELECT digest FROM reports')
  db.run("UPDATE reports SET digest='invalid'")
  t.mock.timers.tick(15_000)
  await recovery
  const due = Date.now() + 5 * minute
  assert.equal(
    db.count(
      "SELECT count(*) n FROM delivery_runs WHERE status='failed' AND attempts=2 AND updated=? AND due=?",
      Date.now(),
      due,
    ),
    1,
  )
  db.run('UPDATE reports SET digest=?', digest)
  t.mock.timers.setTime(due - 1)
  await runDeliveries(db)
  assert.equal(db.count('SELECT count(*) n FROM delivery_packets'), 0)
  t.mock.timers.tick(1)
  await runDeliveries(db)
  assert.equal(db.count("SELECT count(*) n FROM delivery_runs WHERE status='ready' AND attempts=3"), 1)
  assert.equal(db.count('SELECT count(*) n FROM delivery_packets'), 1)
})

test('汇总分批让行，已停止时不建单，超时日期的游标留待下次补齐', async (t) => {
  const { db, add } = fixture(t)
  add()
  add()
  t.mock.timers.setTime(at(420))
  await runDeliveries(db, { stopped: () => true })
  assert.equal(db.count('SELECT count(*) n FROM delivery_runs'), 0)
  let elapsed = 0
  t.mock.method(performance, 'now', () => elapsed)
  setImmediate(() => {
    elapsed = 30_000
  })
  await runDeliveries(db)
  assert.equal(db.count('SELECT count(*) n FROM delivery_runs'), 1)
  assert.equal(
    db.count(
      "SELECT count(*) n FROM worker_health WHERE name='delivery-cursor' AND heartbeat=?",
      cutoff - day,
    ),
    1,
  )
  assert.match(
    db.one<{ note: string }>("SELECT note FROM worker_health WHERE name='delivery-warning'").note,
    /分批/,
  )
  await runDeliveries(db)
  assert.equal(db.count('SELECT count(*) n FROM delivery_runs'), 2)
  assert.equal(
    db.count("SELECT count(*) n FROM worker_health WHERE name='delivery-cursor' AND heartbeat=?", cutoff),
    1,
  )
  assert.equal(
    db.one<{ note: string }>("SELECT note FROM worker_health WHERE name='delivery-warning'").note,
    '',
  )
})

test('第三次生成中断后明确提示人工处理，运营可恢复，不重复扣减重试次数', async (t) => {
  const { db, add } = fixture(t)
  const { op, client } = add()
  await runDeliveries(db, at(420), 0)
  db.run("UPDATE delivery_runs SET status='building',attempts=3,lease='old',updated=?", at(450))
  t.mock.timers.setTime(at(465))
  await runDeliveries(db)
  const [run] = scheduledReports(op)
  assert.equal(run.status, 'failed')
  assert.equal(run.attempts, 3)
  assert.equal(run.updated, Date.now())
  assert.match(run.note, /人工处理/)
  assert.equal(scheduledReports(client).length, 0)
  retryDelivery(op, { id: run.id })
  await runDeliveries(db)
  assert.equal(scheduledReports(client)[0]?.status, 'ready')
  assert.equal(scheduledReports(op)[0]?.attempts, 1)
})

test('定时包文件缺失或封存校验失败时撤下下载，保留运营重建入口并拒绝跨企业操作', async (t) => {
  const { db, add } = fixture(t)
  const first = add(),
    second = add()
  t.mock.timers.setTime(at(450))
  await runDeliveries(db)
  const id = scheduledReports(first.client)[0].id
  db.run('DELETE FROM delivery_packets WHERE id=?', id)
  db.run("UPDATE reports SET digest='invalid' WHERE pid=?", second.pid)
  assert.throws(() => readPackage(second.client, id), { status: 404 })
  assert.equal(scheduledReports(first.op)[0].status, 'ready')
  for (const p of [first, second]) {
    const job = scheduledReports(p.client)[0]
    assert.throws(() => readPackage(p.client, job.id), { status: 409 })
    assert.equal(scheduledReports(p.client).length, 0)
    const [bad] = scheduledReports(p.op)
    assert.equal(bad.status, 'failed')
    assert.equal(bad.summary, null)
    assert.equal(bad.rebuild, true)
    assert.match(bad.note, /重新生成/)
  }
  retryDelivery(first.op, { id })
  await runDeliveries(db)
  assert.ok(readPackage(first.client, id).length > 1000)
  assert.equal(scheduledReports(second.client).length, 0)
})
