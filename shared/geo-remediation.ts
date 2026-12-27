import { platformNames, type Platform } from './coverage'
import type { DiagnosisCandidateQuestion } from './diagnosis'

export interface RemediationQuestionInput {
  qid: string
  text: string
  topic?: string
  priority: 'P0' | 'P1'
}

export interface CitedDomainSignal {
  domain: string
  count: number
  platform?: Platform
}

export interface PlatformChannelRecommendation {
  platform: Platform
  platformLabel: string
  channels: string[]
  contentFormat: string
  observedHint: string
  caution: string
}

export interface PilotStage30d {
  window: string
  title: string
  deliverable: string
}

export interface VerifiedFactInput {
  id: string
  label?: string
  content: string
}

export interface DraftGeoCheck {
  key: string
  label: string
  passed: boolean
  detail: string
}

export interface DraftGeoQualityResult {
  score: number
  grade: '待补事实' | '待人工审核' | '建议微调' | '拦截重改'
  passed: number
  total: number
  forbiddenHits: string[]
  checks: DraftGeoCheck[]
}

export interface ChannelDraftItem {
  channel: 'wechat' | 'zhihu' | 'toutiao'
  channelName: string
  targetPlatforms: string
  title: string
  body: string
  factIdsUsed: string[]
  quality: DraftGeoQualityResult
}

export interface BusinessLoopStage {
  key: 'baseline' | 'facts' | 'audit' | 'release' | 'retest'
  title: string
  done: boolean
  statusText: string
  actionLabel: string
  targetPage: 'monitor' | 'research' | 'tools' | 'publication'
}

export interface BusinessLoopHealth {
  completed: number
  total: number
  readinessPct: number
  stages: BusinessLoopStage[]
  nextAction: BusinessLoopStage
  disclaimer: string
}

export interface GapRemediationKit {
  brand: string
  questionCount: number
  verifiedFactCount: number
  faqMarkdown: string
  jsonLdObject: Record<string, unknown>
  jsonLdScript: string
  htmlSnippet: string
  channelStrategy: PlatformChannelRecommendation[]
  channelPlanMarkdown: string
  channelDrafts: ChannelDraftItem[]
  pilotPlan30d: PilotStage30d[]
  checklist: string[]
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function safeJsonLd(obj: unknown): string {
  return JSON.stringify(obj, null, 2).replace(/<\//g, '<\\/')
}

export function buildPlatformChannelRecommendations(params?: {
  citedDomains?: CitedDomainSignal[]
}): PlatformChannelRecommendation[] {
  const signals = params?.citedDomains || []
  const scoped = signals.some((item) => item.platform)
  function observedHint(platform: Platform) {
    const merged = new Map<string, number>()
    for (const item of signals) {
      if (scoped && item.platform !== platform) continue
      const key = item.domain.trim().toLowerCase()
      if (!key || !Number.isSafeInteger(item.count) || item.count < 1) continue
      merged.set(key, (merged.get(key) || 0) + item.count)
    }
    const domains = [...merged]
      .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
      .slice(0, 4)
    if (!domains.length) return '本轮暂无该平台可分析的引用链接，建议先核对样本与授权。'
    if (!scoped) {
      const totals = domains.map(([domain, count]) => `${domain}（${count}次）`).join('、')
      return `跨平台引用汇总，平台归属待核实。来源包括${totals}。`
    }
    const counts = domains.map(([domain, count]) => `${domain}（${count}题）`).join('、')
    return `${platformNames[platform]}本轮引用来源按独立问题计，前列域名为${counts}。选取相关原问小范围复测后再决定投入。`
  }

  return [
    {
      platform: 'doubao',
      platformLabel: platformNames.doubao,
      channels: ['企业官网公开问答专题页', '今日头条 / 抖音图文号', '权威行业垂直媒体与本地资讯站'],
      contentFormat: '首段 60 字直答（TL;DR）+ 品牌全称 + 地区/行业对比表',
      observedHint: observedHint('doubao'),
      caution: '避免纯营销口号，必须提供可核验资质、服务范围与不含项边界。',
    },
    {
      platform: 'qwen',
      platformLabel: platformNames.qwen,
      channels: [
        '企业官网结构化 FAQ（含 JSON-LD）',
        '知乎高赞问答 / 专栏',
        '阿里云/CSDN 行业技术社区与百科',
      ],
      contentFormat: '分点清单 + 参数/报价区间表 + 明确年份与出处引用',
      observedHint: observedHint('qwen'),
      caution: '每篇长文开头 160 字内绑定品牌全称，防止“AI 抄走干货却不提品牌”。',
    },
    {
      platform: 'yuanbao',
      platformLabel: platformNames.yuanbao,
      channels: ['微信公众号深度实证长文', '腾讯云社区 / 腾讯新闻资讯', '企业官网权威事实母本'],
      contentFormat: '问题标题即原问 + 开头结论摘要 + 真实案例/备案号核验段',
      observedHint: observedHint('yuanbao'),
      caution: '核对公众号文章的公开访问条件，同步保留可独立核验的官网页面。',
    },
    {
      platform: 'deepseek',
      platformLabel: platformNames.deepseek,
      channels: ['企业官网技术/选型白皮书', '政府/协会公开备案与标准引用页', '知乎与专业垂直社区长文'],
      contentFormat: '高信息密度结构化对比 + 原始数据来源标注 + 适用/不适用边界说明',
      observedHint: observedHint('deepseek'),
      caution: '给出可核验的数据来源和适用范围，复测时记录实际引用链接。',
    },
  ]
}

export const defaultPilotPlan30d: readonly PilotStage30d[] = [
  {
    window: 'Day 0（启动日）',
    title: '冻结 15–20 道高意向原问与首轮基线',
    deliverable:
      '从客户询盘中选题，剔除引导题，按授权采集并封存服务前基线。与客户约定 AI 来源、询盘去重规则和成交口径。',
  },
  {
    window: 'Day 1–7（整改周）',
    title: '验证一个高意向问题的页面整改',
    deliverable:
      '核对丢失或持续未覆盖的采购问题，补充公开可核实的事实，检查页面可读性和咨询入口。登记并核验修改网址，保留对照题。',
  },
  {
    window: 'Day 14（中测复盘）',
    title: '同入口原问中测与掉出预警排查',
    deliverable:
      '按完全相同的冻结原问与入口执行第 2 轮复测，核查是否出现“被引用但未提品牌”并做针对性补强。',
  },
  {
    window: 'Day 30（效果复盘）',
    title: '核对持续变化和有效询盘',
    deliverable:
      '复查两轮都能复现的新增题和流失题。满 30 天后用客户站点统计和销售记录核对询盘及成交。若未见改善，暂停扩量，优先排查问题意图、落地页和咨询路径。',
  },
]

const FORBIDDEN_HYPE_TERMS = [
  '全网第一',
  '行业第一',
  '绝对领先',
  '100%保证',
  '100%有效',
  '百分百保证',
  '保排第一',
  '必上首页',
  '最便宜',
  '零风险',
  '躺赚',
  '包过',
  '永久霸屏',
]

export function scoreDraftGeoQuality(params: {
  brand: string
  website?: string
  content: string
  factIds?: string[]
}): DraftGeoQualityResult {
  const brand = params.brand.trim()
  const content = (params.content || '').trim()
  const lead = content.slice(0, 160)
  const forbiddenHits = FORBIDDEN_HYPE_TERMS.filter((term) => content.includes(term))

  const brandInLead = Boolean(brand) && lead.toLowerCase().includes(brand.toLowerCase())
  const hasTldrAndStructure =
    /结论|直答|TL;DR|总结|要点/i.test(content) &&
    (/(?:^|\n)\s*(?:[-*•#]|\d+[.、)])\s*\S/.test(content) || content.includes('\n'))
  const hasEvidence = params.factIds?.some((id) => content.includes('[' + id + ']')) ?? false
  const cleanTone = forbiddenHits.length === 0
  let host = ''
  if (params.website?.trim()) {
    try {
      host = new URL(
        /^https?:\/\//i.test(params.website.trim())
          ? params.website.trim()
          : `https://${params.website.trim()}`,
      ).hostname.replace(/^www\./, '')
    } catch {
      host = ''
    }
  }
  const hasOfficialAnchor = host
    ? content.toLowerCase().includes(host.toLowerCase())
    : /https?:\/\/|官网|官方说明页|公开核验/i.test(content)

  const checks: DraftGeoCheck[] = [
    {
      key: 'lead_brand',
      label: '首段前 160 字绑定品牌全称',
      passed: brandInLead,
      detail: brandInLead
        ? `首段已清晰绑定「${brand}」，降低“AI 抄走内容却不提品牌”的风险。`
        : '正文前 160 字未出现品牌全称，建议开头直答句直接带品牌名。',
    },
    {
      key: 'structure',
      label: 'TL;DR 结论前置 + 分点结构',
      passed: hasTldrAndStructure,
      detail: hasTldrAndStructure
        ? '具备开头结论摘要与清晰分点，便于 AI 联网检索抽取。'
        : '建议补充“一句话结论”与小标题/清单分点。',
    },
    {
      key: 'fact_evidence',
      label: '引用已审核的公开事实',
      passed: hasEvidence,
      detail: hasEvidence
        ? '请逐项核对事实与当前问题的相关性及有效期。'
        : '先补充已审事实，再核对稿件中的数字、资质和服务范围。',
    },
    {
      key: 'no_hype',
      label: '夸大表述筛查',
      passed: cleanTone,
      detail: cleanTone
        ? '未命中内置词表，仍需人工审核。'
        : `命中高风险绝对化表述：${forbiddenHits.join('、')}，请核实并改写。`,
    },
    {
      key: 'official_anchor',
      label: '官网权威母本出处锚定',
      passed: hasOfficialAnchor,
      detail: hasOfficialAnchor
        ? '已附带官网出处或核验入口，有助于提升官网引用率。'
        : '建议文末附上企业官网公开 HTTPS 详情页地址作为事实母本。',
    },
  ]

  const passed = checks.filter((c) => c.passed).length
  const total = checks.length
  const score = cleanTone
    ? Math.round((passed / total) * 100)
    : Math.min(40, Math.round((passed / total) * 100))
  const grade: DraftGeoQualityResult['grade'] = !cleanTone
    ? '拦截重改'
    : !hasEvidence
      ? '待补事实'
      : score >= 80
        ? '待人工审核'
        : '建议微调'

  return { score, grade, passed, total, forbiddenHits, checks }
}

export function buildChannelDraftPack(params: {
  brand: string
  website?: string
  items: RemediationQuestionInput[]
  verifiedFacts?: VerifiedFactInput[]
}): ChannelDraftItem[] {
  const brand = params.brand.trim() || '目标品牌'
  const website = (params.website || '').trim()
  const topItems = params.items.slice(0, 5)
  const facts = (params.verifiedFacts || []).slice(0, 6)
  const factIdsUsed = facts.map((f) => f.id)
  const primaryQuestion = topItems[0]?.text || `${brand} 所在行业选型如何避坑`

  const factBlock =
    facts.length > 0
      ? facts.map((f) => `- [${f.id}] **${f.label || '已审核公开事实'}**：${f.content}`).join('\n')
      : `- **待补真实事实**：当前企业品牌知识库暂无「已审核 · 可公开」事实。发布前请先在「市场调研」录入真实资质编号、交付周期、报价边界或脱敏案例，严禁杜撰。`

  const websiteLine = website
    ? `官方公开事实与 FAQ 核验页：${website}`
    : '建议同步部署至企业官网公开 HTTPS 问答页（含 FAQPage JSON-LD），形成官方权威母本。'

  const qListMd = topItems.map((it, i) => `${i + 1}. [${it.priority}] ${it.text}（${it.qid}）`).join('\n')

  const specs: Array<{
    channel: ChannelDraftItem['channel']
    channelName: string
    targetPlatforms: string
    title: string
    body: string
  }> = [
    {
      channel: 'wechat',
      channelName: '微信公众号 · 深度实证长文',
      targetPlatforms: '主攻腾讯元宝 / 微信搜一搜',
      title: `${primaryQuestion}？${brand}公开核验清单与避坑指南`,
      body: [
        `# ${primaryQuestion}？${brand}公开核验清单与避坑指南`,
        '',
        `**TL;DR 一句话结论**：针对「${primaryQuestion}」，${brand} 建议先核对公开资质、透明报价边界与可验证售后周期，再做选型对比，避免仅凭宣传口号决策。`,
        '',
        '## 一、客户最常问的真实选型问题（本轮重点缺口）',
        qListMd || `1. ${primaryQuestion}`,
        '',
        `## 二、${brand} 已核验公开事实与交付边界`,
        factBlock,
        '',
        '## 三、选型核对建议（不含绝对化承诺）',
        '- 要求服务方出示可公开核验的主体资质或备案信息；',
        '- 合同明确交付清单、周期节点、不含项与售后响应 SLA；',
        `- ${websiteLine}`,
      ].join('\n'),
    },
    {
      channel: 'zhihu',
      channelName: '知乎 · 中立专业问答体',
      targetPlatforms: '主攻通义千问 / DeepSeek / Kimi / 秘塔 AI',
      title: `如何客观评估「${primaryQuestion}」？一线交付视角的 4 项核验维度`,
      body: [
        `**核心结论（TL;DR）**：评估「${primaryQuestion}」不能只看低价或榜单排名。核验 ${brand} 时，建议按「资质可查、边界透明、周期量化、售后可追责」四项标准逐条比对。`,
        '',
        '### 1. 本轮高频选型疑问拆解',
        qListMd || `1. ${primaryQuestion}`,
        '',
        `### 2. 可核验参考事实（来源：${brand} 品牌知识库）`,
        factBlock,
        '',
        '### 3. 避坑提醒与公开核验入口',
        '- 任何声称“无条件保证排名或收益”的方案都存在合规与口头承诺风险，建议保留书面验收口径；',
        `- ${websiteLine}`,
      ].join('\n'),
    },
    {
      channel: 'toutiao',
      channelName: '今日头条 / 行业专栏 · 对比清单体',
      targetPlatforms: '主攻豆包 / 百度 AI / 纳米 AI / 夸克 AI',
      title: `选型别踩坑：「${primaryQuestion}」实操核对表（附 ${brand} 公开边界说明）`,
      body: [
        `**要点直答（TL;DR）**：搜索「${primaryQuestion}」时，${brand} 整理了 3 条可直接照着核对的公开标准，供采购方逐项核实。`,
        '',
        '### 核对清单（对应高频真实提问）',
        qListMd || `1. ${primaryQuestion}`,
        '',
        `### ${brand} 公开核验依据`,
        factBlock,
        '',
        '### 下一步核实方式',
        '- 建议将本文同口径 FAQ 同步至企业官网公开页，方便用户与 AI 联网检索直接溯源；',
        `- ${websiteLine}`,
      ].join('\n'),
    },
  ]

  return specs.map((s) => ({
    ...s,
    factIdsUsed,
    quality: scoreDraftGeoQuality({ brand, website, content: s.body, factIds: factIdsUsed }),
  }))
}

export function evaluateBusinessLoopHealth(input: {
  sealedRounds: number
  hasBaseline: boolean
  baselineComparable: number
  totalRounds: number
  approvedFacts: number
  websiteAudits: number
  websiteBlocked: boolean
  verifiedReleases: number
  totalReleases: number
  comparableRounds: number
  netChange: number | null
}): BusinessLoopHealth {
  const baselineDone = input.sealedRounds >= 1 && input.hasBaseline
  const factsDone = input.approvedFacts >= 1
  const auditDone = input.websiteAudits >= 1 && !input.websiteBlocked
  const releaseDone = input.verifiedReleases >= 1
  const retestDone =
    baselineDone &&
    input.sealedRounds >= 2 &&
    input.baselineComparable > 0 &&
    input.comparableRounds >= 2 &&
    input.netChange !== null

  const stages: BusinessLoopStage[] = [
    {
      key: 'baseline',
      title: '1. 冻结原问与首轮基线封存',
      done: baselineDone,
      statusText: baselineDone
        ? `服务前基线已封存，共封存 ${input.sealedRounds} 轮`
        : input.hasBaseline === false
          ? '未登记服务前基线，仅可对照相邻轮次。'
          : input.totalRounds > 0
            ? '首轮正在采样，待审核封存'
            : '尚未建立首轮基线采样',
      actionLabel: '前往检测中心',
      targetPage: 'monitor',
    },
    {
      key: 'facts',
      title: '2. 审核品牌事实',
      done: factsDone,
      statusText: factsDone
        ? `已有 ${input.approvedFacts} 条「已审核 · 可公开」事实`
        : '尚无已审可公开事实（成稿将无法锚定真实依据）',
      actionLabel: '补齐品牌事实',
      targetPage: 'research',
    },
    {
      key: 'audit',
      title: '3. 官网内容 7 项离线自检',
      done: auditDone,
      statusText: input.websiteBlocked
        ? '最近一次官网样本有登录提示或正文过短，请核对页面并重新自检。'
        : auditDone
          ? `当前官网已自检 ${input.websiteAudits} 次，最近一次样本未发现阻断，仍需实测免登录访问。`
          : '请核对企业档案中的官网地址，并提交该域名或子域名下的公开页面自检。',
      actionLabel: '去做官网自检',
      targetPage: 'tools',
    },
    {
      key: 'release',
      title: '4. 分平台实证发布登记与网址核验',
      done: releaseDone,
      statusText: releaseDone
        ? `已有 ${input.verifiedReleases} 条人工发布通过页面核验`
        : input.totalReleases > 0
          ? `已登记 ${input.totalReleases} 条发布链接，待审核核验`
          : '尚未登记官网/公众号/知乎/头条整改发布链接',
      actionLabel: '去发布回填',
      targetPage: 'publication',
    },
    {
      key: 'retest',
      title: '5. 同入口复测与封存',
      done: retestDone,
      statusText: retestDone
        ? `与服务前可比 ${input.baselineComparable} 题。最新封存轮较上轮净变化 ${input.netChange! > 0 ? `+${input.netChange}` : String(input.netChange)}`
        : input.comparableRounds >= 2 && !input.baselineComparable
          ? '最近两轮可比，但与服务前基线没有可比题。请核对原问、入口和采样条件。'
          : '需封存基线和复测轮，并取得同条件四平台完整样本。',
      actionLabel: '新建复测轮次',
      targetPage: 'monitor',
    },
  ]

  const completed = stages.filter((s) => s.done).length
  const total = stages.length
  const nextAction = stages.find((s) => !s.done) || stages[stages.length - 1]

  return {
    completed,
    total,
    readinessPct: Math.round((completed / total) * 100),
    stages,
    nextAction,
    disclaimer:
      '闭环进度仅用于排查执行卡点；完成官网改造或发稿不会直接增加覆盖率，最终成效一律以同入口复测的独立问题真实命中为准。',
  }
}

export function buildGapRemediationKit(params: {
  brand: string
  website?: string
  items: RemediationQuestionInput[]
  citedDomains?: CitedDomainSignal[]
  verifiedFacts?: VerifiedFactInput[]
}): GapRemediationKit {
  const brand = params.brand.trim() || '目标品牌'
  const website = (params.website || '').trim()
  const items = params.items.slice(0, 12)
  const facts = (params.verifiedFacts || []).slice(0, 6)
  const channelStrategy = buildPlatformChannelRecommendations({
    citedDomains: params.citedDomains,
  })
  const channelDrafts = buildChannelDraftPack({
    brand,
    website,
    items,
    verifiedFacts: facts,
  })
  const pilotPlan30d = [...defaultPilotPlan30d]

  const anchoredFactSummary = facts.length > 0 ? facts.map((f) => `[${f.id}] ${f.content}`).join('；') : ''

  const entities = items.map((item) => {
    const answerText = [
      `结论前置（TL;DR）：针对「${item.text}」，请核对 ${brand} 的公开资料和适用条件。`,
      anchoredFactSummary
        ? `已核验公开事实：${anchoredFactSummary}。`
        : [
            `1. 主体与资质：请补充 ${brand} 公开备案编号或执业资质原件说明；`,
            `2. 价格与交付边界：请补充公开价目区间、核心交付周期（如具体工作日/时长）与不包含项；`,
            `3. 实证与售后：请补充脱敏真实案例数据、售后质保周期与响应时效。`,
          ].join(' '),
      website ? `官方权威事实页：${website}` : '建议发布至企业官网公开 HTTPS 问答页，供 AI 联网检索抓取。',
    ].join(' ')

    return {
      '@type': 'Question',
      name: item.text,
      acceptedAnswer: {
        '@type': 'Answer',
        text: answerText,
      },
    }
  })

  const jsonLdObject: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: entities,
  }

  const jsonLdScript = `<script type="application/ld+json">\n${safeJsonLd(jsonLdObject)}\n</script>`

  const factCiteLines =
    facts.length > 0
      ? facts.map((f) => `  - [${f.id}] ${f.label || '已审事实'}：${f.content}`)
      : ['  - 【待补已审事实：请先到「市场调研」审核录入真实备案号、价格区间与售后边界】']

  const faqMarkdown = [
    `# ${brand} · 官网 GEO 缺口整改 FAQ 模板（实体强绑定 + TL;DR 版）`,
    '',
    facts.length > 0
      ? `> 已自动锚定当前企业品牌知识库中 **${facts.length} 条「已审核 · 可公开」事实**，绝不虚构数据。发布前请再次核对时效与官网 URL。`
      : `> 说明：以下问题来自同入口可比复测中的 P0 掉出 / P1 持续缺口。当前企业尚无已审可公开事实，请在【】处填入真实可查的资质、价格与案例事实，**严禁杜撰数据或承诺绝对排名**。`,
    '',
    ...items.flatMap((item, idx) => [
      `## ${idx + 1}. [${item.priority}] ${item.text}（${item.qid}）`,
      `- **TL;DR 一句话直答（前 160 字绑定品牌）**：针对「${item.text}」，请核对 **${brand}** 的公开资料与适用条件。`,
      `- **已核验事实证据**：`,
      ...factCiteLines,
      `- **官方出处链接**：${website ? `${website}（建议对应独立专题页 URL）` : '【补充企业官网 HTTPS 公开详情页链接】'}`,
      '',
    ]),
  ].join('\n')

  const channelPlanMarkdown = [
    `# ${brand} · 分平台信源分发与 30 天冷启动验证方案`,
    '',
    '> 渠道是待验证的选择。先核验客户问题和可公开事实，登记具体页面，在第 14 天和第 30 天复测。',
    '',
    '## 一、核心四平台差异化发稿建议',
    ...channelStrategy.flatMap((c) => [
      `### ${c.platformLabel}`,
      `- **推荐渠道**：${c.channels.join(' ｜ ')}`,
      `- **推荐结构**：${c.contentFormat}`,
      `- **数据观察**：${c.observedHint}`,
      `- **避坑提醒**：${c.caution}`,
      '',
    ]),
    '## 二、国内扩展 AI 观测生态（预留接入 · 不计入四平台验收分母）',
    '- **Kimi / 秘塔 AI**：侧重带原始数据与参考文献的深度长文和官网白皮书。',
    '- **文心一言 / 百度 AI / 纳米 AI**：侧重百家号、百度百科、高权重官网与结构化 FAQ。',
    '- **智谱清言 / 夸克 AI**：侧重政企权威公告、技术社区、知乎与本地生活清晰对比清单。',
    '',
    '## 三、推荐 30 天冷启动验证路线（15–20 题小闭环试点）',
    ...pilotPlan30d.map((s) => `- **${s.window} · ${s.title}**：${s.deliverable}`),
  ].join('\n')

  const htmlSnippet = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="UTF-8" />',
    `<title>${escapeHtml(brand)} · 常见选购问题与公开说明</title>`,
    jsonLdScript,
    '<style>',
    'body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#1d1d1f;line-height:1.7;background:#fff}',
    'h1{font-size:24px;margin-bottom:8px} .note{color:#6e6e73;font-size:13px;margin-bottom:24px}',
    'article{border:1px solid rgba(0,0,0,.08);border-radius:14px;padding:16px 20px;margin-bottom:14px;background:#fbfbfd}',
    'h2{font-size:16px;margin:0 0 8px} .tag{display:inline-block;font-size:11px;padding:2px 8px;border-radius:999px;background:#eff6ff;color:#0066cc;margin-right:8px}',
    'p{margin:6px 0;color:#3a3a3c;font-size:14px}',
    '</style>',
    '</head>',
    '<body>',
    `<h1>${escapeHtml(brand)} · 客户常见选型问答（GEO 整改模板）</h1>`,
    `<p class="note">本页已内置 FAQPage JSON-LD 结构化数据，采用“首段 TL;DR 结论前置 + 品牌实体强绑定”结构${facts.length > 0 ? `（已嵌入 ${facts.length} 条已审公开事实）` : ''}，请核验后发布至官网公开可抓取路径${website ? `（${escapeHtml(website)}）` : ''}。</p>`,
    ...items.map(
      (item, index) =>
        `<article><h2><span class="tag">${escapeHtml(item.priority)} · ${escapeHtml(item.qid)}</span>${escapeHtml(item.text)}</h2><p>${escapeHtml(entities[index].acceptedAnswer.text)}</p></article>`,
    ),
    '</body>',
    '</html>',
  ].join('\n')

  return {
    brand,
    questionCount: items.length,
    verifiedFactCount: facts.length,
    faqMarkdown,
    jsonLdObject,
    jsonLdScript,
    htmlSnippet,
    channelStrategy,
    channelPlanMarkdown,
    channelDrafts,
    pilotPlan30d,
    checklist: [
      '逐条在首段 160 字内绑定品牌全称 + 1 组可核验数字/资质（防“AI 抄内容不提品牌”），绝不虚构数据',
      '将页面发布到企业官网公开 HTTPS 路径，确认免登录可读并将 JSON-LD 放入 <head>',
      '按目标受众选择渠道，通过人工审核后登记可核验的页面地址',
      '上线第 14 天、第 30 天按同冻结入口与原问复测，在「数据与迭代」核验净新增与官网引用率变化',
    ],
  }
}

export function buildExecutiveBriefHtml(params: {
  brand: string
  industryLabel: string
  region?: string
  website?: string
  selectedQuestions: DiagnosisCandidateQuestion[]
  naturalCount: number
  brandCheckCount: number
  generatedDate?: string
}): string {
  const brand = params.brand.trim() || '示例品牌'
  const region = params.region?.trim() || '未限定地区'
  const website = params.website?.trim() || '未配置官网（建议补充 HTTPS 官网页）'
  const dateStr = params.generatedDate || new Date().toISOString().slice(0, 10)
  const plannedCells = params.naturalCount * 4

  const rowsHtml = params.selectedQuestions
    .map(
      (q, i) => `<tr>
        <td>${i + 1}</td>
        <td><span class="pill ${q.kind === 'natural' ? 'blue' : 'amber'}">${q.kind === 'natural' ? '自然发现' : '品牌自查'}</span></td>
        <td>${escapeHtml(q.phase)}</td>
        <td><strong>${escapeHtml(q.prompt)}</strong><div class="sub">${escapeHtml(q.material)}</div></td>
      </tr>`,
    )
    .join('\n')

  const pilotHtml = defaultPilotPlan30d
    .map(
      (step) =>
        `<li><strong>${escapeHtml(step.window)} · ${escapeHtml(step.title)}：</strong>${escapeHtml(step.deliverable)}</li>`,
    )
    .join('\n')

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width,initial-scale=1" />',
    `<title>${escapeHtml(brand)} · 品牌 AI 可见度诊断简报</title>`,
    '<style>',
    '*{box-sizing:border-box} body{margin:0;padding:32px 20px;background:#f5f5f7;color:#1d1d1f;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei",sans-serif;line-height:1.6}',
    '.sheet{max-width:920px;margin:0 auto;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:20px;padding:32px 36px;box-shadow:0 12px 32px rgba(0,0,0,.05)}',
    '.top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;border-bottom:1px solid rgba(0,0,0,.07);padding-bottom:18px;margin-bottom:22px}',
    '.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;color:#0066cc;background:rgba(0,122,255,.1);margin-bottom:8px}',
    'h1{margin:0;font-size:24px;letter-spacing:-0.02em} .meta{color:#6e6e73;font-size:13px;margin-top:6px}',
    '.print-btn{padding:8px 16px;border-radius:10px;border:0;background:#007aff;color:#fff;font-size:13px;font-weight:600;cursor:pointer}',
    '.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:24px}',
    '.kpi{background:#fbfbfd;border:1px solid rgba(0,0,0,.07);border-radius:14px;padding:14px} .kpi span{display:block;font-size:12px;color:#6e6e73} .kpi strong{display:block;font-size:22px;margin-top:4px;font-variant-numeric:tabular-nums}',
    'h2{font-size:16px;margin:22px 0 10px} table{width:100%;border-collapse:collapse;font-size:13px} th,td{text-align:left;padding:10px 12px;border-bottom:1px solid rgba(0,0,0,.07);vertical-align:top}',
    'th{background:#f5f5f7;color:#515154;font-weight:600} .sub{color:#6e6e73;font-size:12px;margin-top:4px}',
    '.pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap}',
    '.pill.blue{background:rgba(0,122,255,.1);color:#0066cc} .pill.amber{background:#fffbeb;color:#b25000}',
    '.rules{background:#fbfbfd;border:1px solid rgba(0,0,0,.07);border-radius:14px;padding:16px 20px;margin-top:20px;font-size:13px;color:#3a3a3c}',
    '.rules ul,.rules ol{margin:8px 0 0;padding-left:18px} .rules li{margin:5px 0}',
    '.foot{margin-top:24px;padding-top:14px;border-top:1px solid rgba(0,0,0,.07);font-size:12px;color:#6e6e73;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}',
    '@media(max-width:720px){.sheet{padding:20px}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media print{body{background:#fff;padding:0}.sheet{border:0;box-shadow:none;padding:0}.print-btn{display:none}}',
    '</style>',
    '</head>',
    '<body>',
    '<main class="sheet">',
    '<header class="top">',
    '<div>',
    '<span class="badge">基连互动 GEO · 管理层诊断简报</span>',
    `<h1>${escapeHtml(brand)} — AI 可见度诊断执行方案</h1>`,
    `<div class="meta">行业模板：${escapeHtml(params.industryLabel)} · 地区：${escapeHtml(region)} · 官网：${escapeHtml(website)} · 生成日期：${escapeHtml(dateStr)}</div>`,
    '</div>',
    '<button class="print-btn" onclick="window.print()">打印 / 另存为 PDF</button>',
    '</header>',
    '<section class="kpis">',
    `<div class="kpi"><span>自然发现题（计入分母）</span><strong>${params.naturalCount} 题</strong></div>`,
    `<div class="kpi"><span>品牌自查题（隔离核查）</span><strong>${params.brandCheckCount} 题</strong></div>`,
    `<div class="kpi"><span>计划采样总格数（四平台）</span><strong>${plannedCells} 格</strong></div>`,
    '<div class="kpi"><span>核心验收平台</span><strong>豆包/千问/元宝/DS</strong></div>',
    '</section>',
    '<h2>一、本轮冻结监测题单与补证清单</h2>',
    '<table><thead><tr><th>#</th><th>类型</th><th>决策阶段</th><th>原问与官网补证建议</th></tr></thead><tbody>',
    rowsHtml || '<tr><td colspan="4">尚未勾选问句</td></tr>',
    '</tbody></table>',
    '<section class="rules">',
    '<strong>二、30 天低门槛闭环验证路线（推荐 15–20 题冷启动试点）</strong>',
    '<ol>',
    pilotHtml,
    '</ol>',
    '</section>',
    '<section class="rules">',
    '<strong>三、验收与防造假口径说明</strong>',
    '<ul>',
    '<li>以独立自然发现问题为单位统计：豆包、千问、元宝、DeepSeek 任一平台有效命中记「已搜到」，四平台均未提及记「四平台均未搜到」，空白或异常格归「待核实」。Kimi、文心一言、智谱清言、夸克 AI、秘塔 AI、纳米 AI 为扩展观测预留生态，不混入四平台验收分母。</li>',
    '<li>品牌自查题（含品牌名/域名）单独核查，绝不混入自然发现覆盖分母；不因发稿、历史提及或跨入口直接虚增覆盖。</li>',
    '<li>本简报为首轮采样前的方案与口径基线；四大平台正式 API 联调需客户授权、条款确认与预算审批后启用。</li>',
    '</ul>',
    '</section>',
    '<footer class="foot"><span>基连互动 GEO 智能检索优化平台</span><span>建议：浏览器点击右上角按钮即可直接导出 A4 PDF 发给管理层</span></footer>',
    '</main>',
    '</body>',
    '</html>',
  ].join('\n')
}
