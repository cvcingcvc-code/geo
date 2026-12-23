import test from 'node:test'
import assert from 'node:assert/strict'
import { queueState, runNext, localJob } from '../server/agents/queue'
import { demand, q11, setup } from './helpers'
import { material, saveFact, approveFact } from '../server/services/research'
import {
  diagnose,
  decide,
  generate,
  articles,
  confirmArticle,
  approveArticle,
  assertPublishable,
  revise,
} from '../server/services/content'
import { transition, addQuestion } from '../server/services/questions'
import { dashboard, startRound, seal } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { day } from '../server/db'
import { platforms } from '../shared/coverage'
import { formats } from '../shared/content'

const link = 'https://peer.example/compare'
const oldPage = 'https://qingqiao.example/pricing'
const sample = {
  fresh: true,
  complete: true,
  body: '核对计费口径以及适用条件。',
  network: '模拟已检索，返回页面 2 个',
  citations: [link],
}
const other = { ...q11, qid: 'Q012', text: '验收时应当留存什么记录？' }
function create() {
  const s = setup(),
    c = s.operator
  for (const q of [q11, other]) {
    addQuestion(c, q)
    transition(c, {
      action: 'link',
      qid: q.qid,
      demand: material(c, { ...demand, locator: '模拟咨询单 ' + q.qid, content: q.text }),
    })
    transition(c, { action: 'approve', qid: q.qid, reason: '确认是独立需求' })
    transition(s.client, { action: 'confirm', qid: q.qid })
  }
  const rid = startRound(c, { entry: 'demo' })
  const rows = dashboard(c, 'demo', rid).rows
  const supply = (category: string, locator: string, content: string) =>
    material(c, { ...demand, kind: 'supply', category, locator, content })
  const price = supply('报价页', oldPage, '旧页面仅列出基础服务，缺少同义问法的合并示例。')
  const policy = supply('企业文件', '模拟项目内部规则', '同义改写按同一独立问题计价。')
  const approved = (label: string, content: string, source = policy) => {
    const f = saveFact(c, {
      material: source,
      label,
      content,
      expires: Date.now() + 30 * day,
      publishable: true,
    })
    approveFact(s.reviewer, { id: f })
    return f
  }
  const preview = (qid = 'Q011') => diagnose(c, { rid, qid })
  return { ...s, c, rid, rows, price, policy, preview, supply, approved }
}
test('Q011 仅在有效结果实际引用合并示例且旧页有缺口时提出对照表', () => {
  const { db, c, preview, supply, rows, price } = create()
  const first = rows[0]
  supply('同行页面', 'https://not-cited.example/page', '一份未引用的去重示例')
  for (const p of ['qwen', 'doubao'] as const) record(c, { cell: first.meta[p].id, ...sample })
  assert.doesNotMatch(preview().assumption, /对照表/)
  const peer = supply('同行页面', link, '已授权的报价对照表和合并示例。')
  assert.equal(preview().action, '补测')
  assert.doesNotMatch(preview().assumption, /对照表/)
  for (const p of ['yuanbao', 'deepseek'] as const) record(c, { cell: first.meta[p].id, ...sample })
  const info = preview()
  assert.equal(info.action, '更新旧稿')
  assert.match(info.assumption, /去重对照表/)
  assert.deepEqual(info.peerIds, [peer])
  assert.deepEqual(info.pages, [price])
  assert.equal(info.refs.length, 1)
  assert.equal(info.ready, false)
  db.close()
})

test('各体裁可分别选稿，同组选题只批准一篇，合稿逐节绑定事实，修改来源后禁用已批准版本', () => {
  const { db, c, rows, rid, reviewer, client, approved, supply, policy } = create()
  for (const row of rows) for (const p of platforms) record(c, { cell: row.meta[p].id, ...sample })
  seal(reviewer, { rid })
  const price = approved('计价规则', '同义改写按同一独立问题计价。')
  const example = approved(
    '验收案例',
    '案例甲的验收资料包括签认词表和抽查记录。',
    supply('公开案例', 'https://qingqiao.example/case', '案例甲的验收资料包括签认词表和抽查记录。'),
  )
  const plan = {
    rid,
    action: '更新旧稿',
    gap: '缺少合同核对实例',
    channel: '官网',
    owner: '编辑',
    outline: '核对步骤',
    why: '方便长期核对',
    retest: '按原问复测',
  }
  const a = decide(c, { ...plan, qid: 'Q011', facts: [price] })
  const b = decide(c, { ...plan, qid: 'Q012', facts: [example] })
  const insufficient = decide(c, { ...plan, qid: 'Q011', facts: [example] })
  assert.throws(
    () => generate(c, { decisions: [insufficient], facts: [example], format: '官网文章' }),
    /计价/,
  )
  const bodies = new Set<string>()
  for (const format of formats) {
    const article = generate(c, { decisions: [a, b], facts: [price, example], format })
    const v = articles(c).find((x) => x.id === article)!.versions[0]
    assert.deepEqual(
      v.sections.map((x) => x.qid),
      ['Q011', 'Q012'],
    )
    assert.ok(
      v.body.indexOf(price) < v.body.indexOf('Q012') && v.body.indexOf(example) > v.body.indexOf('Q012'),
    )
    bodies.add(v.body)
  }
  assert.equal(bodies.size, formats.length)
  const v = articles(c)[0].versions[0]
  const alternative = articles(c)[1].versions[0]
  const changed =
    v.body.replace('同义改写按同一独立问题计价。【事实 ' + price + '】', '') +
    '\n同义改写按同一独立问题计价。【事实 ' +
    price +
    '】'
  assert.throws(() => revise(c, { id: v.id, title: v.title, body: changed }), /小节/)
  confirmArticle(client, { id: v.id })
  approveArticle(reviewer, { id: v.id })
  assert.equal(assertPublishable(c, v.id).approved != null, true)
  confirmArticle(client, { id: alternative.id })
  assert.throws(() => approveArticle(reviewer, { id: alternative.id }), /已有批准稿/)
  saveFact(c, {
    label: '计价规则',
    material: policy,
    content: '计价规则正在更新。',
    expires: Date.now() + day,
    publishable: true,
  })
  assert.throws(() => assertPublishable(c, v.id), /已更新/)
  assert.ok(!articles(c)[0].versions[0].valid)
  db.close()
})

test('A 至 H 本地调度在同一合成项目按权限传递资料、分析、文稿与报告编号', async () => {
  const { db, c, rows, rid, reviewer, client, approved } = create()
  for (const row of rows) for (const p of platforms) record(c, { cell: row.meta[p].id, ...sample })
  seal(reviewer, { rid })
  const fact = approved('计价规则', '同义改写按同一独立问题计价。')
  const decision = decide(c, {
    qid: 'Q011',
    rid,
    facts: [fact],
    action: '更新旧稿',
    gap: '缺少合同核对实例',
    channel: '官网',
    owner: '编辑',
    outline: '计价口径',
    why: '方便长期核对',
    retest: '按原问复测',
  })
  const extra = material(c, { ...demand, content: '如何更改服务周期？' })
  const run = async (raw: unknown) => {
    const id = localJob(c, raw)
    assert.ok(await runNext(db))
    const j = queueState(c).jobs.find((x) => x.id === id)!
    assert.equal(j.status, 'done', j.note)
    return j.note
  }
  assert.throws(() => localJob(client, { agent: 'A' }))
  assert.match(await run({ agent: 'A' }), /档案|待完善/)
  assert.match(await run({ agent: 'B' }), /需求 3 份/)
  assert.match(await run({ agent: 'C', id: extra }), /已处理询盘/)
  assert.match(await run({ agent: 'D', rid }), /有效 8 \/ 8/)
  assert.match(await run({ agent: 'E', rid, qid: 'Q011' }), /四平台均未搜到/)
  assert.match(
    await run({ agent: 'F', decisions: [decision], facts: [fact], format: '产品 FAQ' }),
    /已起草/,
  )
  const version = articles(c)[0].versions[0]
  assert.match(await run({ agent: 'G', id: version.id }), /仍需客户与审核人确认/)
  assert.match(await run({ agent: 'H', rid }), /未搜到 2 条/)
  assert.equal(queueState(c).spent.calls, 0)
  assert.equal(version.approved, null)
  db.close()
})
