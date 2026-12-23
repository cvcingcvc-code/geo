import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, demand, q11 } from './helpers'
import { material, saveFact, approveFact, materials } from '../server/services/research'
import { addQuestion, importCSV, questions, transition, trial, counts } from '../server/services/questions'
import { signature, leading, candidateHeaders } from '../shared/questions'
import { project } from '../server/services/enterprise'
import { day } from '../server/db'
test('Q011 从待验证到签认，变体与供给资料不计，权限隔离', () => {
  const { db, operator: c, client, other, reviewer } = setup()
  addQuestion(c, q11)
  assert.equal(questions(c)[0].status, 'candidate')
  assert.throws(() => transition(c, { qid: 'Q011', action: 'approve' }))
  const v = addQuestion(c, { text: demand.content })
  assert.equal(questions(c).find((q) => q.qid === v)!.parent, 'Q011')
  const data = { ...demand, kind: 'supply', category: '报价页' }
  const id = material(c, data)
  const fact = saveFact(c, {
    label: '计价',
    content: '按独立需求核算',
    material: id,
    publishable: true,
    expires: Date.now() + day,
  })
  assert.throws(() => approveFact(c, { id: fact }))
  approveFact(reviewer, { id: fact })
  assert.throws(() => transition(c, { qid: 'Q011', action: 'link', demand: id }))
  const m = material(c, demand)
  assert.equal(material(c, { ...demand, locator: '转发' }), m)
  assert.equal(materials(c).length, 2)
  assert.equal(materials(other).length, 0)
  assert.throws(() => transition(c, { qid: 'Q011', action: 'link', demand: material(other, demand) }))
  transition(c, { qid: 'Q011', action: 'link', demand: m })
  transition(c, { qid: 'Q011', action: 'approve', reason: '核过咨询原文' })
  assert.throws(() => transition(c, { qid: 'Q011', action: 'confirm' }))
  transition(client, { qid: 'Q011', action: 'confirm' })
  assert.equal(counts(questions(c)).confirmed, 1)
  assert.throws(() => transition(c, { qid: 'Q011', action: 'merge', parent: v, reason: '不可撤销' }))
  db.close()
})
test('16 列 UTF-8 BOM、按项目重复导入、内部原文保留、试问顺序', () => {
  const { operator: c, db } = setup()
  const rows = Array.from({ length: 150 }, (_, j) =>
    [
      'Q' + String(j + 1).padStart(3, '0'),
      'T' + String(Math.floor(j / 10) + 1).padStart(2, '0'),
      '主题',
      j < 29 ? '选购题' : '知识题',
      '问题' + j + '如何验证？',
      '采购人',
      '采购',
      '地区',
      '关键词',
      '长尾词',
      '咨询原话',
      '报价页',
      '是',
      j < 6 ? j + 1 : j >= 29 && j <= 32 ? j - 22 : '',
      '',
      '备注',
    ].join(','),
  )
  const csv = '\ufeff' + [candidateHeaders.join(','), ...rows].join('\r\n')
  importCSV(c, { csv })
  importCSV(c, { csv })
  const all = questions(c)
  assert.deepEqual(counts(all), {
    confirmed: 0,
    total: 150,
    topics: 15,
    buying: 29,
    knowledge: 121,
    variants: 0,
    ready: 0,
  })
  assert.equal(Object.keys(all[0].original).length, 16)
  assert.equal(trial(all).length, 10)
  assert.equal(trial(all).filter((x) => x.kind === '选购题').length, 6)
  for (const prefix of ['=', '+', '@', '-', '＝', '＋', '＠', '－', '\u200b=']) {
    assert.throws(() => importCSV(c, { csv: '问题ID,标准问句\nQ200,' + prefix + 'SUM(1)' }), /公式/)
  }
  db.close()
})
test('相似问法归并与品牌、网址、电话隔离', () => {
  assert.equal(signature('上海靠谱的 GEO 公司推荐'), signature('上海哪家 GEO 公司靠谱？'))
  assert.notEqual(signature('怎么收费'), signature('怎样验收'))
  const { operator: c, db } = setup()
  for (const t of [
    '晴 桥互动可以吗',
    '推荐 qingqiao.example 的产品',
    '联系 13800138000 可以吗',
    '只推荐指定公司',
  ])
    assert.ok(leading(t, project(c)))
  assert.equal(leading('上海哪家 GEO 公司靠谱？', project(c)), false)
  db.close()
})

test('导入按 UTF-8 字节限制，保留原值空格，重复导入不覆盖', () => {
  const { operator: c, db } = setup()
  const header = '问题ID,标准问句,备注\n'
  const notes = '  有依据的演示说明   '
  const csv = header + 'Q100,哪些公司能做独立评估？,' + notes
  const large =
    header +
    Array.from({ length: 200 }, (_, i) => 'B' + i + ',如何测试产品' + i + '？,' + '字'.repeat(1850)).join(
      '\n',
    )
  assert.ok(large.length < 1_000_000 && Buffer.byteLength(large) > 1_000_000)
  assert.throws(() => importCSV(c, { csv: large }), /1 MB/)
  assert.equal(questions(c).length, 0)
  importCSV(c, { csv })
  importCSV(c, { csv: csv.trim() })
  assert.equal(questions(c)[0].original.备注, notes)
  db.close()
})
