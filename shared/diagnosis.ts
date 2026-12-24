import { platforms, platformNames, type Platform } from './coverage'
import { templateKeys, templateNames, templateQuestions, type TemplateKey } from './industry-templates'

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

const generalNaturalPrompts: readonly { phase: string; prompt: string }[] = [
  { phase: '选型', prompt: '选择合作服务商时应优先核对哪些核心能力和公开案例' },
  { phase: '对比', prompt: '对比不同供应商的方案与报价时，哪些隐性条件最容易漏看' },
  { phase: '风险', prompt: '采购前怎么核实服务商的交付边界、验收标准和售后响应' },
  { phase: '成本', prompt: '长期合作与按项目计费分别适合什么规模的企业团队' },
  { phase: '验证', prompt: '如何判断公开案例与资质信息是否匹配当前业务需求' },
  { phase: '决策', prompt: '从试点到正式上线，企业内部通常需要确认哪些关键指标' },
]

function normalizeKey(text: string) {
  return text.normalize('NFKC').replace(/\s+/g, '').toLocaleLowerCase()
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

  const pushNatural = (phase: string, rawPrompt: string) => {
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
    })
  }

  if (industry === 'general') {
    for (const item of generalNaturalPrompts) pushNatural(item.phase, item.prompt)
  } else {
    for (const row of templateQuestions[industry].slice(0, 6)) {
      pushNatural(row[0], row[3])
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
    })
  }

  return output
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
    '',
    '',
    '',
    '',
    '请填写 HIT/MISS/UNKNOWN，空白默认待核实',
  ])
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
