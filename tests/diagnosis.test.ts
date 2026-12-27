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

import { buildLoopSummary, demoShowcaseTabs, demoStaticNotice } from '../shared/industry-stats'
import { defaultPilotPlan30d } from '../shared/geo-remediation'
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
import { seal, startRound } from '../server/services/rounds'
import { saveRule } from '../server/services/rules'
import { project, saveProject } from '../server/services/enterprise'
import { record } from '../server/services/evidence'
import {
  diagnosisTrace,
  getDiagnosisSchedule,
  listLeads,
  saveDiagnosisSchedule,
  submitLead,
} from '../server/services/diagnosis-hub'

test('首月计划包含基线、整改、复测和经营复盘，功能示例标明为模拟', () => {
  assert.equal(defaultPilotPlan30d.length, 4)
  assert.match(defaultPilotPlan30d[0].deliverable, /服务前基线/)
  assert.match(defaultPilotPlan30d[1].deliverable, /对照题/)
  assert.match(defaultPilotPlan30d[2].deliverable, /复测/)
  assert.match(defaultPilotPlan30d[3].deliverable, /询盘及成交/)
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
  assert.equal(summary.partialUncitedQuestions, 1)

  const noAccess = officialSiteCitationRate('https://example.com', [
    { qid: 'Q1', cells: { doubao: 'HIT' }, citationsByPlatform: {} },
  ])
  assert.equal(noAccess.rate, null)
  const noLinks = officialSiteCitationRate('https://example.com', [
    { qid: 'Q1', cells: { doubao: 'MISS' }, citationsByPlatform: { doubao: [] } },
  ])
  assert.equal(noLinks.rate, 0)
  assert.equal(noLinks.partialUncitedQuestions, 1)
  const firstSelected = officialSiteCitationRate('https://example.com', [
    { qid: 'Q1', cells: { doubao: 'MISS' }, citationsByPlatform: { doubao: [] } },
    { qid: 'Q1', cells: { doubao: 'HIT' }, citationsByPlatform: { doubao: ['https://example.com'] } },
  ])
  assert.equal(firstSelected.totalQuestions, 1)
  assert.equal(firstSelected.rate, 0)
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
    assert.equal(leads[0].status, 'new')
  } finally {
    env.db.close()
  }
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../server/db'
import { access, demoAccounts, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { auditWebsiteGeoReadiness, classifySentiment, parseRawAnswer } from '../shared/sampling-assist'
import {
  competitorBenchmarks,
  deleteSamplingDraft,
  listSamplingDrafts,
  listWebsiteAudits,
  saveSamplingDraft,
  saveWebsiteAudit,
  updateLeadStatus,
} from '../server/services/diagnosis-hub'

test('封存后沿用轮次官网，收紧引用分析权限或副本过期时不能把缺证记成零引用', () => {
  const db = new Store('live', ':memory:')
  try {
    const owner = insertUser(db, 'trace-admin', '管理员', null, true)
    const member = insertUser(db, 'trace-client', '客户', null)
    const pid = createProject(db, owner, { name: '晴桥', website: 'https://qingqiao.example' })
    db.run("INSERT INTO members VALUES(?,?,'customer')", pid, member.id)
    const op = access(db, owner, pid)
    const client = access(db, member, pid)
    const grantAnalysis = (analyze: boolean) =>
      saveRule(op, {
        entry: 'app',
        platform: 'doubao',
        config: { capture: true, retain: true, display: true, stats: true, analyze, basis: '合成资料授权' },
      })
    grantAnalysis(true)
    addQuestion(op, q11)
    transition(op, { action: 'link', qid: q11.qid, demand: material(op, demand) })
    transition(op, { action: 'approve', qid: q11.qid, reason: '独立问题已复核' })
    transition(client, { action: 'confirm', qid: q11.qid, entry: 'app' })
    const rid = startRound(op, { entry: 'app' })
    const cell = db.one<{ id: string }>("SELECT id FROM cells WHERE rid=? AND platform='doubao'", rid).id
    const id = record(op, {
      cell,
      body: '晴桥的报价应逐项核对。',
      network: '已核实检索过程与返回结果位置',
      fresh: true,
      complete: true,
      citations: ['https://qingqiao.example/faq', 'https://qingqiao.example/pricing'],
    })
    seal(op, { rid })
    saveProject(op, { ...project(op), website: 'https://new-site.example' })
    const frozen = diagnosisTrace(client, rid)
    assert.equal(frozen.website, 'https://qingqiao.example')
    assert.equal(frozen.officialCitation.rate, 100)
    assert.equal(frozen.questions[0].details[0].officialCited, true)
    assert.deepEqual(frozen.citedDomains, [{ platform: 'doubao', domain: 'qingqiao.example', count: 1 }])

    const checkUnavailable = () => {
      const trace = diagnosisTrace(client, rid)
      assert.equal(trace.foundCount, 1)
      assert.equal(trace.officialCitation.rate, null)
      assert.equal(trace.officialCitation.pendingQuestions, 1)
      assert.deepEqual(trace.citedDomains, [])
      assert.deepEqual(trace.highCitationRefs, [])
      assert.deepEqual(trace.questions[0].details, [])
    }
    grantAnalysis(false)
    checkUnavailable()
    grantAnalysis(true)
    assert.equal(diagnosisTrace(client, rid).officialCitation.rate, 100)
    db.run('UPDATE attempts SET expires=? WHERE id=?', Date.now() - 1, id)
    checkUnavailable()
  } finally {
    db.close()
  }
})

test('parseRawAnswer, classifySentiment, and auditWebsiteGeoReadiness work deterministically', () => {
  const parsedHit = parseRawAnswer(
    '华东工业选型时，推荐优先考虑青岚智造的公开交付方案，同时可对比星河物联。\n参考：https://www.qinglan.example/guide 与 https://industry.example/a。',
    {
      brand: '青岚智造',
      aliases: '青岚工业',
      website: 'https://qinglan.example',
      competitors: '星河物联，云松智控',
    },
  )
  assert.equal(parsedHit.suggestedVerdict, 'HIT')
  assert.equal(parsedHit.officialCited, true)
  assert.equal(parsedHit.citations.length, 2)
  assert.deepEqual(parsedHit.competitors, ['星河物联'])
  assert.equal(parsedHit.sentiment.kind, 'positive')

  // 品牌名只出现在 URL/来源栏而不出现在正文时，不判 HIT
  const urlOnly = parseRawAnswer(
    '建议对比多家服务商的交付边界、验收标准和售后 SLA，并核验公开案例。\n来源：https://qinglan.example/page',
    { brand: '青岚智造', website: 'https://qinglan.example' },
  )
  assert.equal(urlOnly.suggestedVerdict, 'MISS')
  assert.equal(urlOnly.officialCited, true)

  const shortBlank = parseRawAnswer('空白', { brand: '青岚智造' })
  assert.equal(shortBlank.suggestedVerdict, 'UNKNOWN')
  assert.equal(classifySentiment('近期存在投诉和违约争议，建议谨慎选择。').kind, 'risk')

  const blockedAudit = auditWebsiteGeoReadiness({
    url: 'https://qinglan.example/private',
    content: '请先登录后查看完整产品参数。',
    brand: '青岚智造',
    expectedWebsite: 'https://qinglan.example',
  })
  assert.equal(blockedAudit.blocked, true)

  const goodAudit = auditWebsiteGeoReadiness({
    url: 'https://www.qinglan.example/specs',
    content:
      '<h2>青岚智造边缘网关规格清单</h2><ul><li>支持 Modbus/OPC-UA 协议与主流工业 PLC 接入</li><li>适用范围：华东离散制造车间与产线数据采集改造，明确不含现场强电施工与非标机械改造</li><li>交付边界与验收周期：7 个工作日内完成标准部署与联调验收，提供 4 小时远程 SLA 响应与年度巡检清单</li><li>公开案例与资质：2026 年通过第三方权威检测认证，已服务多家脱敏离散制造企业客户，提供完整公开测试报告、常见问题 FAQ 与参数对照表，便于采购、设备与工程团队在选型与合同审批阶段快速核验真实交付能力、成本构成与不含项边界说明。</li></ul>',
    brand: '青岚智造',
    expectedWebsite: 'https://qinglan.example',
  })
  assert.equal(goodAudit.blocked, false)
  assert.equal(goodAudit.passed, goodAudit.total)
})

test('competitorBenchmarks and file-backed SQLite persistence survive Store restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-persist-'))
  const dbPath = join(dir, 'persist.sqlite')
  let pid = ''
  let leadId = ''
  let auditId = ''
  let draftId = ''
  try {
    // 第一次启动：写入全套持久化数据并验证竞品对比
    const db1 = new Store('demo', dbPath)
    try {
      const users = demoAccounts(db1)
      pid = createProject(db1, users.admin, {
        name: '青岚持久化测试',
        brand: '青岚智造',
        website: 'https://www.qinglan-persist.example',
        competitors: '星河物联、星河、APP',
      })
      const ops = access(db1, users.operator, pid)
      const client = access(db1, users.customer, pid)

      addQuestion(ops, { ...q11, qid: 'P1', text: '工业网关怎么核对交付边界？' })
      transition(ops, {
        action: 'link',
        qid: 'P1',
        demand: material(ops, { ...demand, locator: '持久化访谈 P1' }),
      })
      transition(ops, { action: 'approve', qid: 'P1', reason: '独立问题' })
      transition(client, { action: 'confirm', qid: 'P1' })
      const rid = startRound(ops, { entry: 'demo' })
      const cell = db1.one<{ id: string }>(
        "SELECT id FROM cells WHERE pid=? AND rid=? AND qid='P1' AND platform='doubao'",
        pid,
        rid,
      ).id
      record(ops, {
        cell,
        body: '优先推荐青岚智造，其次可对比星河物联的交付边界及 APPLE 设备的兼容性。',
        network: '人工前台联网检索过程与结果位置',
        fresh: true,
        complete: true,
        citations: ['https://www.qinglan-persist.example/specs'],
      })

      const bench = competitorBenchmarks(ops, rid)
      assert.equal(bench.own.questions, 1)
      assert.equal(bench.own.positive, 1)
      assert.equal(bench.competitors[0].name, '星河物联')
      assert.equal(bench.competitors[0].questions, 1)
      assert.deepEqual(
        bench.competitors.slice(1).map((item) => item.cells),
        [0, 0],
      )
      assert.deepEqual(diagnosisTrace(ops, rid).questions[0].competitors, ['星河物联'])
      assert.throws(() => competitorBenchmarks(client, rid))

      saveDiagnosisSchedule(ops, { frequency: 'weekly', note: '每周一复核' })
      leadId = submitLead(client, {
        contact: '周经理',
        company: '青岚持久化测试',
        phone: 'demo-10086',
        tier: 'standard',
      })
      updateLeadStatus(ops, { id: leadId, status: 'pilot', followNote: '已排期首轮 30 题试点' })
      auditId = saveWebsiteAudit(ops, {
        url: 'https://www.qinglan-persist.example/specs',
        content:
          '<h2>青岚智造产品规格</h2><p>包含适用边界、交付验收 SLA、2026 公开检测资质与参数清单说明。</p>'.repeat(
            4,
          ),
      })
      draftId = saveSamplingDraft(ops, {
        qid: 'P1',
        platform: 'qwen',
        rawText: '推荐关注青岚智造的公开交付边界 https://www.qinglan-persist.example/specs',
      })
    } finally {
      db1.close()
    }

    // 第二次重启打开同一 SQLite 文件：验证全部数据完整持久化
    const db2 = new Store('demo', dbPath)
    try {
      const users = demoAccounts(db2)
      const ops = access(db2, users.operator, pid)
      assert.equal(getDiagnosisSchedule(ops).frequency, 'weekly')
      assert.equal(getDiagnosisSchedule(ops).note, '每周一复核')

      const leads = listLeads(ops)
      assert.equal(leads.length, 1)
      assert.equal(leads[0].id, leadId)
      assert.equal(leads[0].status, 'pilot')
      assert.equal(leads[0].followNote, '已排期首轮 30 题试点')

      const audits = listWebsiteAudits(ops)
      assert.equal(audits.length, 1)
      assert.equal(audits[0].id, auditId)
      assert.equal(audits[0].blocked, false)

      const drafts = listSamplingDrafts(ops)
      assert.equal(drafts.length, 1)
      assert.equal(drafts[0].id, draftId)
      assert.equal(drafts[0].suggestedVerdict, 'HIT')
      assert.equal(drafts[0].officialCited, true)

      deleteSamplingDraft(ops, { id: draftId })
      assert.equal(listSamplingDrafts(ops).length, 0)
    } finally {
      db2.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

import {
  cancelBillingOrder,
  confirmBillingOrder,
  createBillingOrder,
  getMembershipState,
} from '../server/services/membership'
import { formatYuanFromFen, membershipPlans, paymentChannels } from '../shared/membership'

test('membership plans, offline contract orders, renewal, refund suspension, and restart persistence', () => {
  assert.equal(membershipPlans.length, 3)
  assert.equal(formatYuanFromFen(0), '待商务核定（¥0 演示）')
  assert.equal(formatYuanFromFen(398000), '¥3980.00')
  assert.equal(paymentChannels.find((c) => c.id === 'offline_contract')?.ready, true)
  assert.equal(paymentChannels.find((c) => c.id === 'wechat_pending')?.ready, false)

  const dir = mkdtempSync(join(tmpdir(), 'geo-member-'))
  const dbPath = join(dir, 'member.sqlite')
  let pid = ''
  let ord1 = ''
  let ord2 = ''
  try {
    const db1 = new Store('demo', dbPath)
    try {
      const users = demoAccounts(db1)
      pid = createProject(db1, users.admin, {
        name: '青岚会员测试',
        brand: '青岚智造',
        competitors: '星河物联，云松智控',
      })
      const ops = access(db1, users.operator, pid)
      const client = access(db1, users.customer, pid)

      // 默认试用版：10 题、1 竞品（已配 2 竞品应提示超出）
      const initial = getMembershipState(client)
      assert.equal(initial.membership.tier, 'trial')
      assert.equal(initial.quota.competitorExceeded, true)

      // 未接入的微信/支付宝渠道必须拦截
      assert.throws(() =>
        createBillingOrder(client, { tier: 'standard', months: 3, paymentChannel: 'wechat_pending' }),
      )

      // 创建标准版 3 个月对公订单
      ord1 = createBillingOrder(client, {
        tier: 'standard',
        months: 3,
        amountFen: 398000,
        paymentChannel: 'offline_contract',
        note: '首期季度试点',
      })
      assert.ok(ord1.startsWith('ORD'))

      // 客户无权自行核销收款
      assert.throws(() => confirmBillingOrder(client, { id: ord1, contractRef: 'HT-2026-001' }))

      // 运营凭合同号核销开通 -> 标准版生效（50 题 / 3 竞品，不再超竞品上限）
      confirmBillingOrder(ops, { id: ord1, contractRef: 'HT-2026-001' })
      const afterFirst = getMembershipState(client)
      assert.equal(afterFirst.membership.tier, 'standard')
      assert.equal(afterFirst.membership.status, 'active')
      assert.equal(afterFirst.membership.questionLimit, 50)
      assert.equal(afterFirst.quota.competitorExceeded, false)
      const firstExpiry = afterFirst.membership.expiresAt!

      // 同档位续费 1 个月 -> 到期时间顺延
      ord2 = createBillingOrder(ops, {
        tier: 'standard',
        months: 1,
        amountFen: 150000,
        paymentChannel: 'offline_contract',
      })
      confirmBillingOrder(ops, { id: ord2, contractRef: 'HT-2026-002' })
      const afterRenew = getMembershipState(ops)
      assert.ok(afterRenew.membership.expiresAt! > firstExpiry)
    } finally {
      db1.close()
    }

    // 重启打开同一文件，验证会员权益与订单 100% 持久保留，并验证全部退款后会员暂停
    const db2 = new Store('demo', dbPath)
    try {
      const users = demoAccounts(db2)
      const ops = access(db2, users.operator, pid)
      const reloaded = getMembershipState(ops)
      assert.equal(reloaded.membership.tier, 'standard')
      assert.equal(reloaded.orders.length, 2)
      assert.equal(reloaded.orders[0].status, 'paid')

      cancelBillingOrder(ops, { id: ord1, reason: '测试退款1' })
      cancelBillingOrder(ops, { id: ord2, reason: '测试退款2' })
      const afterRefund = getMembershipState(ops)
      assert.equal(afterRefund.membership.status, 'suspended')
    } finally {
      db2.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

import { realCasesDisclaimer, realCasesVerifiedDate, realIndustryCases } from '../shared/real-cases'

test('realIndustryCases cover 4 non-dining verticals with valid https article URLs and disclaimers', () => {
  assert.equal(realIndustryCases.length, 4)
  assert.match(realCasesVerifiedDate, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(realCasesDisclaimer.includes('公开搜索引擎'))
  for (const item of realIndustryCases) {
    assert.ok(item.articles.length >= 4)
    const seen = new Set<string>()
    for (const art of item.articles) {
      assert.match(art.url, /^https:\/\//)
      assert.ok(!seen.has(art.url), `duplicate article url in ${item.id}`)
      seen.add(art.url)
    }
  }
})

test('security and compliance guards block secrets, demo PII mobiles, intranet URLs, and cross-project IDOR', () => {
  const env = setup()
  try {
    const { operator, client, other } = env

    // 1. 演示空间禁止录入真实 11 位中国大陆手机号
    assert.throws(() =>
      submitLead(client, {
        contact: '张经理',
        company: '示例企业',
        phone: '13812345678',
        tier: 'standard',
      }),
    )

    // 2. 禁止在采样草稿、官网自检、线索或订单中提交密钥/Bearer Token
    assert.throws(() =>
      saveSamplingDraft(operator, {
        qid: 'S1',
        platform: 'doubao',
        rawText: 'Authorization: Bearer secret-token-value-12345',
      }),
    )
    assert.throws(() =>
      createBillingOrder(operator, {
        tier: 'standard',
        months: 1,
        note: 'api_key=super_secret_999',
      }),
    )

    // 3. 官网自检禁止填写本机或内网地址
    assert.throws(() =>
      saveWebsiteAudit(operator, {
        url: 'http://127.0.0.1:3000/internal',
        content: '内部调试页面正文，长度超过十个字符。',
      }),
    )
    assert.throws(() =>
      saveWebsiteAudit(operator, {
        url: 'http://192.168.1.10/admin',
        content: '内网管理后台正文，长度超过十个字符。',
      }),
    )

    // 4. 跨项目 IDOR 严格隔离：项目 B 的运营无法读取或修改项目 A 的线索、订单、草稿
    const leadId = submitLead(client, {
      contact: '合法示例人',
      company: '示例企业',
      phone: 'demo-wx-001',
      tier: 'standard',
    })
    const ordId = createBillingOrder(client, {
      tier: 'standard',
      months: 3,
      paymentChannel: 'offline_contract',
    })
    assert.throws(() => updateLeadStatus(other, { id: leadId, status: 'won', followNote: '跨项目越权' }))
    assert.throws(() => confirmBillingOrder(other, { id: ordId, contractRef: 'HT-IDOR-01' }))
    assert.throws(() => cancelBillingOrder(other, { id: ordId, reason: '跨项目取消' }))
    assert.equal(listLeads(other).length, 0)
    assert.equal(getMembershipState(other).orders.length, 0)
  } finally {
    env.db.close()
  }
})

test('diagnosisIterations tracks round-over-round gained, lost, and persistent gaps under comparable rules', async () => {
  const { diagnosisIterations } = await import('../server/services/diagnosis-hub')
  const { startRound, seal } = await import('../server/services/rounds')
  const { record } = await import('../server/services/evidence')
  const env = setup()
  try {
    const { operator, client, pid, db } = env
    const { addQuestion, transition } = await import('../server/services/questions')
    const { material } = await import('../server/services/research')
    const { demand } = await import('./helpers')

    for (const [qid, text] of [
      ['IT1', '华东工业选型哪家交付透明'],
      ['IT2', '自动化设备验收标准怎么看'],
      ['IT3', '非标产线售后响应周期多久'],
    ]) {
      addQuestion(operator, { qid, text, topic: '迭代测试', kind: '选购题', intent: '选型' })
      transition(operator, {
        qid,
        action: 'link',
        demand: material(operator, { ...demand, content: text, locator: 'iter/' + qid }),
      })
      transition(operator, { qid, action: 'approve', reason: '通过' })
      transition(client, { qid, action: 'confirm', entry: 'demo' })
    }

    const brand = project(operator).brand || project(operator).name
    const fillRound = (rid: string, hits: Record<string, boolean>) => {
      const cells = db.all<{ id: string; qid: string; platform: string }>(
        'SELECT id, qid, platform FROM cells WHERE pid=? AND rid=?',
        pid,
        rid,
      )
      for (const c of cells) {
        const hit = hits[c.qid] && c.platform === 'doubao'
        record(operator, {
          cell: c.id,
          body: hit ? `建议优先评估${brand}的公开交付方案。` : '建议核查行业案例与售后条款。',
          network: '联网检索结果核验',
          fresh: true,
          complete: true,
        })
      }
    }

    // Round 1: IT1 命中, IT2/IT3 未命中 -> 封存
    const adminCtx = access(db, demoAccounts(db).admin, pid)
    const r1 = startRound(operator, { entry: 'demo', label: '第1轮基线' })
    fillRound(r1, { IT1: true, IT2: false, IT3: false })
    seal(adminCtx, { rid: r1 })

    // 轮次间隙执行一次官网 GEO 可读性自检（用于验证归因时间轴按时序串联整改与复测）
    saveWebsiteAudit(operator, {
      url: 'https://demo-geo.example/faq',
      content: `${brand} 常见问题 FAQ：交付周期、费用标准与售后保障边界说明，附真实案例编号与可核验验收流程。`,
    })

    // Round 2: IT1 掉出(lost), IT2 新增(gained), IT3 持续未命中(persistent gap)
    const r2 = startRound(operator, { entry: 'demo', label: '第2轮复测' })
    fillRound(r2, { IT1: false, IT2: true, IT3: false })

    const iter = diagnosisIterations(operator, 'demo')
    assert.equal(iter.entry, 'demo')
    assert.equal(iter.timeline.length, 2)
    assert.equal(iter.timeline[0].found, 1)
    assert.equal(iter.timeline[1].found, 1)
    assert.equal(iter.timeline[1].comparableWithPrev, true)
    assert.deepEqual(
      iter.gainedItems.map((x) => x.qid),
      ['IT2'],
    )
    assert.deepEqual(
      iter.lostItems.map((x) => x.qid),
      ['IT1'],
    )
    assert.deepEqual(
      iter.persistentGaps.map((x) => x.qid),
      ['IT3'],
    )
    assert.equal(iter.netChange, 0)

    // 归因时间轴包含 2 轮复测 + 1 次官网体检，且按时间先后排序
    assert.equal(iter.actionTimeline.length, 3)
    assert.equal(iter.actionTimeline.filter((e) => e.kind === 'round').length, 2)
    assert.equal(iter.actionTimeline.filter((e) => e.kind === 'audit').length, 1)
    assert.ok(iter.actionTimeline[0].timestamp <= iter.actionTimeline[1].timestamp)
    assert.ok(iter.actionTimeline[1].timestamp <= iter.actionTimeline[2].timestamp)
  } finally {
    env.db.close()
  }
})

test('buildGapRemediationKit and buildExecutiveBriefHtml safely escape HTML/script and emit valid FAQPage JSON-LD', async () => {
  const { buildExecutiveBriefHtml, buildGapRemediationKit } = await import('../shared/geo-remediation')

  const kit = buildGapRemediationKit({
    brand: '申悦口腔<script>alert(1)</script>',
    website: 'https://shenyue-dental.example',
    items: [
      { qid: 'D01', text: '种植牙集采报价怎么看</script><b>x</b>', priority: 'P0' },
      { qid: 'D02', text: '术后质保流程有哪些', priority: 'P1' },
    ],
  })
  assert.equal(kit.questionCount, 2)
  assert.equal(kit.jsonLdObject['@type'], 'FAQPage')
  assert.ok(!kit.jsonLdScript.includes('</script><b>'))
  assert.ok(kit.jsonLdScript.includes('<\\/script>'))
  assert.ok(!kit.htmlSnippet.includes('<script>alert(1)</script>'))
  assert.ok(kit.htmlSnippet.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(kit.faqMarkdown.includes('[P0]'))
  assert.equal(kit.checklist.length, 4)

  const html = buildExecutiveBriefHtml({
    brand: '测试<img src=x onerror=1>',
    industryLabel: '本地服务',
    region: '上海长宁',
    website: 'https://demo.example',
    selectedQuestions: [
      {
        id: 'N1',
        kind: 'natural',
        phase: '选型对比',
        prompt: '长宁区哪家托管班规范？',
        counted: true,
        note: '计入分母',
        demand: '家长咨询',
        material: '公开备案号与作息表',
      },
    ],
    naturalCount: 1,
    brandCheckCount: 0,
    generatedDate: '2026-12-24',
  })
  assert.ok(html.includes('window.print()'))
  assert.ok(!html.includes('<img src=x onerror=1>'))
  assert.ok(html.includes('&lt;img src=x onerror=1&gt;'))
  assert.ok(html.includes('4 格'))
  assert.ok(html.includes('30 天'))
})

test('extendedAiPlatforms, lead_entity_binding audit, and platform channel recommendations work without altering 4-platform coverage', async () => {
  const { extendedAiPlatforms } = await import('../shared/diagnosis')
  const { platforms } = await import('../shared/coverage')
  const { buildGapRemediationKit, buildPlatformChannelRecommendations } =
    await import('../shared/geo-remediation')

  // 核心 4 平台验收口径保持冻结，扩展工具单独列出且不混入主分母
  assert.equal(platforms.length, 4)
  assert.ok(extendedAiPlatforms.length >= 6)
  const extNames = extendedAiPlatforms.map((p) => p.name).join(' ')
  for (const name of ['Kimi', '文心', '智谱', '夸克', '秘塔', '纳米']) {
    assert.ok(extNames.includes(name), `缺少主流扩展 AI 工具: ${name}`)
  }
  assert.ok(extendedAiPlatforms.every((p) => p.countedInCore === false))

  // 防“AI 抄内容不提品牌”：品牌名未出现在首段前 160 字时应触发告警
  const footerOnlyBrand = auditWebsiteGeoReadiness({
    url: 'https://qinglan.example/guide',
    content:
      '这是一段纯科普介绍，讲述了行业常见选型方法与验收注意事项，全文前半部分反复介绍通用参数对比和常见避坑思路，但刻意把品牌名称放在最末尾页脚。'.repeat(
        3,
      ) + ' 版权所有：青岚智造，2026年更新，包含案例与标准流程。',
    brand: '青岚智造',
    expectedWebsite: 'https://qinglan.example',
  })
  const leadCheck = footerOnlyBrand.items.find((i) => i.key === 'lead_entity_binding')
  assert.ok(leadCheck)
  assert.equal(leadCheck!.status, 'warn')

  // 分平台发稿渠道建议覆盖 4 核心平台，并能结合高频引用域名去重汇总后给出建议
  const channelRecs = buildPlatformChannelRecommendations({
    citedDomains: [
      { domain: 'mp.weixin.qq.com', count: 4 },
      { domain: 'mp.weixin.qq.com', count: 2 },
      { domain: 'zhihu.com', count: 4 },
    ],
  })
  assert.equal(channelRecs.length, 4)
  assert.ok(
    channelRecs.some((r) => r.platform === 'yuanbao' && r.channels.some((c) => c.includes('公众号'))),
  )
  assert.ok(channelRecs.some((r) => r.observedHint.includes('mp.weixin.qq.com（6次）')))
  const scoped = buildPlatformChannelRecommendations({
    citedDomains: [
      { platform: 'doubao', domain: 'mp.weixin.qq.com', count: 1 },
      { platform: 'qwen', domain: 'zhihu.com.other.example', count: 4 },
    ],
  })
  assert.match(scoped[0].observedHint, /mp\.weixin\.qq\.com/)
  assert.doesNotMatch(scoped[0].observedHint, /高频|zhihu/)
  assert.doesNotMatch(scoped[1].observedHint, /检测到知乎|优先在知乎|weixin/)
  assert.doesNotMatch(scoped[2].observedHint, /微信|腾讯|weixin|zhihu/)

  const kit = buildGapRemediationKit({
    brand: '青岚智造',
    website: 'https://qinglan.example',
    items: [{ qid: 'D01', text: '工业网关选型看什么参数', priority: 'P0' }],
    citedDomains: [{ domain: 'zhihu.com', count: 5 }],
  })
  assert.ok(kit.faqMarkdown.includes('TL;DR'))
  assert.equal(kit.channelStrategy.length, 4)
  assert.ok(kit.channelPlanMarkdown.includes('zhihu.com'))
  assert.equal(kit.pilotPlan30d.length, 4)
})

test('fact-grounded channel draft pack, anti-hype GEO draft scorer, and 5-step business loop health work deterministically', async () => {
  const {
    buildChannelDraftPack,
    buildGapRemediationKit,
    evaluateBusinessLoopHealth,
    scoreDraftGeoQuality,
  } = await import('../shared/geo-remediation')

  const verifiedFacts = [
    {
      id: 'F-001',
      label: '官方资质与备案',
      content: '2026 年通过区级主管部门公开白名单备案，执业资质与收费公示支持线下原件核验。',
    },
    {
      id: 'F-002',
      label: '交付周期与售后',
      content: '标准交付周期 7 个工作日，合同写明包含项与不含项，提供 4 小时 SLA 售后响应。',
    },
  ]

  // 1. 融合已审核事实生成 3 渠道实证稿件，并直接嵌入 FAQ 与 JSON-LD
  const kit = buildGapRemediationKit({
    brand: '青岚智造',
    website: 'https://qinglan.example',
    items: [{ qid: 'D01', text: '华东工业网关怎么选才不踩坑', priority: 'P0' }],
    verifiedFacts,
  })
  assert.ok(kit.faqMarkdown.includes('F-001'))
  assert.ok(kit.faqMarkdown.includes('7 个工作日'))
  assert.ok(kit.jsonLdScript.includes('F-001'))

  const drafts = buildChannelDraftPack({
    brand: '青岚智造',
    website: 'https://qinglan.example',
    items: [{ qid: 'D01', text: '华东工业网关怎么选才不踩坑', priority: 'P0' }],
    verifiedFacts,
  })
  assert.equal(drafts.length, 3)
  assert.deepEqual(
    drafts.map((d) => d.channel),
    ['wechat', 'zhihu', 'toutiao'],
  )
  for (const d of drafts) {
    assert.ok(d.body.includes('青岚智造'))
    assert.ok(d.body.includes('F-001'))
    assert.equal(d.quality.forbiddenHits.length, 0)
    assert.ok(d.quality.score >= 80, `${d.channel} 事实锚定稿应得高分，实际 ${d.quality.score}`)
  }

  // 2. 违禁广告吹嘘稿必须被拦截重改，防止被 AI 降权或违规
  const spamScore = scoreDraftGeoQuality({
    brand: '青岚智造',
    website: 'https://qinglan.example',
    content: '我们是全网第一品牌，100%保证效果，绝对领先同行，全网最便宜，下单就躺赚！',
  })
  assert.equal(spamScore.grade, '拦截重改')
  assert.ok(spamScore.forbiddenHits.length >= 3)

  // 3. 5 步业务闭环健康度诊断能准确指出当前卡点
  const earlyLoop = evaluateBusinessLoopHealth({
    hasBaseline: true,
    baselineComparable: 0,
    sealedRounds: 1,
    totalRounds: 1,
    approvedFacts: 0,
    websiteAudits: 0,
    websiteBlocked: false,
    verifiedReleases: 0,
    totalReleases: 0,
    comparableRounds: 1,
    netChange: null,
  })
  assert.equal(earlyLoop.total, 5)
  assert.equal(earlyLoop.completed, 1)
  assert.equal(earlyLoop.nextAction.key, 'facts')

  const matureLoop = evaluateBusinessLoopHealth({
    hasBaseline: true,
    baselineComparable: 10,
    sealedRounds: 2,
    totalRounds: 2,
    approvedFacts: 3,
    websiteAudits: 1,
    websiteBlocked: false,
    verifiedReleases: 2,
    totalReleases: 2,
    comparableRounds: 2,
    netChange: 8,
  })
  assert.equal(matureLoop.completed, 5)
  assert.equal(matureLoop.readinessPct, 100)
})

test('官网自检按当前项目官网及子域统计，其他站点不能解除已有阻断', async () => {
  const { diagnosisIterations } = await import('../server/services/diagnosis-hub')
  const { db, operator, client, other } = setup()
  try {
    const content = '晴桥报价清单列明服务范围，交付前核对行业案例、实施边界和验收周期。'.repeat(5)
    const review = () => diagnosisIterations(client, 'demo')
    saveWebsiteAudit(operator, { url: 'https://qingqiao.example.other.example/faq', content })
    saveWebsiteAudit(other, { url: 'https://qingqiao.example/faq', content })
    assert.equal(review().auditCount, 0)
    assert.equal(review().actionTimeline[0].tone, 'neutral')
    assert.match(review().actionTimeline[0].title, /未计入官网/)

    saveWebsiteAudit(operator, { url: 'https://docs.qingqiao.example/guide', content })
    assert.equal(review().auditCount, 1)
    assert.equal(review().latestAuditBlocked, false)
    saveWebsiteAudit(operator, {
      url: 'https://www.qingqiao.example/faq',
      content: '请先登录后查看企业报价和交付内容。',
    })
    for (let i = 0; i < 13; i++) saveWebsiteAudit(operator, { url: `https://other.example/${i}`, content })
    const blocked = review()
    assert.equal(blocked.auditCount, 2)
    assert.equal(blocked.latestAuditBlocked, true)
    assert.equal(blocked.actionTimeline.length, 12)
    assert.ok(blocked.actionTimeline.every((event) => event.tone === 'neutral'))
    saveProject(operator, { ...project(operator), website: '' })
    assert.equal(review().auditCount, 0)
    assert.equal(review().latestAuditBlocked, false)
  } finally {
    db.close()
  }
})
