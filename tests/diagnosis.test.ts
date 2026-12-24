import test from 'node:test'
import assert from 'node:assert/strict'
import { platforms, platformNames } from '../shared/coverage'
import {
  buildDiagnosisPreview,
  diagnosisPlatformStatuses,
  generateDiagnosisTemplateCsv,
} from '../shared/diagnosis'

test('diagnosis platform list mirrors coverage.ts and honestly marks pending integration', () => {
  assert.deepEqual(
    diagnosisPlatformStatuses.map((p) => p.id),
    [...platforms],
  )
  for (const item of diagnosisPlatformStatuses) {
    assert.equal(item.name, platformNames[item.id])
    assert.equal(item.ready, false)
    assert.equal(item.statusLabel, '待联调')
  }
})

test('buildDiagnosisPreview separates organic discovery prompts from brand self-checks', () => {
  const brand = '星河测试科技'
  const questions = buildDiagnosisPreview({ brand, industry: 'software', region: '上海' })
  const natural = questions.filter((q) => q.kind === 'natural')
  const brandChecks = questions.filter((q) => q.kind === 'brand_check')

  assert.ok(natural.length >= 4, 'should provide multiple natural discovery questions')
  assert.ok(brandChecks.length >= 2, 'should provide brand self-check questions')
  for (const q of natural) {
    assert.equal(q.counted, true)
    assert.ok(!q.prompt.includes(brand), `natural prompt must not include brand: ${q.prompt}`)
    assert.ok(q.prompt.includes('上海'), `region should prefix natural prompt: ${q.prompt}`)
  }
  for (const q of brandChecks) {
    assert.equal(q.counted, false)
    assert.ok(q.prompt.includes(brand), `brand check prompt should mention brand: ${q.prompt}`)
  }
})

test('generateDiagnosisTemplateCsv emits UTF-8 BOM, headers, and guards against formula injection', () => {
  const questions = buildDiagnosisPreview({ brand: '=恶意品牌', industry: 'general' })
  const csv = generateDiagnosisTemplateCsv('=恶意品牌', questions)
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM for Excel compatibility')
  assert.ok(csv.includes('"问题编号"'))
  assert.ok(csv.includes('"豆包"'))
  assert.ok(csv.includes('"千问"'))
  assert.ok(csv.includes('"元宝"'))
  assert.ok(csv.includes('"DeepSeek"'))
  assert.ok(csv.includes('"\'=恶意品牌"'), 'leading = must be escaped for spreadsheet safety')
})
