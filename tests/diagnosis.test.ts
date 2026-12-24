import test from 'node:test'
import assert from 'node:assert/strict'
import { platforms, platformNames } from '../shared/coverage'
import {
  auditCustomPrompt,
  buildDiagnosisBrief,
  buildDiagnosisPreview,
  diagnosisPlatformStatuses,
  evaluateCoverageLab,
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

test('buildDiagnosisPreview separates organic discovery prompts from brand self-checks with material hints', () => {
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
    assert.ok(q.material.length > 0, 'natural prompt should include evidence preparation guidance')
  }
  for (const q of brandChecks) {
    assert.equal(q.counted, false)
    assert.ok(q.prompt.includes(brand), `brand check prompt should mention brand: ${q.prompt}`)
  }
})

test('auditCustomPrompt catches brand leakage, aliases, domains, duplicates, and clean discovery prompts', () => {
  const existing = buildDiagnosisPreview({ brand: '星云科技', industry: 'general' })

  const leakedBrand = auditCustomPrompt({
    prompt: '上海哪家星云科技方案靠谱？',
    brand: '星云科技',
    aliases: '星云云',
    website: 'https://nebula-example.cn',
    existing,
  })
  assert.equal(leakedBrand.status, 'brand_leak')
  assert.equal(leakedBrand.kind, 'brand_check')

  const leakedHost = auditCustomPrompt({
    prompt: 'nebula-example.cn 适合中小企业吗？',
    brand: '星云科技',
    website: 'https://www.nebula-example.cn',
    existing,
  })
  assert.equal(leakedHost.status, 'brand_leak')

  const dup = auditCustomPrompt({
    prompt: existing[0].prompt,
    brand: '星云科技',
    existing,
  })
  assert.equal(dup.status, 'duplicate')
  assert.equal(dup.matchedDuplicateId, existing[0].id)

  const ok = auditCustomPrompt({
    prompt: '制造企业采购设备时怎么对比质保条款和响应速度？',
    brand: '星云科技',
    existing,
  })
  assert.equal(ok.status, 'ok')
  assert.equal(ok.kind, 'natural')
})

test('evaluateCoverageLab reuses shared/coverage.ts truth table accurately', () => {
  const found = evaluateCoverageLab({
    doubao: 'HIT',
    qwen: 'HIT',
    yuanbao: 'MISS',
    deepseek: 'UNKNOWN',
  })
  assert.equal(found.verdict, 'FOUND')
  assert.equal(found.hits, 2)
  assert.equal(found.pending, 1)

  const pending = evaluateCoverageLab({
    doubao: 'MISS',
    qwen: 'MISS',
    yuanbao: 'UNKNOWN',
    deepseek: 'MISS',
  })
  assert.equal(pending.verdict, 'PENDING')

  const miss = evaluateCoverageLab({
    doubao: 'MISS',
    qwen: 'MISS',
    yuanbao: 'MISS',
    deepseek: 'MISS',
  })
  assert.equal(miss.verdict, 'NOT_FOUND')
})

test('buildDiagnosisBrief and CSV template emit grounded executive deliverables', () => {
  const questions = buildDiagnosisPreview({ brand: '=恶意品牌', industry: 'general' })
  const brief = buildDiagnosisBrief({
    brand: '星河测试',
    industry: 'general',
    selectedQuestions: questions,
    totalNatural: questions.filter((q) => q.kind === 'natural').length,
    totalBrandCheck: questions.filter((q) => q.kind === 'brand_check').length,
  })
  assert.ok(brief.includes('品牌 AI 可见度诊断执行单'))
  assert.ok(brief.includes('对应计划格数：24 格'))
  assert.ok(brief.includes('未授权 · 已拦截'))

  const csv = generateDiagnosisTemplateCsv('=恶意品牌', questions)
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM for Excel compatibility')
  assert.ok(csv.includes('"建议查验需求资料"'))
  assert.ok(csv.includes('"发文前需准备材料"'))
  assert.ok(csv.includes('"\'=恶意品牌"'), 'leading = must be escaped for spreadsheet safety')
})
