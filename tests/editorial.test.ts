import test from 'node:test'
import assert from 'node:assert/strict'
import { profileSchema } from '../shared/project'
import { ideasFor, briefFor } from '../shared/editorial'
import { leading, keywordTypes } from '../shared/questions'
import { factCheck } from '../server/services/content'
import type { Fact } from '../server/services/research'
const project = profileSchema.parse({
  name: '晴桥技术',
  brand: '晴桥',
  areas: '杭州、宁波',
  industry: '工业设备',
  products: '晴桥专用款，数控机床',
  audience: '小型工厂',
  business: '采购咨询',
})
test('规则建议基于客群、服务地和产品，十类需求无品牌且没有虚构依据', () => {
  const list = ideasFor(project)
  assert.equal(list.length, 10)
  assert.deepEqual(
    list.map((s) => s.type),
    keywordTypes,
  )
  assert.ok(list.every((s) => s.keyword.includes('数控机床') && !leading(s.text, project)))
  assert.ok(list.some((s) => s.text.includes('杭州')))
  assert.ok(list.some((s) => s.text.includes('小型工厂')))
  assert.equal(ideasFor(profileSchema.parse({ name: '只有名称' })).length, 0)
})
test('编辑建议按问题识别材料缺口，区分待核项与已观测事实', () => {
  const b = briefFor({ text: '同义问法要不要重复付费？', action: '更新旧稿', table: false, kind: '知识题' })
  assert.match(b.needs, /计价/)
  assert.doesNotMatch(b.outline, /对照表/)
  assert.equal(b.channel, '官网')
  const withSources = briefFor({
    text: '同义问法要不要重复付费？',
    action: '更新旧稿',
    table: true,
    kind: '知识题',
  })
  assert.match(withSources.outline, /去重对照表/)
  assert.match(
    briefFor({ text: '怎么核对交付记录？', action: '补测', table: false, kind: '知识题' }).outline,
    /补测/,
  )
})
test('事实检测允许原问中的合同数，拦截未证实的新增承诺和修改事实', () => {
  const f = { id: 'f1', content: '材料按约定收取 120 元。' } as Fact
  const heading = '【词条 T1】150 个问题怎么收费？'
  const body = heading + '\n' + f.content + '【事实 f1】'
  const check = (title: string, value: string) =>
    factCheck(title, value, [f], [{ heading, qid: 'T1', rid: 'r1', decision: 'd1' }])
  check('报价怎么核对｜150 个问题怎么收费？', body)
  assert.throws(() => check('报价', body + '\n客户好评率百分之百'))
  assert.throws(() => check('报价', body + '\n额外收取 20 元【事实 f1】'))
  assert.throws(() => check('报价', body + '\n保证进入前三名'))
  assert.throws(() => check('报价', body + '\n案例证明收益翻倍【事实 f1】'))
  assert.throws(() => check('报价', body.replace('120', '200')))
})
