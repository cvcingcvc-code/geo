import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './helpers'
import { questionRank, questionSheet } from '../shared/wordbank'
import { project } from '../server/services/enterprise'
import { questions } from '../server/services/questions'
import { expand, expansionInput } from '../server/services/wordbank-seeds'
import { wordbankCommands as actions, wordbank } from '../server/services/wordbank'

const cases = [
  ['industrial', '工业采购', '自动装箱设备', '工况'],
  ['software', '企业软件', '项目管理软件', '账号'],
  ['local', '本地服务', '办公室搬迁服务', '上门'],
  ['training', '企业培训', '销售技能培训', '课程'],
] as const
for (const [template, label, product, term] of cases) {
  test(label + '先提供 20 条有明确核实方向的采购问题，通用补充和正式需求分开', () => {
    const { db, operator: c, other } = setup()
    try {
      const id = db.transaction(() =>
        actions.批量拓词(c, { template, product, count: 24, city: '成都', role: '采购经理' }),
      )
      const all = questions(c)
      assert.equal(all.length, 24)
      const industry = all.slice(0, 20),
        extra = all.slice(20)
      assert.ok(industry.every((q) => q.topic === label && q.kind === '选购题' && q.keyword === product))
      assert.ok(industry.some((q) => q.text.includes(term)))
      assert.equal(new Set(industry.map((q) => q.intent)).size, 20)
      assert.equal(new Set(industry.map((q) => q.original['建议查验的需求资料'])).size, 20)
      assert.equal(new Set(industry.map((q) => q.original['发文前需准备的材料'])).size, 20)
      assert.ok(
        industry.every(
          (q) =>
            q.text.includes(product) &&
            q.text.endsWith('？') &&
            q.audience.includes('成都') &&
            q.original['岗位'] === '采购经理',
        ),
      )
      assert.ok(
        extra.every(
          (q) =>
            q.topic === '通用补充' && q.original['来源'].includes('通用补充') && q.original['通用主题'],
        ),
      )
      const baseline = expand(
        project(c),
        expansionInput.parse({ product, count: 4, city: '成都', role: '采购经理' }),
      )
      assert.deepEqual(
        extra.map((q) => q.text),
        baseline.map((q) => q.text),
      )
      assert.ok(questionSheet(all).at(-1)?.includes('通用补充'))
      assert.ok(all.every((q) => q.status === 'candidate' && !q.demand && !q.confirmedAt))
      assert.equal(questions(other).length, 0)
      assert.equal(wordbank(c, all).batches[0].id, id)
      const scores = all.sort((a, b) => a.priority! - b.priority!).map((q) => questionRank(q).value)
      assert.deepEqual(
        scores,
        [...scores].sort((a, b) => b - a),
      )
      for (const table of ['materials', 'facts', 'articles', 'attempts'])
        assert.equal(db.count('SELECT count(*) n FROM ' + table + ' WHERE pid=?', c.pid), 0)
      assert.throws(() =>
        actions.批量确认词条(c, {
          action: 'approve',
          qids: [industry[0].qid],
          entry: 'demo',
          checked: true,
          reason: '资料尚未核实',
        }),
      )
    } finally {
      db.close()
    }
  })
}
test('模板仅改变通用企业拓词，默认结果和职场专项不变，拒绝未知模板和非运营写入', () => {
  const { db, operator: c, client } = setup()
  try {
    const p = project(c)
    const withTemplate = (v: unknown) => expand(p, expansionInput.parse(v))
    const body = { product: '会议软件', count: 6 }
    assert.deepEqual(withTemplate(body), withTemplate({ ...body, template: 'general' }))
    assert.deepEqual(
      withTemplate({ ...body, mode: 'career' }),
      withTemplate({ ...body, mode: 'career', template: 'software' }),
    )
    assert.throws(() => actions.批量拓词(c, { ...body, template: 'constructor' }))
    assert.throws(() => actions.批量拓词(client, { ...body, template: 'industrial' }), /无权/)
    assert.equal(questions(c).length, 0)
  } finally {
    db.close()
  }
})
test('同一场景仅改城市和岗位会归并，优先新问会跳过已用内容，含品牌的候选保持自查', () => {
  const { db, operator: c } = setup()
  try {
    const body = { count: 8, product: '财务软件', template: 'software' }
    const run = (opts: Record<string, unknown>) =>
      db.transaction(() => actions.批量拓词(c, { ...body, ...opts }))
    run({ city: '武汉', role: '财务经理' })
    run({ city: '厦门', role: '会计' })
    const list = questions(c)
    assert.ok(list.slice(8).every((q, i) => q.status === 'variant' && q.parent === list[i].qid))
    run({ preferNew: true, count: 15, role: '采购' })
    const added = questions(c).slice(16)
    assert.equal(added.filter((q) => q.topic === '企业软件').length, 12)
    assert.equal(added.filter((q) => q.topic === '通用补充').length, 3)
    assert.ok(added.every((q) => q.status === 'candidate'))
    run({ product: '晴桥软件' })
    assert.ok(
      questions(c)
        .slice(-8)
        .every((q) => q.status === 'excluded'),
    )
  } finally {
    db.close()
  }
})
