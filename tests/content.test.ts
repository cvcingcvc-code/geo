import { release, verifyRelease, delivery, linkRetest } from '../server/services/publication'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, demand, q11 } from './helpers'
import { day } from '../server/db'
import { material, saveFact, approveFact } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard, seal } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import {
  diagnose,
  decide,
  generate,
  articles,
  revise,
  confirmArticle,
  approveArticle,
} from '../server/services/content'
import { platforms } from '../shared/coverage'

test('未核材料不写稿，客户确认和审核分离，发布不制造命中，核验后复测可溯源', () => {
  const { db, operator: c, client, reviewer, other } = setup()
  addQuestion(c, q11)
  transition(c, { action: 'link', qid: 'Q011', demand: material(c, demand) })
  transition(c, { action: 'approve', qid: 'Q011', reason: '独立计价问题' })
  transition(client, { action: 'confirm', qid: 'Q011' })
  const rid = startRound(c, { entry: 'demo' })
  const ref = { rid, qid: 'Q011' }
  assert.equal(diagnose(c, ref).action, '补测')
  assert.throws(() => decide(c, { ...ref, action: '撰写新稿' }))
  const row = dashboard(c, 'demo', rid).rows[0]
  const proof = {
    fresh: true,
    complete: true,
    body: '请核对计价条款。',
    network: '模拟搜索工具记录',
    citations: ['https://other.example/example'],
  }
  for (const p of platforms) record(c, { ...proof, cell: row.meta[p].id })
  seal(reviewer, { rid })
  const source = material(c, {
    ...demand,
    kind: 'supply',
    category: '报价页',
    content: '计价以核实后的独立需求为准，同义问法不重复计价。',
    locator: 'https://qingqiao.example/price',
  })
  const plan = {
    ...ref,
    action: '撰写新稿',
    gap: '缺少可公开的独立问答说明',
    channel: '官网',
    why: '官网长期维护计价边界',
    outline: '计价口径与核对步骤',
    owner: '编辑',
    retest: '确认发布后用原问复测',
  }
  const d = decide(c, plan)
  assert.throws(() => generate(c, { decisions: [d], facts: [], format: '官网文章' }))
  const f = saveFact(c, {
    label: '计价规则',
    content: '同义问法不重复计价。',
    material: source,
    expires: Date.now() + day,
    publishable: true,
  })
  const args = { decisions: [d], facts: [f], format: '官网文章' }
  assert.throws(() => generate(c, args))
  approveFact(reviewer, { id: f })
  assert.throws(() => generate(other, args))
  const d2 = decide(c, { ...plan, facts: [f] })
  generate(c, { ...args, decisions: [d2] })
  const first = articles(c)[0].versions[0]
  assert.ok(first.body.includes(f) && first.body.includes('Q011'))
  assert.throws(() => approveArticle(reviewer, { id: first.id }))
  confirmArticle(client, { id: first.id })
  assert.throws(() => approveArticle(c, { id: first.id }))
  approveArticle(reviewer, { id: first.id })
  assert.throws(() => revise(c, { id: first.id, title: first.title, body: first.body + '\n报价 88888 元' }))
  revise(c, { id: first.id, title: first.title + '（更新）', body: first.body })
  const v = articles(c)[0].versions[0]
  assert.ok(!v.approved && !v.confirmed)
  const info = {
    versionId: v.id,
    url: 'https://qingqiao.example/p1',
    published: Date.now(),
    channel: '官网',
    position: '首段',
  }
  assert.throws(() => release(c, info))
  confirmArticle(client, { id: v.id })
  approveArticle(reviewer, { id: v.id })
  assert.throws(() => release(c, { ...info, published: Date.now() - 10000 }))
  const id = release(c, { ...info, published: Date.now() })
  assert.equal(delivery(c).reminders.length, 0)
  assert.throws(() => verifyRelease(reviewer, { id, result: '通过', note: 'HTTP 200' }))
  verifyRelease(reviewer, {
    id,
    result: '通过',
    note: '逐段比对已审批正文，检查原问与计价规则',
    public: true,
    matched: true,
    days: [7, 30],
  })
  assert.equal(dashboard(c, 'demo', rid).summary.FOUND, 0)
  assert.equal(delivery(c).reminders.length, 2)
  const reminder = delivery(c).reminders[0]
  const next = startRound(c, { entry: 'demo' })
  const newRow = dashboard(c, 'demo', next).rows[0]
  for (const p of platforms)
    record(c, { ...proof, body: '可查阅晴桥的规则', citations: [info.url], cell: newRow.meta[p].id })
  seal(reviewer, { rid: next })
  assert.equal(dashboard(c, 'demo', next).summary.gained, 1)
  const pub = delivery(c).releases[0]
  assert.equal(pub.citations.length, 4)
  assert.equal(pub.hits.length, 1)
  assert.ok(platforms.includes(pub.hits[0].platform))
  assert.throws(() => linkRetest(c, { id: reminder.id, rid: next, note: '未到期不提前销项' }))
  const scheduled = { entry: 'demo', reminder: reminder.id, starts: reminder.due, ends: reminder.due + day }
  assert.throws(() => startRound(c, { ...scheduled, starts: reminder.due - 1 }), /复测日期/)
  assert.throws(() => startRound(c, { ...scheduled, region: '上海' }), /原轮次/)
  const repeat = startRound(c, scheduled)
  assert.equal(dashboard(c, 'demo', repeat).round?.config.reminder, reminder.id)
  assert.throws(
    () => record(c, { ...proof, cell: dashboard(c, 'demo', repeat).rows[0].meta.qwen.id }),
    /窗口/,
  )
  db.close()
})
