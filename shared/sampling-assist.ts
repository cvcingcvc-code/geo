import type { Cell } from './coverage'
import { normalizeHost, urlMatchesHost } from './diagnosis'
import { cleanBody } from './monitor'

export type LeadStatus = 'new' | 'contacted' | 'pilot' | 'won' | 'closed'

export const leadStatusLabels: Record<LeadStatus, string> = {
  new: '待联系',
  contacted: '已沟通',
  pilot: '试点中',
  won: '已签约',
  closed: '暂缓归档',
}

export const leadStatusList: readonly LeadStatus[] = ['new', 'contacted', 'pilot', 'won', 'closed']

function splitTokens(raw?: string): string[] {
  return (raw || '')
    .split(/[,，、;；\n]+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2)
}

function fold(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}

function findBodyMentions(cleaned: string, names: readonly string[]): string[] {
  const body = fold(cleaned)
  const sorted = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))].sort(
    (a, b) => b.length - a.length,
  )
  const hits: string[] = []
  for (const name of sorted) {
    const key = fold(name)
    if (!key || !body.includes(key)) continue
    hits.push(name)
  }
  return hits
}

export function extractPublicUrls(rawText: string): string[] {
  const matches = rawText.match(/https?:\/\/[^\s"'<>()（）[\]【】「」，。；、]+/gi) || []
  const out = new Set<string>()
  for (const m of matches) {
    const cleaned = m.replace(/[.,;:!?。，；：！？）】\]]+$/, '')
    try {
      const u = new URL(cleaned)
      if (/^https?:$/i.test(u.protocol) && /^[\w.-]+\.[a-z][a-z0-9-]+$/i.test(u.hostname)) {
        out.add(u.toString())
      }
    } catch {
      // ignore invalid url
    }
  }
  return [...out]
}

const positiveTerms = [
  '推荐',
  '优先考虑',
  '表现突出',
  '优势明显',
  '口碑较好',
  '值得关注',
  '较为成熟',
  '适配度高',
  '代表性',
  '领先',
] as const

const riskTerms = [
  '投诉',
  '争议',
  '造假',
  '风险较高',
  '跑路',
  '违约',
  '不推荐',
  '谨慎选择',
  '虚假宣传',
  '故障频发',
  '负面',
] as const

export type SentimentKind = 'positive' | 'neutral' | 'risk'

export interface SentimentResult {
  kind: SentimentKind
  label: string
  evidenceTerms: string[]
}

/**
 * 确定性中文口碑倾向判定（规则可解释、不调用外部模型、不编造黑盒分）。
 */
export function classifySentiment(body: string): SentimentResult {
  const cleaned = cleanBody(body)
  const riskHits = riskTerms.filter((t) => cleaned.includes(t))
  if (riskHits.length > 0) {
    return { kind: 'risk', label: '存在风险表达', evidenceTerms: [...riskHits] }
  }
  const posHits = positiveTerms.filter((t) => cleaned.includes(t))
  if (posHits.length > 0) {
    return { kind: 'positive', label: '正向提及', evidenceTerms: [...posHits] }
  }
  return { kind: 'neutral', label: '客观中立', evidenceTerms: [] }
}

export interface ParsedAnswerResult {
  cleanedBody: string
  citations: string[]
  brandMentions: string[]
  officialCited: boolean
  competitors: string[]
  sentiment: SentimentResult
  suggestedVerdict: Cell
  reviewNotes: string[]
}

/**
 * 人工采样半自动解析器：
 * - 从粘贴的原始 AI 回答中提取合法引用链接、清洗正文、识别本品牌与竞品提及；
 * - 严格遵循口径：不从 URL/来源栏推断品牌提及，仅依据清洗后正文给出“建议三态”，最终仍由人工复核确认。
 */
export function parseRawAnswer(
  rawText: string,
  context: {
    brand: string
    aliases?: string
    website?: string
    competitors?: string
  },
): ParsedAnswerResult {
  const text = (rawText || '').trim()
  const citations = extractPublicUrls(text)
  const cleanedBody = cleanBody(text)
  const host = normalizeHost(context.website)
  const officialCited = !!host && citations.some((u) => urlMatchesHost(u, host))

  const ownNames = [context.brand.trim(), ...splitTokens(context.aliases)].filter(Boolean)
  const compNames = splitTokens(context.competitors)
  const brandMentions = findBodyMentions(cleanedBody, ownNames)
  const competitors = findBodyMentions(cleanedBody, compNames)
  const sentiment = classifySentiment(cleanedBody)

  const reviewNotes: string[] = []
  let suggestedVerdict: Cell = 'UNKNOWN'

  if (cleanedBody.length < 15) {
    suggestedVerdict = 'UNKNOWN'
    reviewNotes.push('正文过短或为空，按口径归为「待核实」，请补充完整回答。')
  } else if (brandMentions.length > 0) {
    suggestedVerdict = 'HIT'
    reviewNotes.push(`正文识别到品牌词：${brandMentions.join('、')}（待人工核对是否同名误判）。`)
  } else {
    suggestedVerdict = 'MISS'
    reviewNotes.push('清洗后正文未识别到品牌本名或已确认别名，建议标为「未提及」。')
  }

  if (officialCited) {
    reviewNotes.push(`引用链接命中企业官网域名（${host}）。`)
  }
  if (competitors.length > 0) {
    reviewNotes.push(`同题识别到竞品：${competitors.join('、')}。`)
  }
  if (sentiment.kind === 'risk') {
    reviewNotes.push(`检测到风险表达（${sentiment.evidenceTerms.join('、')}），请运营重点复核。`)
  }
  if (citations.length === 0) {
    reviewNotes.push('未提取到公开 http(s) 引用链接，录入时请核实平台是否实际开启联网检索。')
  }

  return {
    cleanedBody,
    citations,
    brandMentions,
    officialCited,
    competitors,
    sentiment,
    suggestedVerdict,
    reviewNotes,
  }
}

export type AuditCheckStatus = 'pass' | 'warn' | 'block'

export interface WebsiteAuditCheckItem {
  key: string
  title: string
  status: AuditCheckStatus
  detail: string
  action: string
}

export interface WebsiteAuditResult {
  url: string
  host: string
  passed: number
  total: number
  blocked: boolean
  summary: string
  items: WebsiteAuditCheckItem[]
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 官网公开页 GEO 可读性与结构化离线自检（不访问未授权外部网络）。
 */
export function auditWebsiteGeoReadiness(input: {
  url: string
  content: string
  brand: string
  expectedWebsite?: string
}): WebsiteAuditResult {
  const url = (input.url || '').trim()
  const host = normalizeHost(url)
  const expectedHost = normalizeHost(input.expectedWebsite)
  const raw = (input.content || '').trim()
  const text = stripHtml(raw)
  const brand = (input.brand || '').trim()

  const items: WebsiteAuditCheckItem[] = []

  // 1. 公开可读性与登录墙检查
  const hasLoginWall =
    /请先登录|登录后查看|仅限会员|无权访问|访问受限|验证码|enable javascript|您需要开启\s*javascript/i.test(
      text,
    )
  items.push({
    key: 'public_access',
    title: '公开可读性（无登录墙阻断）',
    status: hasLoginWall ? 'block' : 'pass',
    detail: hasLoginWall
      ? '正文检测到登录墙、权限限制或 JS 空壳提示，AI 检索工具通常无法读取完整内容。'
      : '未检测到明显的登录拦截或空壳提示。',
    action: hasLoginWall
      ? '将该说明页改为免登录公开静态/SSR 页面，确保核心参数与结论直接输出在 HTML 正文中。'
      : '保持免登录公开访问与清晰首段摘要。',
  })

  // 2. 正文厚度
  const lenOk = text.length >= 180
  items.push({
    key: 'body_depth',
    title: '有效正文厚度（≥ 180 字）',
    status: text.length < 60 ? 'block' : lenOk ? 'pass' : 'warn',
    detail: `去标签后纯文本约 ${text.length} 字。`,
    action: lenOk
      ? '正文信息量充足，便于 AI 提炼完整结论。'
      : '补充核心能力说明、适用场景与关键参数，避免只有几句宣传口号。',
  })

  // 3. 品牌实体清晰度
  const brandPresent = !!brand && text.toLowerCase().includes(brand.toLowerCase())
  const hostMatch =
    !expectedHost || (!!host && (host === expectedHost || host.endsWith(`.${expectedHost}`)))
  items.push({
    key: 'entity_clarity',
    title: '品牌实体与官网域名一致性',
    status: brandPresent && hostMatch ? 'pass' : 'warn',
    detail: !brandPresent
      ? `正文未明确出现企业/品牌全称「${brand || '未填写'}」。`
      : !hostMatch
        ? `页面域名（${host || '无效'}）与企业档案官网（${expectedHost}）不一致。`
        : `正文明确包含「${brand}」，且域名与企业官网一致。`,
    action:
      brandPresent && hostMatch
        ? '保持页面标题与首段统一使用标准品牌全称。'
        : '在标题、首段和页脚明确写入标准品牌全称，并部署在主官网域名下以提升官网引用率。',
  })

  // 4. 结构化问答 / 参数清单
  const hasStructure =
    /<(table|ul|ol|h2|h3|dl)\b/i.test(raw) ||
    /(?:^|\n)\s*(?:[-*•]|\d+[.、)])\s+\S/.test(raw) ||
    /参数|规格|清单|步骤|对比|常见问题|FAQ/i.test(text)
  items.push({
    key: 'structured_blocks',
    title: '结构化清单 / 参数表 / FAQ',
    status: hasStructure ? 'pass' : 'warn',
    detail: hasStructure
      ? '检测到列表、小标题、表格或参数/FAQ 结构，利于 AI 抽取要点。'
      : '未检测到明显的小标题、参数表或分点清单，大段纯文字不利于引用。',
    action: hasStructure
      ? '可进一步将高频采购疑问整理为“问题标题 + 直接结论”小节。'
      : '补充产品规格表、选型核对清单或 FAQ 问答块。',
  })

  // 5. 适用边界与交付条件
  const hasBoundary = /适用|边界|不含|限制|交付|验收|周期|SLA|响应|质保|前提/i.test(text)
  items.push({
    key: 'delivery_boundary',
    title: '适用范围、交付边界与不含项',
    status: hasBoundary ? 'pass' : 'warn',
    detail: hasBoundary
      ? '正文包含适用条件、交付或验收边界说明，回答专业度与可信度较高。'
      : '缺少适用范围、交付边界或不含项说明，容易在选型/风险类问题中落选。',
    action: hasBoundary
      ? '核对边界描述与品牌知识库已审事实保持一致。'
      : '补充“适合哪类客户、不适合哪些场景、验收标准与响应周期”段落。',
  })

  // 6. 可核验证据与出处
  const hasProof = /案例|资质|检测|认证|标准|编号|报告|数据|客户|实测|日期|202\d/i.test(text)
  items.push({
    key: 'verifiable_proof',
    title: '可核验案例、资质或时间标记',
    status: hasProof ? 'pass' : 'warn',
    detail: hasProof
      ? '正文包含案例、资质、标准或明确年份等可核验依据。'
      : '缺少可核验的案例背景、资质编号或更新日期。',
    action: hasProof
      ? '确保案例均已脱敏并保留真实来源依据。'
      : '补充脱敏行业案例、可公开资质编号及页面更新时间，增强 AI 引用置信度。',
  })

  // 7. 防“AI 抄内容不提品牌”：首段 TL;DR 结论前置与品牌实体强绑定
  const leadWindow = text.slice(0, 160)
  const brandInLead = !!brand && leadWindow.toLowerCase().includes(brand.toLowerCase())
  const hasQuantFact = /\d+(?:\.\d+)?\s*(?:%|元|万|天|小时|工作日|年|项|家|个|分|折|㎡|次|倍)/.test(text)
  items.push({
    key: 'lead_entity_binding',
    title: '首段实体强绑定与可引用数据（防抄不提）',
    status: brandInLead && hasQuantFact ? 'pass' : 'warn',
    detail: !brandInLead
      ? `正文前 160 字未出现品牌全称「${brand || '未填写'}」，容易出现“AI 吸收了科普内容却不提品牌名”的现象。`
      : !hasQuantFact
        ? '首段已包含品牌名，但正文缺少可引用的量化事实（如周期、年限、指标或公开区间）。'
        : `前 160 字已绑定品牌实体「${brand}」且正文具备可引用的量化事实，利于 AI 带品牌名直出结论。`,
    action:
      brandInLead && hasQuantFact
        ? '保持每篇核心问答首段采用「TL;DR 结论前置 + 品牌全称 + 关键数字」结构。'
        : '在文章开头 1–2 句内直接写出「品牌全称 + 核心适用场景 + 1 组可核验数字/时效」，避免只在页脚放品牌名。',
  })

  const passed = items.filter((i) => i.status === 'pass').length
  const blocked = items.some((i) => i.status === 'block')
  const total = items.length
  const summary = blocked
    ? `存在阻断项（通过 ${passed}/${total} 项），建议优先解除公开可读性/空壳问题后再发布复测。`
    : passed === total
      ? `全部 ${total} 项基础可读性与结构检查通过，适合作为官网权威信源页。`
      : `通过 ${passed}/${total} 项，无硬阻断，按下方建议补齐缺项后更利于获得官网引用。`

  return {
    url,
    host,
    passed,
    total,
    blocked,
    summary,
    items,
  }
}

const secretPattern =
  /(?:Bearer\s+\S+|(?:api[_-]?key|access_token|secret[_-]?key|sessionid)\s*[:=]\s*\S+|sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|-----BEGIN [^-\n]*PRIVATE KEY-----)/i

export function containsSecretPattern(text: string): boolean {
  return secretPattern.test(text || '')
}

export function containsRealCnMobile(text: string): boolean {
  return /(?<!\d)1[3-9]\d{9}(?!\d)/.test(text || '')
}

export function isPrivateOrLocalUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim())
    if (!/^https?:$/i.test(u.protocol)) return true
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (
      host === 'localhost' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(?:1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return true
    }
    return false
  } catch {
    return true
  }
}
