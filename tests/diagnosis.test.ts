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

import {
  buildLoopSummary,
  demoShowcaseTabs,
  demoStaticNotice,
  industryStats,
  thirdPartyDisclaimer,
} from '../shared/industry-stats'
import {
  monitoringFrequencies,
  normalizeHost,
  officialSiteCitationRate,
  serviceTiers,
  urlMatchesHost,
  validateLeadDraft,
} from '../shared/diagnosis'
import { setup, demand, q11 } from './helpers'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound } from '../server/services/rounds'
import { project, saveProject } from '../server/services/enterprise'
import { record } from '../server/services/evidence'
import {
  diagnosisTrace,
  getDiagnosisSchedule,
  listLeads,
  saveDiagnosisSchedule,
  submitLead,
} from '../server/services/diagnosis-hub'

test('industry stats carry sources and unverified disclaimer; demo tabs mark static synthetic notice', () => {
  assert.ok(industryStats.length >= 4)
  for (const stat of industryStats) {
    assert.ok(stat.source.length > 0)
    assert.ok(stat.year.length === 4)
    assert.equal(stat.disclaimer, thirdPartyDisclaimer)
  }
  assert.ok(demoStaticNotice.includes('静态示例'))
  assert.equal(demoShowcaseTabs.length, 3)

  const pendingLoop = buildLoopSummary()
  assert.equal(pendingLoop.length, 4)
  for (const step of pendingLoop) {
    assert.equal(step.metric, '待核')
  }

  const activeLoop = buildLoopSummary({
    roundCount: 2,
    questionCount: 20,
    confirmedCount: 15,
    articleCount: 4,
    publishedCount: 3,
    dueRetests: 1,
  })
  assert.ok(activeLoop[0].metric.includes('2 轮'))
  assert.ok(activeLoop[1].metric.includes('20 题'))
  assert.ok(activeLoop[2].metric.includes('4 篇'))
  assert.ok(activeLoop[3].metric.includes('3'))
})

test('officialSiteCitationRate counts per independent question and excludes blank pending rows from denominator', () => {
  assert.equal(normalizeHost('https://www.Example.COM/path?a=1'), 'example.com')
  assert.equal(normalizeHost('not-a-host'), '')
  assert.equal(urlMatchesHost('https://docs.example.com/guide', 'example.com'), true)
  assert.equal(urlMatchesHost('https://evil-example.com/guide', 'example.com'), false)

  const noSite = officialSiteCitationRate('', [
    { qid: 'Q1', cells: { doubao: 'HIT' }, citationsByPlatform: { doubao: ['https://example.com'] } },
  ])
  assert.equal(noSite.status, 'no_website')
  assert.equal(noSite.rate, null)

  const allPending = officialSiteCitationRate('https://example.com', [
    { qid: 'Q1', cells: { doubao: 'UNKNOWN' }, citationsByPlatform: {} },
  ])
  assert.equal(allPending.status, 'pending')
  assert.equal(allPending.effectiveQuestions, 0)
  assert.equal(allPending.pendingQuestions, 1)
  assert.equal(allPending.rate, null)

  // Q1 两平台同时引用官网只计 1 题；Q2 有效但未引用官网；Q3 全空白归待核不计入分母 -> 1 / 2 = 50%
  const summary = officialSiteCitationRate('https://www.example.com', [
    {
      qid: 'Q1',
      cells: { doubao: 'HIT', qwen: 'HIT', yuanbao: 'MISS', deepseek: 'MISS' },
      citationsByPlatform: {
        doubao: ['https://example.com/a', 'https://other.org/x'],
        qwen: ['https://help.example.com/b'],
      },
    },
    {
      qid: 'Q2',
      cells: { doubao: 'MISS', qwen: 'UNKNOWN' },
      citationsByPlatform: {
        doubao: ['https://thirdparty.org/review'],
      },
    },
    {
      qid: 'Q3',
      cells: { doubao: 'UNKNOWN', qwen: 'UNKNOWN', yuanbao: 'UNKNOWN', deepseek: 'UNKNOWN' },
      citationsByPlatform: {
        doubao: ['https://example.com/should-ignore-when-unknown'],
      },
    },
  ])
  assert.equal(summary.status, 'ready')
  assert.equal(summary.citedQuestions, 1)
  assert.equal(summary.effectiveQuestions, 2)
  assert.equal(summary.pendingQuestions, 1)
  assert.equal(summary.rate, 50)
  assert.deepEqual(summary.citedQids, ['Q1'])
})

test('serviceTiers keep prices TBD and validateLeadDraft sanitizes and rejects invalid payloads', () => {
  assert.equal(serviceTiers.length, 2)
  for (const tier of serviceTiers) {
    assert.equal(tier.priceLabel, '待定')
    assert.ok(tier.specs.platforms.includes('4 个主流入口'))
  }
  assert.ok(monitoringFrequencies.some((f) => f.id === 'manual'))

  const badContact = validateLeadDraft({
    contact: '',
    company: '青岚科技',
    phone: '13800000000',
    tier: 'standard',
  })
  assert.equal(badContact.ok, false)

  const badCompany = validateLeadDraft({
    contact: '林经理',
    company: 'A',
    phone: '13800000000',
    tier: 'standard',
  })
  assert.equal(badCompany.ok, false)

  const badPhone = validateLeadDraft({
    contact: '林经理',
    company: '青岚科技',
    phone: '123',
    tier: 'standard',
  })
  assert.equal(badPhone.ok, false)

  const good = validateLeadDraft({
    contact: '林经理\u0007',
    company: '青岚智造',
    phone: 'demo-contact-001',
    tier: 'flagship',
    note: '需要评估\u0000竞品',
  })
  assert.equal(good.ok, true)
  if (good.ok) {
    assert.equal(good.value.contact, '林经理')
    assert.equal(good.value.note, '需要评估 竞品')
    assert.equal(good.value.tier, 'flagship')
  }
})

test('diagnosisTrace, monitoring schedule, and local consultation leads obey auth and isolation rules', () => {
  const env = setup()
  try {
    const { operator, client, db } = env
    saveProject(operator, {
      ...project(operator),
      website: 'https://www.xinghe-demo.example',
      competitors: '云松咨询',
    })

    for (const [qid, text] of [
      ['T1', '选型服务商前需要核对哪些交付边界？'],
      ['T2', '如何对比不同供应商报价中的隐性项？'],
    ]) {
      addQuestion(operator, { ...q11, qid, text })
      transition(operator, {
        action: 'link',
        qid,
        demand: material(operator, { ...demand, locator: '访谈 ' + qid, content: text }),
      })
      transition(operator, { action: 'approve', qid, reason: '已核对真实采购需求且无同义重复' })
      transition(client, { action: 'confirm', qid })
    }

    const rid = startRound(operator, { entry: 'demo' })
    const cells = db.all<{ id: string; qid: string; platform: string }>(
      'SELECT id, qid, platform FROM cells WHERE pid=? AND rid=?',
      operator.pid,
      rid,
    )
    const cellId = (qid: string, platform: string) =>
      cells.find((c) => c.qid === qid && c.platform === platform)!.id

    // T1: 豆包命中且引用官网和外部文章；其余未提及
    record(operator, {
      cell: cellId('T1', 'doubao'),
      body: `推荐关注${project(operator).brand}的公开交付清单，同时对比云松咨询的方案。`,
      network: '演练检索过程与结果位置',
      fresh: true,
      complete: true,
      citations: ['https://xinghe-demo.example/delivery', 'https://guide.public.example/geo'],
    })
    for (const p of ['qwen', 'yuanbao', 'deepseek']) {
      record(operator, {
        cell: cellId('T1', p),
        body: '建议按行业案例、验收清单与售后边界逐项核对。',
        network: '演练检索过程与结果位置',
        fresh: true,
        complete: true,
        citations: ['https://guide.public.example/geo'],
      })
    }
    // T2: 仅豆包有效采样且未提及，其余留空（归待核实）
    record(operator, {
      cell: cellId('T2', 'doubao'),
      body: '对比报价时应关注实施边界与云松咨询等常见服务项说明。',
      network: '演练检索过程与结果位置',
      fresh: true,
      complete: true,
      citations: ['https://guide.public.example/geo'],
    })

    const trace = diagnosisTrace(operator, rid)
    assert.equal(trace.foundCount, 1)
    assert.equal(trace.pendingCount, 1)
    assert.equal(trace.officialCitation.status, 'ready')
    assert.equal(trace.officialCitation.citedQuestions, 1)
    assert.equal(trace.officialCitation.effectiveQuestions, 2)
    assert.equal(trace.officialCitation.rate, 50)
    assert.equal(trace.highCitationRefs[0].url, 'https://guide.public.example/geo')
    assert.equal(trace.highCitationRefs[0].questionCount, 2)

    const t1 = trace.questions.find((q) => q.qid === 'T1')!
    assert.equal(t1.officialCited, true)
    assert.ok(t1.competitors.includes('云松咨询'))

    // 客户视角不暴露竞品详情但仍能看到合法逐题结果
    const clientTrace = diagnosisTrace(client, rid)
    assert.equal(clientTrace.questions.find((q) => q.qid === 'T1')!.competitors.length, 0)

    // 监测频率计划：仅运营可修改
    assert.equal(getDiagnosisSchedule(operator).frequency, 'manual')
    assert.throws(() => saveDiagnosisSchedule(client, { frequency: 'weekly', note: 'test' }))
    saveDiagnosisSchedule(operator, { frequency: 'biweekly', note: '每两周人工复测' })
    assert.equal(getDiagnosisSchedule(operator).frequency, 'biweekly')
    assert.equal(getDiagnosisSchedule(operator).note, '每两周人工复测')

    // 本地咨询线索：成员可提交，仅运营可查
    const leadId = submitLead(client, {
      contact: '陈总监',
      company: '星河示例科技',
      phone: 'demo-wechat-01',
      tier: 'flagship',
      note: '关注竞品对比与复测日历',
    })
    assert.ok(leadId.startsWith('LEAD'))
    assert.throws(() => listLeads(client))
    const leads = listLeads(operator)
    assert.equal(leads.length, 1)
    assert.equal(leads[0].company, '星河示例科技')
    assert.equal(leads[0].tier, 'flagship')
  } finally {
    env.db.close()
  }
})
