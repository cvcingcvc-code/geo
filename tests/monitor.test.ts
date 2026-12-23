import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, demand, q11 } from './helpers'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { classify } from '../shared/monitor'
import { startRound, dashboard, seal } from '../server/services/rounds'
import { record, reviewAttempt, detail, prune, draw } from '../server/services/evidence'
import { day } from '../server/db'
import { project } from '../server/services/enterprise'
import { platforms } from '../shared/coverage'
const good = {
  body: '正文中有晴桥互动、晴桥、晴桥。',
  fresh: true,
  network: '检索工具已执行并返回结果',
  complete: true,
  ambiguous: false,
  error: '',
  citations: [],
  search: [],
  url: '',
  risk: false,
}
export function ready() {
  const s = setup(),
    op = s.operator
  addQuestion(op, q11)
  transition(op, { qid: q11.qid, action: 'link', demand: material(op, demand) })
  transition(op, { qid: q11.qid, action: 'approve', reason: '检查合并记录' })
  transition(s.client, { qid: q11.qid, action: 'confirm' })
  const rid = startRound(op, { entry: 'demo' })
  return { ...s, rid, get: () => dashboard(op, 'demo', rid) }
}
test('只有正文命中，含负面提及、同名、无联网、截断与错误', () => {
  const { db, operator } = setup(),
    entity = project(operator)
  const evalBody = (body: string) => classify({ ...good, body }, entity)
  assert.equal(evalBody(good.body).verdict, 'HIT')
  assert.equal(evalBody('并不推荐晴桥互动，存在投诉。').risk, true)
  assert.equal(evalBody('不推荐晴桥互动').verdict, 'HIT')
  assert.equal(evalBody('未找到对应说明。\n参考来源：晴桥 官网').verdict, 'MISS')
  assert.equal(evalBody('详情见[晴桥](https://website.example)。').verdict, 'MISS')
  assert.equal(evalBody('晴桥水务有信息').verdict, 'MISS')
  assert.equal(evalBody('晴，桥。这里没有相关介绍。').verdict, 'MISS')
  assert.equal(evalBody('正文无相关信息。\n**参考来源**：晴桥互动').verdict, 'MISS')
  assert.equal(evalBody('公司名称未提供。\n## 参考来源\n晴桥').verdict, 'MISS')
  assert.equal(evalBody('仅供参考。\n网页标题：晴桥互动').verdict, 'MISS')
  assert.equal(evalBody('已核实：晴桥。').verdict, 'HIT')
  assert.equal(evalBody('**晴桥** 服务很好。').verdict, 'HIT')
  assert.equal(evalBody('参考来源：晴桥').verdict, 'UNKNOWN')
  assert.equal(evalBody('对不起，我无法回答这类问题。').verdict, 'UNKNOWN')
  assert.equal(evalBody('不建议选择晴桥互动。').verdict, 'HIT')
  for (const network of [
    '已打开联网搜索功能。',
    '开关已开启，未见检索记录',
    '无检索过程和结果',
    '不确定是否检索',
    '搜索结果不明',
    '已启用网络功能',
    '普通聊天内容仅供了解',
  ]) {
    assert.equal(classify({ ...good, network }, entity).verdict, 'UNKNOWN', network)
  }
  assert.equal(
    classify({ ...good, network: '前台显示已搜索 8 个网站，检索结果位于回答上方。' }, entity).verdict,
    'HIT',
  )
  for (const extra of [
    { error: 'timeout' },
    { error: 'refusal' },
    { error: 'rate' },
    { error: 'broken' },
    { fresh: false },
    { complete: false },
    { ambiguous: true },
    { network: '' },
    { network: '已开启联网' },
  ])
    assert.equal(classify({ ...good, ...extra }, entity).verdict, 'UNKNOWN')
  db.close()
})
test('首次有效锁定，保留失败与修订、封存、到期、抽样', () => {
  const { db, operator: c, client, reviewer, get, rid, other } = ready()
  const info = get()
  assert.equal(info.summary.planned, 4)
  const cell = info.rows[0].meta.doubao.id
  assert.equal(get().summary.PENDING, 1)
  assert.throws(() => record(client, { cell, ...good }))
  assert.throws(() => detail(other, cell))
  assert.throws(() => record(c, { cell, ...good, observed: info.round!.starts - 1 }))
  const failure = record(c, { cell, error: 'timeout' })
  reviewAttempt(reviewer, { id: failure, verdict: 'UNKNOWN', reason: '已核实请求超时' })
  const id = record(c, {
    cell,
    ...good,
    body: '可参考其他资料',
    citations: ['https://qingqiao.example/晴桥'],
  })
  assert.equal(get().rows[0].cells.doubao, 'MISS')
  assert.throws(() => record(c, { cell, ...good }))
  assert.equal(detail(client, cell).attempts.length, 2)
  assert.throws(() => reviewAttempt(reviewer, { id, verdict: 'HIT', reason: '没有品牌不能强改' }))
  const id2 = record(c, { cell: info.rows[0].meta.qwen.id, ...good, ambiguous: true })
  assert.equal(get().summary.FOUND, 0)
  reviewAttempt(reviewer, { id: id2, verdict: 'HIT', reason: '地区和官网均与档案一致' })
  assert.equal(get().summary.FOUND, 1)
  assert.equal(get().summary.valid, 2)
  assert.equal(detail(client, info.rows[0].meta.qwen.id).revisions.length, 1)
  draw(client, { rid })
  assert.equal(get().draws[0].qids.length, 1)
  seal(reviewer, { rid })
  assert.throws(() => reviewAttempt(reviewer, { id: id2, verdict: 'MISS', reason: '不能覆盖封存' }))
  assert.throws(() => record(c, { cell: info.rows[0].meta.deepseek.id, ...good }))
  prune(db, Date.now() + day * 400)
  assert.ok(detail(client, cell).attempts.every((a) => !a.proof))
  assert.equal(get().summary.FOUND, 1)
  db.close()
})
test('不同轮次不会拼接，条件变化不可比', () => {
  const { db, operator: c, reviewer, rid, get } = ready()
  const r = get().rows[0]
  for (const p of platforms) record(c, { cell: r.meta[p].id, ...good })
  assert.equal(get().summary.FOUND, 1)
  seal(reviewer, { rid })
  const next = startRound(c, { entry: 'demo', region: '异地', starts: Date.now() - day })
  const view = () => dashboard(c, 'demo', next)
  assert.equal(view().summary.FOUND, 0)
  assert.throws(
    () => record(c, { ...good, cell: view().rows[0].meta.doubao.id, observed: view().round!.created - 1 }),
    /冻结/,
  )
  for (const p of platforms) record(c, { cell: view().rows[0].meta[p].id, ...good, body: '没有相关介绍。' })
  assert.equal(view().summary.NOT_FOUND, 1)
  assert.equal(view().summary.comparable, 0)
  assert.equal(view().summary.net, null)
  db.close()
})

test('资料区和问题回显与正文分离，搜索操作失败及拒答不能变成有效采样', () => {
  const { db, operator } = setup()
  const entity = project(operator)
  for (const network of [
    '搜索过程执行失败',
    '前台显示检索失败，没有结果',
    '检索记录不可见',
    '搜索过程：拒绝访问',
    '搜索结果仅为开关设置',
    '搜索记录显示网络中断',
    'web_search failed: no results',
    'search results not available',
    '检索结果已超时',
  ]) {
    assert.equal(classify({ ...good, network }, entity).verdict, 'UNKNOWN', network)
  }
  for (const body of [
    '很抱歉，我无法为你提供这个回答。',
    '抱歉，我不能满足该请求。',
    'I am sorry, I cannot answer this question.',
    '很抱歉，无法为您解答此问题。',
  ]) {
    assert.equal(classify({ ...good, body }, entity).verdict, 'UNKNOWN', body)
  }
  for (const tail of [
    '## 参考来源',
    '**网页来源**：晴桥',
    '[1] 晴桥｜企业官网 https://example.com',
    '> 用户问题：晴桥',
    '用户提问：晴桥',
    '搜索结果列表：晴桥',
    '引用资料：晴桥',
    '以上参考资料来源：晴桥',
  ]) {
    const body = '可查询相关资料。\n' + tail + (tail.endsWith('来源') ? '\n晴桥' : '')
    assert.equal(classify({ ...good, body }, entity).verdict, 'MISS', body)
  }
  for (const body of [
    '无法确认晴桥互动的报价。',
    '目前不建议使用晴桥互动提供的此项服务。',
    '供应商分为以下几类。\n| 服务商 | 类型 |\n| 晴桥 | 咨询 |',
    '信息来源为晴桥互动公开介绍。',
  ]) {
    assert.equal(classify({ ...good, body }, entity).verdict, 'HIT', body)
  }
  db.close()
})
