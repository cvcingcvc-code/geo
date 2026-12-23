import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import initSqlJs from 'sql.js'
import { Store as PortableStore } from '../netlify-demo/database'
import type { Ctx } from '../server/auth'
import { day, Problem } from '../server/db'
import { expenses } from '../server/services/expenses'
import { expenseCSV } from '../shared/expenses'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard } from '../server/services/rounds'
import { setup, demand, q11 } from './helpers'

const today = Date.parse('2030-01-09T00:00:00+08:00')
const now = today + 30 * 60 * 1000
function charge(
  ctx: Ctx,
  n: number,
  created: number,
  cents: number,
  actual?: number,
  cell?: string,
  kind = cell ? 'detection' : 'generation',
) {
  const { db, pid, user } = ctx
  const id = 'private-job-' + n
  db.run(
    'INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    pid,
    'D',
    kind,
    id,
    user.id,
    cell ?? null,
    'private-prompt',
    'done',
    created,
    1,
    'private-token',
    created,
    created,
    created,
  )
  db.run(
    'INSERT INTO costs VALUES(?,?,?,?,?,?,?)',
    'private-cost-' + n,
    pid,
    user.id,
    id,
    cents,
    created,
    actual === undefined ? 'attempted' : 'settled',
  )
  if (actual !== undefined)
    db.run(
      'INSERT INTO settlements VALUES(?,?,?,?,?,?)',
      id,
      pid,
      actual,
      'private-reference',
      user.id,
      now,
    )
}

test('仅运营及管理员可查看本企业成本，金额和服务名称以外不暴露敏感信息', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now })
  const { db, operator, client, reviewer, admin, other } = setup()
  t.after(() => db.close())
  addQuestion(operator, q11)
  transition(operator, {
    qid: q11.qid,
    action: 'link',
    demand: material(operator, { ...demand, occurred: now - day }),
  })
  transition(operator, { qid: q11.qid, action: 'approve', reason: '已确认' })
  transition(client, { qid: q11.qid, action: 'confirm', entry: 'demo' })
  const rid = startRound(operator, { entry: 'demo' })
  const cell = dashboard(operator, 'demo', rid).rows[0].meta.qwen.id
  charge(operator, 1, today, 10, 0, cell)
  charge(operator, 2, today + 1, 11, 15, cell)
  charge(operator, 3, today + 2, 17)
  charge(operator, 4, today + 3, 10, 5, undefined, 'private-model')
  charge(other, 5, today, 9500, 5000, cell)
  for (const denied of [reviewer, client])
    assert.throws(
      () => expenses(denied, '7'),
      (e: unknown) => e instanceof Problem && e.status === 403,
    )
  const result = expenses(operator, '1')
  assert.deepEqual(result, expenses(admin, '1'))
  assert.deepEqual(result.summary, {
    calls: 4,
    settled: 3,
    pending: 1,
    actualCents: 20,
    pendingCents: 17,
    overruns: 1,
  })
  assert.equal(result.byChannel.find((x) => x.channel === 'qwen')?.actualCents, 15)
  assert.equal(expenses(other, '1').rows[0].channel, 'unknown')
  const csv = expenseCSV(result.rows)
  for (const value of [JSON.stringify(result), csv])
    for (const hidden of ['private-', operator.pid, operator.user.id, '5000', '9500', cell])
      assert.equal(value.includes(hidden), false, hidden)
  assert.match(csv, /千问/)
  assert.match(csv, /2030-01-09 00:00:00/)
  assert.match(csv, /"0.00"/)
  assert.match(csv, /"0.17",""/)
  assert.match(csv, /"0.11","0.15"/)
  const pending = expenses(operator, '1', { state: 'pending', channel: 'generation' })
  assert.equal(pending.matched, 1)
  assert.equal(pending.rows[0].actualCents, null)
  assert.equal(pending.rows[0].settledAt, null)
  const paid = expenses(operator, '1', { state: 'settled', channel: 'qwen' })
  assert.equal(paid.matched, 2)
  assert.equal(paid.rows[0].roundNo, 1)
  assert.equal(expenses(operator, '1', { state: 'overrun' }).matched, 1)
  db.run('UPDATE settlements SET pid=? WHERE job=?', other.pid, 'private-job-2')
  assert.equal(expenses(operator, '1').summary.actualCents, 5)
  assert.equal(expenses(other, '1').summary.calls, 1)
})

test('费用按北京自然日预占时刻归属，三档窗口含今日，跨日核账不挪动归属', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now })
  const { db, operator } = setup()
  t.after(() => db.close())
  assert.equal(expenses(operator, '30').summary.calls, 0)
  for (const [i, created] of [
    today,
    now,
    now + 1,
    today - 1,
    today - 6 * day,
    today - 6 * day - 1,
    today - 29 * day,
    today - 29 * day - 1,
  ].entries())
    charge(operator, i, created, 10, i)
  const one = expenses(operator, '1'),
    seven = expenses(operator, '7'),
    thirty = expenses(operator, '30')
  assert.equal(one.summary.calls, 2)
  assert.equal(one.summary.actualCents, 1)
  assert.equal(seven.summary.calls, 4)
  assert.equal(seven.summary.actualCents, 8)
  assert.equal(thirty.summary.calls, 6)
  assert.equal(thirty.summary.actualCents, 19)
  assert.equal(thirty.byDay.at(-1)?.date, '2029-12-11')
  assert.equal(thirty.byDay[0].calls, 2)
  assert.equal(expenses(operator, '30', { date: '2030-01-08' }).matched, 1)
  assert.equal(expenses(operator, '30', { date: '2029-12-12' }).rows.length, 0)
})

test('历史按全量聚合，不受队列 500 条限制，翻页期间新增账单与核账不会错页', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now })
  const { db, operator } = setup()
  t.after(() => db.close())
  db.transaction(() => {
    for (let i = 1; i <= 1057; i++) charge(operator, i, today, i)
  })
  const a = expenses(operator, '30', { state: 'pending' })
  assert.equal(a.matched, 1057)
  assert.equal(a.rows.length, 1000)
  assert.equal(a.summary.pendingCents, (1057 * 1058) / 2)
  assert.ok(a.nextCursor)
  t.mock.timers.tick(1)
  charge(operator, 1100, now + 1, 1200)
  db.run(
    'INSERT INTO settlements VALUES(?,?,?,?,?,?)',
    'private-job-1',
    operator.pid,
    1,
    'private-ref',
    operator.user.id,
    now + 1,
  )
  const b = expenses(operator, '30', { state: 'pending', cursor: a.nextCursor })
  assert.equal(b.rows.length, 57)
  assert.equal(b.nextCursor, null)
  assert.equal(b.matched, 1057)
  assert.equal(new Set([...a.rows, ...b.rows].map((r) => r.reservedCents)).size, 1057)
  assert.equal(expenses(operator, '30').summary.calls, 1058)
  assert.equal(
    expenses(operator, '30', { cursor: a.firstCursor, limit: '25', state: 'pending' }).rows.length,
    25,
  )
  assert.throws(() => expenses(operator, '1', { cursor: a.nextCursor! }))
  assert.throws(() => expenses(operator, '30', { state: 'settled', cursor: a.nextCursor! }))
  t.mock.timers.tick(16 * 60 * 1000)
  assert.throws(() => expenses(operator, '30', { state: 'pending', cursor: a.nextCursor! }))
})

test('严格限定窗口、分页、游标和允许的筛选字段', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now })
  const { db, operator } = setup()
  t.after(() => db.close())
  for (const w of ['01', '0', '2', '-1', '31', 'all', '7.0']) assert.throws(() => expenses(operator, w))
  const invalid: Record<string, string>[] = [
    { limit: '0' },
    { limit: '1.5' },
    { limit: '1001' },
    { limit: '0003' },
    { cursor: '-4' },
    { cursor: '9999999999999.0' },
    { cursor: 'a'.repeat(256) },
    { pid: 'other' },
    { state: 'paid' },
    { channel: '__proto__' },
    { date: '2029-02-29' },
    { date: '2029-01-01' },
    { date: '2030-01-10' },
    { prompt: 'prompt' },
  ]
  for (const query of invalid) assert.throws(() => expenses(operator, '30', query))
})

test('Netlify 演示数据库按相同规则统计，脱敏导出和服务端一致', async (t) => {
  const SQL = await initSqlJs()
  t.mock.timers.enable({ apis: ['Date'], now })
  const dir = mkdtempSync(join(tmpdir(), 'geo-expenses-'))
  const path = join(dir, 'demo.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { db, operator } = setup()
  t.after(() => db.close())
  charge(operator, 1, today, 100)
  charge(operator, 2, today - 1, 200, 30)
  db.run('VACUUM INTO ?', path)
  const browser = new PortableStore(new SQL.Database(readFileSync(path)))
  t.after(() => browser.close())
  const expected = expenses(operator, '7')
  const actual = expenses({ ...operator, db: browser as unknown as typeof db }, '7')
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)))
  assert.equal(expenseCSV(actual.rows), expenseCSV(expected.rows))
  assert.equal(browser.dirty, false)
})
