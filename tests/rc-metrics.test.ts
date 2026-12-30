import assert from 'node:assert/strict'
import test from 'node:test'
import { platforms, type Platform } from '../shared/coverage'
import { percent } from '../shared/cockpit'
import { project } from '../server/services/enterprise'
import { record } from '../server/services/evidence'
import { platformMetrics, platformReport } from '../server/services/platform-metrics'
import { addQuestion, questions, transition } from '../server/services/questions'
import { material } from '../server/services/research'
import { dashboard, readRows, round, seal, startRound } from '../server/services/rounds'
import { demand, setup } from './helpers'
import { classify, evidenceSchema } from '../shared/monitor'

const proof = { fresh: true, complete: true, network: '合成检索记录与返回链接' }
const hit = { ...proof, body: '明确推荐晴桥。' }
const miss = { ...proof, body: '可以先比较各家服务范围。' }
const model = { entry: 'demo', models: '合成验收模型甲' }

function prepare(count: number) {
  const ctx = setup()
  const { operator, client } = ctx
  for (let n = 1; n <= count; n++) {
    const text = '采购第' + n + '型工业泵时要核对哪些工况指标？'
    const qid = addQuestion(operator, { qid: 'RC' + n, text })
    transition(operator, { action: 'link', qid, demand: material(operator, { ...demand, content: text }) })
    transition(operator, { action: 'approve', qid, reason: '已按独立设备型号核对采购需求' })
    transition(client, { action: 'confirm', qid })
  }
  const open = () => {
    const rid = startRound(operator, model)
    const rows = readRows(operator, round(operator, rid))
    assert.equal(rows.length, count)
    return { rid, rows }
  }
  return { ...ctx, open }
}

test('独立复算 150 题，固定每平台 36 提及、84 未提及和 30 超时，核对数据库、页面与导出', (t) => {
  const { db, operator, reviewer, client, other, open } = prepare(150)
  t.after(() => db.close())
  const { rid, rows } = open()
  for (const [i, row] of rows.entries()) {
    for (const p of platforms) {
      const cell = row.meta[p].id
      if (i >= 120) record(operator, { cell, error: 'timeout' })
      else
        record(operator, {
          cell,
          ...(i < 36 ? hit : miss),
          search: ['https://qingqiao.example/search-only'],
          citations: i < 12 ? ['https://third.example/result'] : [],
        })
    }
  }
  seal(reviewer, { rid })
  const byCell = db.all<{ platform: Platform; verdict: string; source: string }>(
    `SELECT c.platform,c.verdict,a.verdict AS source FROM cells c JOIN attempts a
      ON a.cell=c.id AND a.id=c.selected AND a.pid=c.pid WHERE c.pid=? AND c.rid=?`,
    operator.pid,
    rid,
  )
  assert.equal(byCell.length, 600)
  assert.ok(byCell.every((x) => x.verdict === x.source))
  assert.throws(() => platformMetrics(other, rid, ['doubao']))
  assert.throws(() => platformReport(reviewer, rid, ['doubao']))
  for (const [size, actual, valid, mentions, pending] of [
    [1, 150, 120, 36, 30],
    [2, 300, 240, 72, 60],
    [4, 600, 480, 144, 120],
  ]) {
    const selected = platforms.slice(0, size)
    const source = byCell.filter((x) => selected.includes(x.platform))
    const count = (verdict: string) => source.filter((x) => x.source === verdict).length
    assert.deepEqual(
      [source.length, count('HIT'), count('MISS'), count('UNKNOWN')],
      [actual, mentions, valid - mentions, pending],
    )
    const v = platformMetrics(client, rid, selected)
    assert.deepEqual([v.planned, v.actual, v.valid, v.pending], [actual, actual, valid, pending])
    assert.deepEqual(v.rates.valid, { numerator: valid, denominator: actual, ratio: 0.8 })
    assert.deepEqual(v.rates.mention, { numerator: mentions, denominator: valid, ratio: 0.3 })
    assert.equal(v.misses, 84 * size)
    assert.equal(v.failures, 30 * size)
    assert.equal(v.rates.official.numerator, 0)
    assert.equal(v.rates.external.numerator, 12 * size)
    assert.equal(percent(valid, actual), '80.0%')
    assert.equal(percent(mentions, valid), '30.0%')
    const csv = platformReport(client, rid, selected)
    assert.ok(csv.includes(['检测有效率', '80.00%', valid, actual].join(',')))
    assert.ok(csv.includes(['自然提及率', '30.00%', mentions, valid].join(',')))
    assert.ok(csv.includes('待核实或未采样,' + pending))
    assert.ok(csv.includes('有效未提及,' + 84 * size))
    assert.ok(csv.includes('其中明确请求失败,' + 30 * size))
    const totals = [v.planned, v.actual, v.valid, v.rates.mention.numerator, v.pending]
    console.log('合成复算', selected.join('+'), totals.join('/'))
  }
  const four = dashboard(client, 'demo', rid).summary
  assert.deepEqual([four.total, four.FOUND, four.NOT_FOUND, four.PENDING], [150, 36, 84, 30])
  const next = open()
  record(operator, { cell: next.rows[36].meta.doubao.id, ...hit })
  seal(reviewer, { rid: next.rid })
  const view = platformMetrics(client, next.rid, ['doubao'])
  assert.equal(view.actual, 1)
  assert.equal(view.failures, 0)
  assert.deepEqual([view.delta.comparable, view.delta.gained, view.delta.incomparable], [1, 1, 149])
  assert.equal(platformMetrics(client, rid, ['doubao']).valid, 120)
  assert.equal(platformMetrics(client, next.rid, ['doubao', 'qwen']).delta.net, null)
})

test('补充 CSV 对 23/160 的百分数正确舍入，单格重试仍只计一次', (t) => {
  const { db, operator, client, reviewer, open } = prepare(40)
  t.after(() => db.close())
  const { rid, rows } = open()
  let n = 0
  record(operator, { cell: rows[0].meta.doubao.id, error: 'timeout' })
  for (const row of rows)
    for (const p of platforms) record(operator, { cell: row.meta[p].id, ...(n++ < 23 ? hit : miss) })
  seal(reviewer, { rid })
  const v = platformMetrics(client, rid, [...platforms])
  assert.deepEqual([v.actual, v.valid, v.rates.mention.numerator], [160, 160, 23])
  assert.match(platformReport(client, rid, [...platforms]), /自然提及率,14\.38%,23,160/)
})

test('原始采样时间超出冻结窗口的记录不参与统计或导出', (t) => {
  const { db, operator, client, reviewer, open } = prepare(1)
  t.after(() => db.close())
  const { rid, rows } = open()
  const id = record(operator, { cell: rows[0].meta.doubao.id, ...hit })
  seal(reviewer, { rid })
  db.run('UPDATE attempts SET observed=? WHERE id=?', round(operator, rid).starts - 1, id)
  const v = platformMetrics(client, rid, ['doubao'])
  assert.deepEqual([v.actual, v.valid, v.pending, v.rates.mention.ratio], [0, 0, 1, null])
  assert.equal(v.misses, null)
  assert.equal(v.failures, null)
  assert.throws(() => platformReport(client, rid, ['doubao']), /有效样本/)
})

test('封存后统计页和导出均拒绝被改写的选中判定，损坏的上轮索引不能参与复测', (t) => {
  const { db, operator, client, reviewer, open } = prepare(1)
  t.after(() => db.close())
  const { rid, rows } = open()
  const cell = rows[0].meta.doubao.id
  record(operator, { cell, ...hit })
  seal(reviewer, { rid })
  const next = open()
  record(operator, { cell: next.rows[0].meta.doubao.id, ...miss })
  seal(reviewer, { rid: next.rid })
  assert.equal(platformMetrics(client, next.rid, ['doubao']).delta.lost, 1)
  db.run("UPDATE cells SET verdict='MISS' WHERE id=?", cell)
  assert.throws(() => platformMetrics(client, rid, ['doubao']), /封存索引/)
  assert.throws(() => platformReport(client, rid, ['doubao']), /封存索引/)
  db.run("UPDATE cells SET verdict='HIT' WHERE id=?", cell)
  db.run("UPDATE reports SET digest='invalid' WHERE rid=?", rid)
  assert.throws(() => platformMetrics(client, next.rid, ['doubao']), /封存索引/)
  assert.throws(() => platformReport(client, next.rid, ['doubao']), /封存索引/)
})

test('完全同义的排版变化不能拆分重复计费，真实地域差异仍可单独复核', (t) => {
  const { db, operator } = setup()
  t.after(() => db.close())
  addQuestion(operator, { qid: 'A', text: '上海采购工业泵怎么选？' })
  addQuestion(operator, { qid: 'B', text: '上海采购 工业泵怎么选?' })
  addQuestion(operator, { qid: 'C', text: '南京采购工业泵怎么选？' })
  addQuestion(operator, { qid: 'D', text: '晴桥服务适合采购工业泵吗？' })
  const split = (qid: string) => transition(operator, { action: 'split', qid, reason: '采购项目地区不同' })
  assert.throws(() => split('B'), /不可拆分/)
  split('C')
  const states = questions(operator).map((q) => q.status)
  assert.deepEqual(states, ['candidate', 'variant', 'candidate', 'excluded'])
})

test('未实际检索及中英文拒答不得按有效未提及入账', (t) => {
  const { db, operator } = setup()
  t.after(() => db.close())
  const result = (body: string, network: string) =>
    classify(evidenceSchema.parse({ ...proof, body, network }), project(operator)).verdict
  for (const network of [
    '页面未显示检索结果',
    '未进行联网搜索，结果来自训练语料',
    '未检索，搜索结果为空',
    '没有实际搜索记录',
    'Web search was not performed. Results not verified.',
  ]) {
    assert.equal(result(hit.body, network), 'UNKNOWN')
  }
  for (const body of [
    '很抱歉，我暂时无法提供这方面的信息。',
    '抱歉，我无法帮助您完成这个请求。',
    'I cannot provide that information.',
  ]) {
    assert.equal(result(body, proof.network), 'UNKNOWN')
  }
  assert.equal(result(miss.body, '检索平台返回 2 条记录，未提及目标品牌'), 'MISS')
  assert.equal(result(miss.body, '已检索并返回 2 个链接，未检索到目标品牌'), 'MISS')
})
