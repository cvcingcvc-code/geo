import {
  platforms,
  platformNames,
  resultOf,
  results,
  validCount,
  type Cell,
  type Cells,
  type Platform,
  type Result,
} from './coverage'
import { templateKeys, templateNames, templateQuestions, type TemplateKey } from './industry-templates'
import { normalized, signature, similar } from './questions'

export interface DiagnosisPlatformStatus {
  id: Platform
  name: string
  statusLabel: string
  ready: false
  detail: string
}

export const diagnosisPlatformStatuses: readonly DiagnosisPlatformStatus[] = platforms.map((id) => ({
  id,
  name: platformNames[id],
  statusLabel: '待联调',
  ready: false,
  detail:
    id === 'yuanbao'
      ? '已完成请求构造与离线解析，正式调用前需核对数据留存条款与授权。'
      : '已完成请求构造与离线解析，正式调用前需完成接口授权、联网核对与预算确认。',
}))

export type DiagnosisQuestionKind = 'natural' | 'brand_check'

export interface DiagnosisCandidateQuestion {
  id: string
  kind: DiagnosisQuestionKind
  phase: string
  prompt: string
  counted: boolean
  note: string
  demand: string
  material: string
}

export interface DiagnosisPreviewInput {
  brand: string
  aliases?: string
  industry?: TemplateKey
  region?: string
  website?: string
}

export const diagnosisIndustryOptions: readonly { key: TemplateKey; label: string }[] = templateKeys.map(
  (key) => ({
    key,
    label: templateNames[key],
  }),
)

const generalNaturalPrompts: readonly {
  phase: string
  prompt: string
  demand: string
  material: string
}[] = [
  {
    phase: '选型',
    prompt: '选择合作服务商时应优先核对哪些核心能力和公开案例',
    demand: '客户初次筛选与资质询盘',
    material: '官网能力清单、可核验案例摘要与适用范围说明',
  },
  {
    phase: '对比',
    prompt: '对比不同供应商的方案与报价时，哪些隐性条件最容易漏看',
    demand: '多方比价时的常见疑问',
    material: '标准报价构成表、交付边界与不含项说明',
  },
  {
    phase: '风险',
    prompt: '采购前怎么核实服务商的交付边界、验收标准和售后响应',
    demand: '合同审批与法务复核关注点',
    material: '验收清单、售后响应 SLA 与变更约定说明',
  },
  {
    phase: '成本',
    prompt: '长期合作与按项目计费分别适合什么规模的企业团队',
    demand: '年度预算规划与采购模式咨询',
    material: '合作周期建议与不同规模团队的适用场景',
  },
  {
    phase: '验证',
    prompt: '如何判断公开案例与资质信息是否匹配当前业务需求',
    demand: '决策前对真实性的核查需求',
    material: '分行业案例背景、实施条件与可查验资质编号',
  },
  {
    phase: '决策',
    prompt: '从试点到正式上线，企业内部通常需要确认哪些关键指标',
    demand: '试点验收与扩量决策会议',
    material: '试点里程碑清单、核心指标定义与复盘模板',
  },
]

function normalizeKey(text: string) {
  return normalized(text)
}

export function buildDiagnosisPreview(input: DiagnosisPreviewInput): DiagnosisCandidateQuestion[] {
  const brand = input.brand.trim()
  const region = (input.region || '').trim()
  const industry: TemplateKey =
    input.industry && templateKeys.includes(input.industry) ? input.industry : 'general'
  const brandNorm = normalizeKey(brand)

  const seen = new Set<string>()
  const output: DiagnosisCandidateQuestion[] = []
  let naturalIndex = 1

  const pushNatural = (phase: string, rawPrompt: string, demand: string, material: string) => {
    const prompt = region && !rawPrompt.includes(region) ? `${region}${rawPrompt}` : rawPrompt
    const key = normalizeKey(prompt)
    if (!prompt || seen.has(key)) return
    if (brandNorm && key.includes(brandNorm)) return
    seen.add(key)
    output.push({
      id: `D-${String(naturalIndex++).padStart(3, '0')}`,
      kind: 'natural',
      phase,
      prompt,
      counted: true,
      note: '待客户签认后计入自然发现分母',
      demand,
      material,
    })
  }

  if (industry === 'general') {
    for (const item of generalNaturalPrompts) {
      pushNatural(item.phase, item.prompt, item.demand, item.material)
    }
  } else {
    for (const row of templateQuestions[industry].slice(0, 6)) {
      pushNatural(row[0], row[3], row[4], row[5])
    }
  }

  const brandChecks: readonly { phase: string; prompt: string }[] = [
    { phase: '品牌核查', prompt: `${brand}主要提供哪些产品与服务，适合哪类客户？` },
    { phase: '品牌核查', prompt: `${brand}有哪些公开案例或资质可以核实？` },
    { phase: '品牌核查', prompt: `使用或采购${brand}时有哪些需要注意的适用边界？` },
  ]

  let brandIndex = 1
  for (const item of brandChecks) {
    const key = normalizeKey(item.prompt)
    if (!brand || seen.has(key)) continue
    seen.add(key)
    output.push({
      id: `B-${String(brandIndex++).padStart(3, '0')}`,
      kind: 'brand_check',
      phase: item.phase,
      prompt: item.prompt,
      counted: false,
      note: '带品牌名自查题，不计入自然发现覆盖率',
      demand: '客户主动搜品牌时的核实问题',
      material: '企业官方简介、公开案例与适用边界说明',
    })
  }

  return output
}

export interface PromptAuditResult {
  kind: DiagnosisQuestionKind
  status: 'ok' | 'brand_leak' | 'duplicate' | 'weak'
  label: string
  reason: string
  suggestion: string
  matchedDuplicateId?: string
}

function splitAliases(raw?: string): string[] {
  return (raw || '')
    .split(/[,，、;；\s]+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2)
}

function extractHost(website?: string): string {
  const trimmed = (website || '').trim()
  if (!trimmed) return ''
  try {
    return new URL(trimmed).hostname.replace(/^www\./, '').toLocaleLowerCase()
  } catch {
    return ''
  }
}

export function auditCustomPrompt(input: {
  prompt: string
  brand: string
  aliases?: string
  website?: string
  existing: readonly DiagnosisCandidateQuestion[]
}): PromptAuditResult {
  const text = input.prompt.trim()
  const norm = normalized(text)
  if (norm.length < 4) {
    return {
      kind: 'natural',
      status: 'weak',
      label: '信息不足',
      reason: '问句过短，缺少明确的业务需求或场景。',
      suggestion: '补充具体对象、地区或筛选条件，例如“如何对比不同方案的报价与交付边界”。',
    }
  }

  const brandTokens = [input.brand.trim(), ...splitAliases(input.aliases)].filter((x) => x.length >= 2)
  const leakedToken = brandTokens.find((token) => norm.includes(normalized(token)))
  const host = extractHost(input.website)
  const leakedHost = host && text.toLocaleLowerCase().includes(host) ? host : ''

  if (leakedToken || leakedHost) {
    const hit = leakedToken || leakedHost
    return {
      kind: 'brand_check',
      status: 'brand_leak',
      label: '含品牌定向词（归入自查）',
      reason: `问句包含「${hit}」，属于带品牌名提问，不能混入自然发现覆盖率。`,
      suggestion:
        '若用于考核自然发现，请去掉品牌名/域名，改为客户真实采购场景问法；若用于核查品牌口碑，可保留为自查题。',
    }
  }

  const sig = signature(text)
  const dup = input.existing.find((item) => {
    const otherSig = signature(item.prompt)
    return sig === otherSig || similar(sig, otherSig)
  })
  if (dup) {
    return {
      kind: dup.kind,
      status: 'duplicate',
      label: `疑似与 ${dup.id} 同义重复`,
      reason: `核心语义与已有问句「${dup.prompt}」高度接近，直接新增会重复计入覆盖分母。`,
      suggestion: '建议合并到已有问题，或补充不同的采购阶段、地区或约束条件后再纳入。',
      matchedDuplicateId: dup.id,
    }
  }

  const hasIntent =
    /怎么|如何|哪家|哪些|区别|对比|报价|费用|价格|成本|验收|风险|资质|案例|推荐|适合|条件|注意|选型|采购/.test(
      text,
    )
  if (!hasIntent) {
    return {
      kind: 'natural',
      status: 'weak',
      label: '意图偏宽泛',
      reason: '未识别到明显的选型、对比、成本或验收意图，可能难以对应具体转化场景。',
      suggestion: '建议加上明确动作，如“怎么选型 / 哪些风险 / 报价包含什么”。',
    }
  }

  return {
    kind: 'natural',
    status: 'ok',
    label: '合规自然发现题',
    reason: '未包含品牌/别名/官网，且与当前题单无明显同义重复，意图清晰。',
    suggestion: '可加入待验证题单，待客户签认并补齐证据后进入正式轮次。',
  }
}

export interface CoverageLabResult {
  verdict: Result
  verdictLabel: string
  valid: number
  hits: number
  misses: number
  pending: number
  explanation: string
}

export function evaluateCoverageLab(cells: Cells): CoverageLabResult {
  const verdict = resultOf(cells)
  const valid = validCount(cells)
  const hits = platforms.filter((p) => cells[p] === 'HIT').length
  const misses = platforms.filter((p) => cells[p] === 'MISS').length
  const pending = 4 - valid

  let explanation = ''
  if (verdict === 'FOUND') {
    explanation = `本问题仅计 1 条「已搜到」（哪怕 ${hits} 个平台同时命中，也只算 1 个独立问题，不靠重复命中虚增）。`
  } else if (verdict === 'NOT_FOUND') {
    explanation = '4 个平台均完成有效回答且正文未提及企业，因此严谨计为「四平台均未搜到」。'
  } else {
    explanation = `当前有 ${pending} 个平台待核实/无效（空白或失败不等于未搜到），因此归为「待核实」，避免误判品牌缺席。`
  }

  return {
    verdict,
    verdictLabel: results[verdict],
    valid,
    hits,
    misses,
    pending,
    explanation,
  }
}

export const nextCellState: Record<Cell, Cell> = {
  HIT: 'MISS',
  MISS: 'UNKNOWN',
  UNKNOWN: 'HIT',
}

export function buildDiagnosisBrief(input: {
  brand: string
  aliases?: string
  industry: TemplateKey
  region?: string
  website?: string
  selectedQuestions: readonly DiagnosisCandidateQuestion[]
  totalNatural: number
  totalBrandCheck: number
}): string {
  const industryLabel = templateNames[input.industry] || templateNames.general
  const natural = input.selectedQuestions.filter((q) => q.kind === 'natural')
  const brandChecks = input.selectedQuestions.filter((q) => q.kind === 'brand_check')
  const plannedCells = natural.length * platforms.length

  const lines = [
    `# 基连互动 GEO · 品牌 AI 可见度诊断执行单`,
    ``,
    `- 诊断对象：${input.brand.trim()}${input.aliases?.trim() ? `（别名：${input.aliases.trim()}）` : ''}`,
    `- 行业模板：${industryLabel}${input.region?.trim() ? ` · 适用地区：${input.region.trim()}` : ''}`,
    `- 官网地址：${input.website?.trim() || '未填写'}`,
    `- 覆盖范围：${platforms.map((p) => platformNames[p]).join(' / ')}（当前均为待联调状态）`,
    `- 口径规则：按独立问题计 1 条，自然发现题与品牌自查题严格分离，空白/失败归「待核实」`,
    ``,
    `## 本轮规模与成本边界`,
    `- 自然发现题（签认后计入分母）：${natural.length} / ${input.totalNatural} 题（对应计划格数：${plannedCells} 格）`,
    `- 品牌自查题（仅作核查不计发现）：${brandChecks.length} / ${input.totalBrandCheck} 题`,
    `- 推荐采样方式：人工采样模板（¥0，零外部调用）`,
    `- 官方 API 检测：未授权 · 已拦截，待完成条款核对与月度费用上限审批后启用`,
    ``,
    `## 首轮自然发现题与补证清单`,
    ...natural.map(
      (q, idx) => `${idx + 1}. [${q.id} · ${q.phase}] ${q.prompt}\n   - 建议准备材料：${q.material}`,
    ),
  ]

  if (brandChecks.length > 0) {
    lines.push(
      ``,
      `## 品牌自查题（不计入发现覆盖率）`,
      ...brandChecks.map((q, idx) => `${idx + 1}. [${q.id}] ${q.prompt}`),
    )
  }

  return lines.join('\n')
}

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}

export function generateDiagnosisTemplateCsv(
  brand: string,
  questions: readonly DiagnosisCandidateQuestion[],
): string {
  const header = [
    '问题编号',
    '分类',
    '场景阶段',
    '标准问句',
    '计入口径',
    '品牌',
    '建议查验需求资料',
    '发文前需准备材料',
    ...platforms.map((p) => platformNames[p]),
    '采样备注',
  ]
  const rows = questions.map((q) => [
    q.id,
    q.kind === 'natural' ? '自然发现' : '品牌自查',
    q.phase,
    q.prompt,
    q.counted ? '签认后计入发现分母' : '仅作自查不计入发现',
    brand.trim(),
    q.demand,
    q.material,
    '',
    '',
    '',
    '',
    '请填写 HIT/MISS/UNKNOWN，空白默认待核实',
  ])
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
