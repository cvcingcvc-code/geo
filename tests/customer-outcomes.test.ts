import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { type Ctx, access } from '../server/auth'
import { dispatch, workspace } from '../server/commands'
import { day } from '../server/db'
import { project, saveProject } from '../server/services/enterprise'
import { setup } from './helpers'

const start = '2028-02-29'
const midnight = Date.parse(start + 'T00:00:00+08:00')
const current = {
  start,
  period: 'current',
  days: 1,
  visits: 0,
  inquiries: null,
  deals: null,
  source: 'analytics',
  previousId: null,
}
const before = { ...current, period: 'before', days: 30, visits: 52 }
const read = (ctx: Ctx) => workspace(ctx, {}).customerOutcomes
const confirm = (ctx: Ctx, data: unknown, request = randomUUID()) =>
  dispatch(ctx, { action: '确认首月实绩', data, request }).id

test('未定起日、跨北京时间零点与闰日时，只能填已完整结束的日期', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: midnight - 1 })
  const { db, client, operator } = setup()
  t.after(() => db.close())
  assert.deepEqual(read(client), { start: '', started: false, days: 0, before: null, current: null })
  assert.throws(() => confirm(client, before))
  saveProject(operator, { ...project(operator), start })
  assert.throws(() => confirm(client, before))
  t.mock.timers.tick(1)
  assert.throws(() => confirm(client, { ...before, days: 29 }))
  const id = confirm(client, before)
  assert.equal(read(client).before?.id, id)
  assert.equal(read(client).days, 0)
  assert.throws(() => confirm(client, current))
  t.mock.timers.tick(day)
  assert.equal(read(client).days, 1)
  assert.throws(() => confirm(client, { ...current, days: 2 }))
  confirm(client, current)
  t.mock.timers.tick(32 * day)
  const state = read(client)
  assert.equal(state.days, 30)
  assert.equal(state.current?.days, 1)
  assert.equal(state.current?.visits, 0)
  assert.equal(state.current?.inquiries, null)
  assert.throws(() => confirm(client, { ...current, previousId: state.current?.id }))
  confirm(client, { ...current, days: 30, previousId: state.current?.id })
  assert.equal(read(operator).current?.days, 30)
})

test('客户更正按登记顺序追加，旧版本冲突，重复请求只保留一份', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: midnight + day })
  const { db, client, admin, operator, reviewer } = setup()
  t.after(() => db.close())
  saveProject(operator, { ...project(operator), start })
  for (const ctx of [admin, operator, reviewer]) assert.throws(() => confirm(ctx, current), { status: 403 })
  const request = randomUUID()
  const original = confirm(client, current, request)
  assert.throws(() => confirm(client, current), { status: 409 })
  const update = { ...current, previousId: original, visits: 24, inquiries: 4, deals: 1, source: 'both' }
  const revised = confirm(client, update)
  assert.throws(() => confirm(client, update), { status: 409 })
  assert.throws(() => confirm(client, { ...before, previousId: revised }), { status: 409 })
  assert.equal(confirm(client, current, request), original)
  assert.equal(db.count('SELECT count(*) n FROM customer_outcomes'), 2)
  assert.equal(db.count("SELECT count(*) n FROM audit WHERE action='确认首月实绩'"), 2)
  assert.deepEqual(
    { ...read(operator).current },
    {
      id: revised,
      days: 1,
      visits: 24,
      inquiries: 4,
      deals: 1,
      source: 'both',
      created: Date.now(),
    },
  )
})

test('项目和服务起日隔离，结束日计入服务期，缩短后隐藏越界数据', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: midnight + 45 * day })
  const { db, client, operator, other, users } = setup()
  t.after(() => db.close())
  for (const ctx of [operator, other]) saveProject(ctx, { ...project(ctx), start, end: '2028-03-03' })
  const another = access(db, users.customer, other.pid)
  const baseline = confirm(client, before)
  assert.equal(read(client).days, 4)
  const id = confirm(client, { ...current, days: 4 })
  assert.deepEqual(read(another), { start, started: true, days: 4, before: null, current: null })
  assert.throws(() => confirm(another, { ...current, days: 4, previousId: id }), { status: 409 })
  saveProject(operator, { ...project(operator), start: '2028-03-01' })
  assert.deepEqual(read(client), {
    start: '2028-03-01',
    started: true,
    days: 3,
    before: null,
    current: null,
  })
  assert.throws(() => confirm(client, before))
  saveProject(operator, { ...project(operator), start, end: start })
  const state = read(client)
  assert.equal(state.before?.id, baseline)
  assert.equal(state.days, 1)
  assert.equal(state.current, null)
  confirm(client, current)
})

test('实绩只收对应来源的汇总整数，区分缺失和零，成交不超有效询盘', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: midnight + day })
  const { db, client, operator } = setup()
  t.after(() => db.close())
  saveProject(operator, { ...project(operator), start })
  for (const invalid of [
    { visits: null },
    { visits: -1 },
    { visits: 1.5 },
    { visits: '0' },
    { visits: Number.MAX_SAFE_INTEGER + 1 },
    { source: 'crm', inquiries: 1 },
    { inquiries: 1 },
    { source: 'both', deals: 0 },
    { source: 'both', inquiries: 1, deals: 2 },
    { source: 'other' },
    { previousId: undefined },
    { note: '禁止保存自由文本' },
  ]) {
    assert.throws(() => confirm(client, { ...current, ...invalid }))
  }
  assert.equal(read(client).current, null)
  confirm(client, { ...current, source: 'crm', visits: null, inquiries: 1, deals: 0 })
  const summary = read(client).current
  assert.equal(summary?.visits, null)
  assert.equal(summary?.inquiries, 1)
  assert.equal(summary?.deals, 0)
})
