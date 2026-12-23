import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, demand } from './helpers'
import { material } from '../server/services/research'
import { addQuestion, questions, transition } from '../server/services/questions'
import { wordbankCommands } from '../server/services/wordbank'
import { reviewIndex } from '../shared/questions'
import { scenarios } from '../server/demo-questions'

const variants = [
  '应届毕业生面试前需要准备哪些材料？',
  '应届毕业生面试前需要准备什么材料？',
  '请问，应届毕业生面试前需准备什么材料呢？',
]
const approve = {
  action: 'approve',
  reason: '逐条核对了各自的资料与决策场景',
  checked: true,
  entry: 'demo',
}

test('保守比对保留否定、数值、阶段、城市、岗位差异，千条模板与内置样本不会被迫逐条复核', () => {
  const rows = [
    ...variants,
    '应届毕业生面试前不需要准备什么材料？',
    '应届毕业生入职前需要准备什么材料？',
    '上海销售面试前需要准备什么材料？',
    '北京销售面试前需要准备什么材料？',
    '上海采购面试前需要准备什么材料？',
    '1.5 年经验的采购面试前需要准备什么材料？',
    '15 年经验的采购面试前需要准备什么材料？',
    '年薪高于 15 万的采购面试前需要准备什么材料？',
    '年薪低于 15 万的采购面试前需要准备什么材料？',
    '设备报价包含哪些项目？',
    '设备报价包括什么项目？',
    ...Array.from({ length: 3000 }, (_, i) => '第' + i + '类岗位面试前需准备哪些材料？'),
  ]
  const project = rows.map((text, i) => ({ qid: String(i), text, status: 'pending' as const }))
  const excluded = (['variant', 'retired', 'excluded'] as const).map((status) => ({
    qid: status,
    text: rows[0],
    status,
  }))
  const index = reviewIndex([...project, ...excluded])
  assert.equal(index.size, 5)
  assert.equal(index.get('0'), index.get('2'))
  assert.equal(index.get('0')?.length, 3)
  assert.equal(index.get(String(rows.indexOf('设备报价包括什么项目？')))?.length, 2)
  const demo = scenarios.flatMap(([, list]) =>
    list.map((text) => ({ qid: text, text, status: 'pending' as const })),
  )
  assert.equal(reviewIndex(demo).size, 0)
})

test('同批与跨批询盘近义冲突均须单独复核，合并后其余独立需求可继续批量签认', () => {
  const { db, operator: c, client } = setup()
  const ids = [...variants.slice(0, 2), '应届毕业生入职前需要准备什么材料？'].map((content) =>
    material(c, { ...demand, content }),
  )
  wordbankCommands.批量提取咨询(c, { ids, checked: true })
  const all = questions(c)
  assert.equal(all.length, 3)
  assert.ok(all.every((q) => q.status === 'pending'))
  const [a, b, unrelated] = ids.map((id) => all.find((q) => q.demand === id)!.qid)
  const submit = (qids: string[]) => wordbankCommands.批量确认词条(c, { ...approve, qids })
  assert.throws(() => submit([unrelated, a, b]), /近义/)
  assert.throws(() => submit([b]), /近义/)
  assert.throws(() => transition(c, { ...approve, qid: b }), /近义/)
  assert.deepEqual(questions(c), all)
  transition(c, { qid: b, parent: a, action: 'merge', reason: '均为同一场面试的准备材料' })
  submit([a, unrelated])
  wordbankCommands.批量确认词条(client, {
    action: 'confirm',
    checked: true,
    qids: [a, unrelated],
    entry: 'demo',
  })
  assert.equal(questions(c).filter((q) => q.confirmedBy).length, 2)
  assert.equal(questions(c).find((q) => q.qid === b)!.parent, a)
  db.close()
})

test('跨批比对已签认主问题，拦截过时对照和无差异说明，保留原签认和人工复核轨迹', () => {
  const { db, operator: c, other, client } = setup()
  const add = (qid: string, i: number) => {
    const text = variants[i]
    addQuestion(c, { qid, text })
    const id = material(c, { ...demand, content: text })
    transition(c, { action: 'link', qid, demand: id })
    return { qid, demand: id }
  }
  addQuestion(other, { qid: 'Outside', text: variants[1] })
  const a = add('A', 0)
  transition(c, { ...approve, qid: a.qid })
  transition(client, { action: 'confirm', qid: a.qid })
  const signed = questions(c)[0]
  const b = add('B', 1)
  const single = { ...approve, qid: b.qid, reviewed: [a, b] }
  assert.throws(() => wordbankCommands.批量确认词条(c, { ...single, qids: ['B'] }), /近义/)
  assert.throws(() => transition(c, { ...single, checked: false }), /近义/)
  assert.throws(() => transition(c, { ...single, reason: '不同' }), /差异/)
  const d = add('D', 2)
  assert.throws(() => transition(c, single), /近义/)
  assert.throws(() => transition(c, { ...single, reviewed: [a, a, b] }), /近义/)
  assert.throws(() => transition(c, { ...single, reviewed: [a, b, { ...d, demand: null }] }), /近义/)
  assert.throws(() => transition(c, { ...single, reviewed: [a, { ...b, demand: a.demand }, d] }), /近义/)
  assert.throws(() => transition(client, { ...single, reviewed: [a, b, d] }), /无权/)
  const reason = '原材料分别要求线下证件核验和线上作品提交，已核对流程差异'
  transition(c, { ...single, reviewed: [a, b, d], reason })
  const ready = questions(c).find((q) => q.qid === 'B')!
  assert.equal(ready.status, 'ready')
  assert.match(ready.reason, /A.*D/)
  assert.ok(ready.reason.includes(reason))
  const record = db.one<{ reason: string }>(
    "SELECT reason FROM question_history WHERE pid=? AND qid='B' AND action='人工去重'",
    c.pid,
  )
  assert.equal(record.reason, ready.reason)
  assert.deepEqual(questions(c)[0], signed)
  assert.equal(questions(other).length, 1)
  db.close()
})
