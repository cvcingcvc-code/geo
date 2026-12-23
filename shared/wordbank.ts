import { questionStates, signature } from './questions'
import type { Question } from '../server/services/questions'
import type { Platform } from './coverage'

export const careerThemes = [
  '求职',
  '招聘',
  '简历',
  '面试',
  '职业规划',
  '职场新人',
  '转行',
  '就业',
  '应届毕业生',
  '薪资沟通',
  '劳动关系',
  '职场沟通',
  '职业成长',
  '管理能力',
  '职业技能',
  '个人发展',
] as const
export const expansionKinds = [
  '行业词',
  '产品词',
  '服务词',
  '地区词',
  '需求词',
  '场景词',
  '价格词',
  '推荐词',
  '对比词',
  '品牌词',
  '决策词',
  '采购词',
  '长尾词',
  '高转化问题',
] as const
export const sizes = ['100', '150', '300', '500', '1000', '3000', '自定义']
export const actionLabels = {
  generate: '批量拓词',
  import: '导入清单',
  edit: '批量整理',
  career: '职场规划',
  consultation: '咨询摘录',
}
export type Batch = {
  id: string
  version: number
  kind: keyof typeof actionLabels
  added: number
  merged: number
  blocked: number
  skipped: number
  qids: string[]
  created: number
  actor: string
}
export type PlanItem = { qid: string; title: string; channel: string; position: number; day: number }
export type Sampling = {
  qid: string
  platform: Platform
  selected: boolean
  verdict: 'HIT' | 'MISS' | 'UNKNOWN'
}
export type Wordbank = {
  batches: Batch[]
  career: string
  high: string[]
  focus: string[]
  plans: PlanItem[]
  rid: string
  sampling: Sampling[]
  started: number
}
const buying =
  /报价|预算|价格|付费|采购|询价|费用|选购|合同|购买|下单|验收|退款|退费|供应商|服务商|比价|性价比|试用/
const choice = /对比|筛选|辨别|选择|区别|评估|判断|决策|比较|推荐|决定|核对|识别|核实|验证/
const practice =
  /操作|步骤|流程|清单|示例|案例|准备|模板|记录|材料|方案|应对|解决|复盘|话术|执行|练习|计划|面试/
const barrier = /失败|异常|不符|风险|避免|错误|纠正|中断|延期|困难|障碍|争议|分歧|纠纷|陷阱/
const topics: [string, RegExp][] = [
  ['简历', /简历|求职信/],
  ['面试', /面试|笔试/],
  ['薪资沟通', /薪资|薪酬|谈薪/],
  ['招聘', /招聘|录用/],
  ['求职', /求职|投递/],
  ['报价与计费', /价格|收费|报价|付费|预算|计费/],
  ['采购与选型', buying],
  ['比较与决策', choice],
  ['风险处理', barrier],
  ['服务流程', practice],
  ['使用场景', /场景|适合|能否|是否/],
]
export const autoTopic = (s: string) => topics.find(([, rule]) => rule.test(s))?.[0] || '基础认知'
type RankInput = Pick<Question, 'text' | 'keyword' | 'audience' | 'kind'> &
  Partial<Pick<Question, 'demand' | 'status'>>
// 分数是可解释的人工规则排序，不预测流量。模板生成的文案永远不会获得真实需求加分。
export function questionRank(q: RankInput) {
  const reasons: string[] = []
  const add = (ok: boolean, n: number, why: string) => {
    if (!ok) return 0
    reasons.push(why + ' +' + n)
    return n
  }
  const intent = Math.min(
    100,
    10 +
      add(buying.test(q.text), 45, '交易信号') +
      add(choice.test(q.text), 20, '决策信号') +
      add(q.kind === '选购题', 15, '选购需求') +
      add(practice.test(q.text), 10, '执行意向'),
  )
  const value = Math.min(
    100,
    Math.round(intent * 0.36) +
      add(!!q.keyword, 10, '明确关键词') +
      add(!!q.audience, 8, '明确客群') +
      add(practice.test(q.text), 14, '行动指向') +
      add(barrier.test(q.text), 12, '真实风险待查') +
      add(!!q.demand, 20, '已关联需求'),
  )
  const excluded = ['variant', 'excluded', 'retired'].includes(q.status || '')
  return {
    intent,
    value: excluded ? 0 : value,
    reason: excluded ? '变体、品牌自查或历史题不参加候选排序' : reasons.join('、') || '仅基础分',
  }
}

// 只对确定的同义模式自动归并；保留否定、数额、对象和影响决策的条件，歧义留给人工复核。
export function intentKey(text: string) {
  return signature(text)
    .replace(/(?:撰写|制作|编写|修改|优化|润色)(?:个人)?简历/u, (m) =>
      m.match(/修改|优化|润色/) ? '简历修改' : '简历写',
    )
    .replace(/(?:个人)?简历(?:撰写|制作|编写|写作)/g, '简历写')
    .replace(/^写(?:个人)?简历$/, '简历写')
    .replace(/^面试自我介绍(?:准备|做|写)$/, '面试自我介绍')
    .replace(/薪水|薪资|薪酬|工资/g, '薪资')
    .replace(/费用|收费标准|付费标准|报价标准|计费标准|价钱/g, '计费')
    .replace(/(?:需要|要)计费/g, '计费')
    .replace(/(?:费用|计费|报价)(?:是)?多少$/, '计费')
    .replace(/哪种方式|办法有|方法有/g, '办法')
}
export function questionSheet(rows: Question[]) {
  return [
    [
      '问题ID',
      '标准问句',
      '主题',
      '核心关键词',
      '问题类型',
      '目标客群',
      '需求意图',
      '关键词类型',
      '价值评分',
      '商业意向',
      '问题状态',
      '主问题',
      '建议试问顺序',
      '需求资料ID',
      '处理说明',
      '行业',
      '岗位',
      '城市',
      '工作年限',
    ],
    ...rows.map((q) => {
      const r = questionRank(q)
      return [
        q.qid,
        q.text,
        q.topic,
        q.keyword,
        q.kind,
        q.audience,
        q.intent,
        q.original['关键词类型'] || '',
        String(r.value),
        String(r.intent),
        questionStates[q.status],
        q.parent || '',
        q.priority ? String(q.priority) : '',
        q.demand || '',
        q.reason,
        ...['行业', '岗位', '城市', '工作年限'].map((k) => q.original[k] || ''),
      ]
    }),
  ]
}
export function planSheet(rows: PlanItem[]) {
  return [
    ['计划序号', '计划第几天', '目标问题', '文章选题', '目标渠道', '任务性质'],
    ...rows.map((x) => [
      String(x.position),
      String(x.day),
      x.qid,
      x.title,
      x.channel,
      '选题计划，非已成稿或已发布',
    ]),
  ]
}

export function consultationQuestions(text: string) {
  return [
    ...new Set(
      text
        .split(/[。！\n]|(?<=[?？])/)
        .map((t) => t.trim())
        .filter((s) => s.length >= 4 && s.length <= 400 && /吗|怎么|如何|怎样|哪|能否|是否|[?？]/.test(s))
        .slice(0, 20),
    ),
  ]
}
