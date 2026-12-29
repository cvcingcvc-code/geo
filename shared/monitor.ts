import { z } from 'zod'
import { platforms, type Cell, type Platform, type Entry } from './coverage'
import { field, required, safeURL, type Entity, list } from './project'
import { namesOf } from './questions'
export const entrySchema = z.enum(['app', 'web', 'api', 'demo'])
export const errors = {
  timeout: '请求超时',
  rate: '限流（429）',
  refusal: '拒绝回答',
  broken: '响应中断',
  offline: '未联网',
  unknown: '联网状态不明',
  failed: '调用失败',
  restricted: '权限受限',
  incomplete: '回答截断',
  unverified: '证据缺失',
}
export const permissionLabels = {
  capture: '允许采样',
  retain: '允许留存原文',
  display: '客户可查',
  stats: '可作统计',
  export: '可导出',
  analyze: '允许分析引用',
  onsite: '可现场核查',
  attachment: '可存脱敏附件',
  paid: '授权 API 付费调用',
}
export const ruleSchema = z.object({
  capture: z.boolean().default(false),
  retain: z.boolean().default(false),
  display: z.boolean().default(false),
  stats: z.boolean().default(false),
  export: z.boolean().default(false),
  analyze: z.boolean().default(false),
  onsite: z.boolean().default(false),
  attachment: z.boolean().default(false),
  paid: z.boolean().default(false),
  basis: field(500),
  days: z.number().int().min(1).max(3650).default(30),
  unitCents: z.number().int().min(0).max(1000000).nullable().default(null),
})
export type Policy = z.infer<typeof ruleSchema>
export type Policies = Record<Platform, Policy>
export function byPlatform<T>(fn: (p: Platform) => T) {
  return Object.fromEntries(platforms.map((p) => [p, fn(p)])) as Record<Platform, T>
}
export const configSchema = z.object({
  reminder: required().optional(),
  serviceBefore: z.boolean().default(false),
  region: required().default('中国大陆'),
  strategy: z.enum(['自然触发', '强制搜索']).default('自然触发'),
  models: field(500).default('版本未知'),
  rule: required(100).default('正文命中 v1'),
  params: required().default('中立新会话 v1'),
  retries: z.number().int().min(0).max(3).default(2),
  note: field(500),
})
export type Config = z.infer<typeof configSchema> & { rules: Policies; provider?: Record<Platform, string> }
export type Round = {
  id: string
  pid: string
  bank: string
  no: number
  entry: Entry
  scope: 'formal' | 'explore'
  label: string
  config: Config
  signature: string
  starts: number
  ends: number
  created: number
  sealed: number | null
  createdBy: string
  version: number
  entity: Entity
  target: number
}
export const evidenceSchema = z.object({
  body: field(24000),
  network: field(3000),
  fresh: z.boolean().default(false),
  complete: z.boolean().default(false),
  ambiguous: z.boolean().default(false),
  risk: z.boolean().default(false),
  error: z
    .enum([
      '',
      'timeout',
      'rate',
      'refusal',
      'broken',
      'offline',
      'unknown',
      'failed',
      'restricted',
      'incomplete',
      'unverified',
    ])
    .default(''),
  citations: z.array(safeURL).max(60).default([]),
  search: z.array(safeURL).max(60).default([]),
  url: z.union([z.literal(''), safeURL]).default(''),
})
export type Proof = z.infer<typeof evidenceSchema>
export type Decision = { verdict: Cell; reason: string; risk: boolean; match: string; eligible: boolean }
export function cleanBody(raw: string) {
  return raw
    .normalize('NFKC')
    .replaceAll('**', '')
    .replaceAll('__', '')
    .split(
      /(?:\n|^)\s*(?:#{1,5}\s*)?(?:(?:以上)?(?:参考资料来源|参考来源|引用来源|来源列表|引用链接|参考资料|参考文献|参考链接|网页来源|引用资料|资料来源|检索来源|来源|相关链接|sources?|references?))\s*(?:[:：]|\n)/i,
    )[0]
    .replace(
      /^[ \t]*(?:>\s*)?(?:#{1,6}\s*)?(?:用户问题|用户提问|原始问题|提问|问题|(?:搜索|检索)结果(?:列表)?|历史记录|文章标题|网页标题|导航|网页链接)\s*[:：].*$/gim,
      '',
    )
    .replace(/^[ \t]*(?:\[\^?\d{1,4}\]|【\d{1,4}】)[^\n]*?https?:\/\/\S+.*$/gim, '')
    .replace(/!?\[[^\]]*]\([^)]*\)|<a\b[^>]*>[\s\S]*?<\/a>|<[^>]+>|(?:https?:\/\/|www\.)[^\s<，。]+/gi, ' ')
    .replace(/(?:[\w-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/gi, ' ')
    .trim()
}
// 手工路径只接受含过程及可核查结果位置的说明，仍需人工核实出处。
export function hasNetworkProof(value: string) {
  const s = value.normalize('NFKC').trim()
  if (
    s.length < 5 ||
    /未联网|未(?:能)?搜索|结果不明|无(?:法)?(?:确认|核实|核验|检索|搜索)|未见|没有(?:搜索|检索|联网|结果)|不确定|未实际|未执行|未知|仅(?:为?开关|开启)|未返回|失败|错误|异常|超时|断开|中断|限流|拒绝|不可(?:见|用|查)|无法访问|未完成|(?:failed|incomplete|unavailable|timed? out|unknown|not (?:available|executed|completed)|no results)/i.test(
      s,
    )
  )
    return false
  // “未显示检索结果”等否定句也含有检索和结果两类词。仅对动作或证据本身判断，
  // “已检索但未提及品牌”仍是正常的未提及样本。
  if (
    /(?:未|没有|无)(?:实际|进行|进行过|执行过|能|提供|返回|展示|显示|找到|看到|观察到|记录到|触发|调用|使用|启用|发生|有效|任何|明确|可核实|可核验|联网|网页){0,3}(?:检索|搜索|查询网页|联网记录)(?!到(?:该|本|目标|此|指定)?(?:品牌|企业|公司))|(?:检索|搜索)(?:的)?(?:结果|记录|证据|链接|来源)(?:为)?(?:空|零条|0\s*条|缺失|不可核验)|(?:not|never)\s+(?:performed|run|triggered|invoked|used)|(?:did not|didn't|no)\s+(?:web\s+)?search/i.test(
      s,
    )
  )
    return false
  const activity =
    /(?:检索|搜索|搜寻|已查阅|联网查|查询网页|web_search|search_info|search[. _-]?results?)/i.test(s)
  const trace =
    /(?:结果|执行|返回|记录|条目|过程|卡片|链接|定位|来源|引用|步骤|搜索了|[0-9一二三四五六七八九十]+\s*(?:条|个|页|篇|项)|completed|results?)/i.test(
      s,
    )
  return activity && trace
}
export function classify(input: Omit<Proof, 'error'> & { error: string }, entity: Entity): Decision {
  const invalid = (reason: string): Decision => ({
    verdict: 'UNKNOWN',
    reason,
    risk: false,
    match: '',
    eligible: false,
  })
  if (input.error) return invalid(errors[input.error as keyof typeof errors] || '调用失败')
  if (!input.fresh) return invalid('未确认新会话')
  if (!input.complete) return invalid('未确认回答完整')
  if (!hasNetworkProof(input.network)) return invalid('无可核验检索过程，普通回答观察')
  let body = cleanBody(input.body)
  if (!body) return invalid('缺少可核验的正文')
  // 判读必须保留标点和词界。去重所用的宽松标准化会把无关片段拼成品牌。
  if (
    /^(?:(?:抱歉|对不起|很抱歉)[，,。 ]*)?(?:我|系统)?(?:暂时|目前)?(?:无法|不能|不便|拒绝)(?:为[你您])?(?:回答|解答|协助|处理(?:此|该|这个)请求|满足(?:此|该|这个)请求|提供(?:相关|这类|此类|这个回答))/.test(
      body,
    ) ||
    /^(?:(?:抱歉|对不起|很抱歉)[，,。 ]*)?(?:我|系统)?(?:暂时|目前)?(?:无法|不能|不便|拒绝)(?:为[你您])?(?:帮助[你您](?:完成|处理|回答)|提供(?:这方面的?|此问题的|您所需的|该类|这项))/.test(
      body,
    ) ||
    /^(?:(?:i(?: am|'m) )?sorry[,.! ]+)?i (?:cannot|can['’]t|am unable to) (?:answer|assist|comply|fulfill|provide (?:that|this|the requested) (?:information|answer)|help with that)\b/i.test(
      body,
    )
  )
    return invalid(errors.refusal)
  const fold = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{Cf}]/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
  const original = fold(body)
  let text = original
  for (const x of list(entity.exclusions).map(fold).filter(Boolean)) text = text.replaceAll(x, ' ')
  const match =
    namesOf(entity).find((x) => {
      const name = fold(x)
      if (!name) return false
      let i = text.indexOf(name)
      while (i >= 0) {
        const left = /^[a-z0-9]/.test(name) && /[a-z0-9]/.test(text[i - 1] || '')
        const right = /[a-z0-9]$/.test(name) && /[a-z0-9]/.test(text[i + name.length] || '')
        if (!left && !right) return true
        i = text.indexOf(name, i + 1)
      }
      return false
    }) || ''
  const risk =
    input.risk ||
    (!!match && /虚假|不推荐|投诉|负面|欺诈|违规|谨慎|过期|纠纷|失信|骗局|风险|不建议/.test(body))
  if (input.ambiguous) return { verdict: 'UNKNOWN', reason: '同名待消歧', match, eligible: true, risk }
  return {
    verdict: match ? 'HIT' : 'MISS',
    reason: match ? '回答正文明确提及' : original !== text ? '已排除同名主体' : '正文未提及企业',
    risk,
    match,
    eligible: true,
  }
}
export const readable = (rule: Policy) => rule.capture && rule.retain && rule.stats && rule.display
