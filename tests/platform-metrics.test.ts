import assert from 'node:assert/strict'
import test from 'node:test'
import { access, insertUser, type Ctx } from '../server/auth'
import { Store } from '../server/db'
import { createProject, project, saveProject } from '../server/services/enterprise'
import { record } from '../server/services/evidence'
import { platformMetrics, platformReport } from '../server/services/platform-metrics'
import { addQuestion, transition } from '../server/services/questions'
import { material } from '../server/services/research'
import { readRows, round, seal, startRound } from '../server/services/rounds'
import { demand, q11, setup } from './helpers'

function prepare(operator: Ctx, client: Ctx, entry = 'demo') {
  const qid = q11.qid
  addQuestion(operator, q11)
  transition(operator, { action: 'link', qid, demand: material(operator, demand) })
  transition(operator, { action: 'approve', qid, reason: '采购需求已确认' })
  transition(client, { action: 'confirm', qid, entry })
}
const proof = { fresh: true, complete: true, network: '模拟检索过程与返回链接' }
function example() {
  const s = setup()
  const { operator, client } = s
  saveProject(operator, { ...project(operator), competitors: '云松咨询' })
  prepare(operator, client)
  const start = (models = '合成模型甲', region = '上海') => {
    const rid = startRound(operator, { entry: 'demo', models, region })
    const meta = readRows(operator, round(operator, rid))[0].meta
    return { rid, first: meta.doubao.id, second: meta.qwen.id }
  }
  return { ...s, start }
}

test('单平台不受空平台影响，多平台区分实际、有效、引用、同答竞品和风险', (t) => {
  const { db, operator, start, reviewer, client, other } = example()
  t.after(() => db.close())
  const { rid, first, second } = start()
  assert.throws(() => platformMetrics(client, rid, ['doubao']))
  assert.throws(() => platformMetrics(operator, rid, []))
  assert.throws(() => platformMetrics(operator, rid, ['doubao', 'doubao']))
  assert.throws(() => platformMetrics(other, rid, ['doubao']))
  assert.throws(() => platformMetrics(operator, rid, ['unknown' as 'qwen']))
  record(operator, {
    cell: first,
    ...proof,
    body: '明确推荐：晴桥。云松咨询也可以比较。',
    citations: ['https://www.qingqiao.example/product', 'https://qingqiao.example.invalid/other'],
    search: ['https://source.example/query'],
  })
  record(operator, { cell: second, error: 'timeout' })
  const view = () => platformMetrics(operator, rid, ['qwen', 'doubao'])
  assert.throws(() => platformReport(operator, rid, ['doubao']), /已封存/)
  const single = platformMetrics(operator, rid, ['doubao'])
  assert.deepEqual([single.planned, single.actual, single.valid, single.pending], [1, 1, 1, 0])
  assert.equal(single.rates.mention.ratio, 1)
  assert.equal(single.rates.recommended.ratio, 1)
  assert.equal(single.rates.official.ratio, 1)
  assert.equal(single.rates.external.ratio, 1)
  assert.equal(single.rates.competitor.ratio, 1)
  assert.equal(single.tone.positive, 1)
  const partial = view()
  assert.deepEqual([partial.planned, partial.actual, partial.valid, partial.pending], [2, 2, 1, 1])
  assert.equal(partial.rates.valid.ratio, 0.5)
  assert.equal(platformMetrics(operator, rid, ['qwen']).rates.mention.ratio, null)
  record(operator, { cell: second, ...proof, body: '不推荐晴桥。' })
  seal(reviewer, { rid })
  const both = view()
  assert.deepEqual([both.actual, both.valid, both.tone.negative], [2, 2, 1])
  assert.equal(both.rates.recommended.ratio, 0.5)
  assert.equal(both.delta.net, null)
  assert.equal(platformMetrics(client, rid, ['doubao']).rates.competitor.ratio, null)
  assert.doesNotMatch(JSON.stringify(both), /晴桥|云松咨询|source\.example|https?:|私密/)
  const report = platformReport(client, rid, ['doubao'])
  assert.match(report, /自然提及率,100.00%,1,1/)
  assert.match(report, /模拟演示/)
  assert.doesNotMatch(report, /source\.example|云松咨询|千问|成本|账单/)
  assert.throws(() => platformReport(reviewer, rid, ['doubao']))
  db.run("UPDATE attempts SET policy=json_set(policy,'$.export',json('false')) WHERE cell=?", first)
  assert.throws(() => platformReport(client, rid, ['doubao']), /有效样本/)
  assert.match(platformReport(client, rid, ['qwen']), /自然提及率,100.00%,1,1/)
  db.run("UPDATE reports SET digest='changed' WHERE rid=?", rid)
  assert.throws(() => platformReport(client, rid, ['qwen']), /封存索引/)
})

test('证据过期、分析撤权、损坏、歧义不参与分母，无有效样本保持空值', (t) => {
  const { db, operator, start } = example()
  t.after(() => db.close())
  const { rid, first, second } = start()
  record(operator, { cell: first, ...proof, body: '晴桥。', ambiguous: true })
  record(operator, { cell: second, ...proof, body: '其他服务。' })
  const view = () => platformMetrics(operator, rid, ['doubao', 'qwen'])
  assert.equal(view().valid, 1)
  assert.equal(view().rates.mention.ratio, 0)
  db.run("UPDATE attempts SET policy=json_set(policy,'$.analyze',json('false')) WHERE cell=?", second)
  assert.equal(view().rates.mention.ratio, null)
  db.run(
    "UPDATE attempts SET policy=json_set(policy,'$.analyze',json('true')),digest='x' WHERE cell=?",
    second,
  )
  assert.equal(view().valid, 0)
  db.run('UPDATE attempts SET expires=? WHERE cell=?', Date.now() - 1, first)
  assert.equal(view().actual, 0)
  assert.equal(view().rates.valid.ratio, null)
})

test('相邻正式轮只有所选平台证据均完整且模型和地区一致时才算新增或丢失', (t) => {
  const { db, operator, start, reviewer } = example()
  t.after(() => db.close())
  const sample = (body: string, model = '版本甲', region = '上海') => {
    const { rid, first } = start(model, region)
    record(operator, { cell: first, ...proof, body })
    seal(reviewer, { rid })
    return rid
  }
  const a = sample('没有明确名单。')
  const b = sample('可以考虑晴桥。')
  const c = sample('另有品牌。')
  const d = sample('可核对晴桥。', '版本乙')
  const e = sample('可核对晴桥。', '版本乙', '宁波')
  const delta = (rid: string) => platformMetrics(operator, rid, ['doubao']).delta
  assert.equal(delta(a).net, null)
  assert.equal(delta(b).net, 1)
  assert.equal(delta(c).lost, 1)
  assert.equal(delta(c).net, -1)
  assert.equal(delta(d).net, null)
  assert.equal(delta(e).net, null)
  assert.equal(platformMetrics(operator, b, ['doubao', 'qwen']).delta.incomparable, 1)
  db.run(
    'UPDATE attempts SET expires=? WHERE cell IN (SELECT id FROM cells WHERE rid=?)',
    Date.now() - 1,
    a,
  )
  assert.equal(delta(b).net, null)
})

test('正式 API 核账只对本企业运营开放，未结清和无有效报告时费用不推断为零', (t) => {
  const db = new Store('live', ':memory:')
  t.after(() => db.close())
  const admin = insertUser(db, 'boss', '负责人', null, true)
  const buyer = insertUser(db, 'buyer', '客户', null)
  const pid = createProject(db, admin, { name: '云桥', target: 1 })
  db.run('INSERT INTO members VALUES(?,?,?)', pid, buyer.id, 'customer')
  const op = access(db, admin, pid)
  const client = access(db, buyer, pid)
  prepare(op, client, 'api')
  const rid = startRound(op, { entry: 'api' })
  const cell = readRows(op, round(op, rid))[0].meta.qwen.id
  const now = Date.now()
  db.run(
    `INSERT INTO jobs VALUES('j',?,'D','detection','k',?,?,'{}','done',?,1,'',?,?,?)`,
    pid,
    admin.id,
    cell,
    now,
    now,
    now,
    now,
  )
  db.run("INSERT INTO costs VALUES('b',?,?,'j',5,?,'attempted')", pid, admin.id, now)
  seal(op, { rid })
  const costs = () => platformMetrics(op, rid, ['qwen']).billing
  assert.equal(costs()?.actualCents, null)
  assert.equal(platformMetrics(client, rid, ['qwen']).billing, null)
  db.run("INSERT INTO settlements VALUES('j',?,0,'已核对的免费额度',?,?)", pid, admin.id, now)
  assert.equal(costs()?.actualCents, 0)
  assert.equal(costs()?.perReportCents, null)
})
