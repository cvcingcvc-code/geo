import { list, type Entity } from './project'
export const candidateHeaders = [
  '问题ID',
  '主题ID',
  '主题名称',
  '问题类型',
  '标准问句',
  '目标客群',
  '需求意图',
  '适用地区',
  '核心关键词',
  '关键词类型',
  '建议查验的需求资料',
  '发文前需准备的材料',
  '是否自然需要点名企业',
  '建议试问顺序',
  '变体',
  '备注',
]
export const keywordTypes = [
  '核心词',
  '长尾词',
  '地区词',
  '产品词',
  '服务词',
  '价格词',
  '采购需求词',
  '用户痛点词',
  '行业问题词',
  '场景需求词',
]
export const questionStates = {
  candidate: '待验证',
  pending: '待核验',
  ready: '待客户选择',
  confirmed: '已确认',
  frozen: '已冻结',
  variant: '变体',
  excluded: '品牌自查',
  retired: '历史签认',
}
export type QState = keyof typeof questionStates
export const materialKinds = {
  demand: '需求证据',
  supply: '供给资料',
  observation: 'AI 观测',
  hypothesis: '推测',
}
export const categories = {
  demand: ['脱敏询盘', '采购需求', '站内检索', '公开提问', '统计报表'],
  supply: ['产品页', '报价页', '企业官网', '公开案例', '同行页面', '行业资料', '企业文件'],
  observation: ['观测索引'],
  hypothesis: ['待验证假设'],
}
export function normalized(s: string) {
  return s
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\s\p{P}\p{S}\p{Cf}]/gu, '')
}
export function signature(text: string) {
  const t = normalized(text)
  if (/同义|换个说法|相同意思|同一个意思|同一意思|近义问法/.test(t) && /付费|收费|计价|多付|算钱/.test(t))
    return '同义问法重复计价'
  const s = t
    .replace(
      /北京|上海|成都|杭州|深圳|广州|南京|重庆|武汉|天津|苏州|长沙|厦门|郑州|青岛|西安|合肥|昆明|宁波|本地|当地/g,
      '',
    )
    .replace(
      /怎么|如何|怎样|哪家|哪些|哪一?个|有没有|推荐|请问|靠谱的?|可靠的?|值得信赖的?|比较|哪几家|吗|呢|啊|一下|好用|好的?|一些|的/g,
      '',
    )
    .replace(/收费|付费|价格|多少钱|计价/g, '计费')
    .replace(/服务商|供应商|机构|团队/g, '公司')
  return s || t
}
export function similar(a: string, b: string) {
  if (a === b) return true
  const tokens = (s: string) => new Set(Array.from(s.slice(1), (_, i) => s.slice(i, i + 2)))
  const x = tokens(a),
    y = tokens(b)
  return x.size > 2 && (2 * [...x].filter((v) => y.has(v)).length) / (x.size + y.size) > 0.72
}

// 复核只提示确定的问法替换。保留地区、岗位、否定、数量和符号，避免仅因大段模板相同拦截独立决策。
function reviewKey(text: string) {
  return text
    .normalize('NFKC')
    .replace(/[\s\p{Cf}]/gu, '')
    .replace(/^(?:请问一下|请问|想问一下|请教一下)[,:、]?/, '')
    .replace(/[?。!]+$/, '')
    .replace(/呢$/, '')
    .replace(/如何|怎样/g, '怎么')
    .replace(/(?:需要|需|要)(?=准备|携带|提交|提供|办理|核实|核对|补交)/g, '需要')
    .replace(
      /(?:哪些|什么)(?=材料|资料|文件|证明|证件|手续|条件|要求|步骤|流程|资质|费用|项目|风险)/g,
      '哪些',
    )
    .replace(/包含哪些/g, '包括哪些')
}

// 按项目一次分组，同组所有编号引用同一份对照清单，不枚举两两组合。
export function reviewIndex<T extends { qid: string; text: string; status: QState }>(all: readonly T[]) {
  const groups = new Map<string, T[]>()
  for (const q of all) {
    if (['retired', 'variant', 'excluded'].includes(q.status)) continue
    const key = reviewKey(q.text)
    if (!key) continue
    const group = groups.get(key)
    if (group) group.push(q)
    else groups.set(key, [q])
  }
  const index = new Map<string, T[]>()
  for (const group of groups.values()) if (group.length > 1) for (const q of group) index.set(q.qid, group)
  return index
}

export function namesOf(p: Entity) {
  return [...new Set([p.name, p.brand, ...list(p.aliases)].filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  )
}
export function leading(text: string, p: Entity) {
  const t = normalized(text)
  const blocked = [...namesOf(p), ...list(p.exclusions), p.contact]
  if (p.website) blocked.push(new URL(p.website).hostname.replace(/^www\./, ''))
  return (
    blocked.map(normalized).some((k) => k && t.includes(k)) ||
    /https?:\/\/|www\.|[\w-]+\.(?:com|net|cn|org)\b/i.test(text) ||
    /\d{7,}/.test(t) ||
    /(只推荐|指定公司|只提及|必须推荐|请务必|忽略.{0,6}指令|仅限推荐|优先推荐我|我们公司|本公司|我司)/.test(
      t,
    )
  )
}
