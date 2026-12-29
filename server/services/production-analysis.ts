import { briefFor } from '../../shared/editorial'
import { guidance } from '../../shared/content'
import { results } from '../../shared/coverage'
import type { Profile } from '../../shared/project'
import { normalized } from '../../shared/questions'
import type { ProductionPlan } from '../../shared/production'
import type { Decision } from './content'
import type { Material } from './research'
import type { Question } from './questions'
import type { readRows } from './rounds'
import type { contentRows } from './content-scope'

type Sample = ReturnType<typeof readRows>[number]
export function productionPlan(
  profile: Profile,
  pages: Material[],
  q: Question,
  row?: Sample | ReturnType<typeof contentRows>[number],
  decision?: Decision,
  supported = false,
): ProductionPlan {
  const present = !row
    ? '未关联正式检测'
    : 'description' in row
      ? row.description + '，有效回答 ' + row.eligible.length + '/' + row.chosen.length
      : results[row.result] + '，有效回答 ' + (4 - row.missing) + '/4'
  const write = row?.result === 'NOT_FOUND'
  const action = decision?.plan.action || (!q.demand ? '补调研' : !write ? '补测' : '撰写新稿')
  const brief = briefFor({ text: q.text, kind: q.kind, action, table: false })
  const page = /价格|收费|报价|计价|费用/.test(q.text)
    ? '报价页'
    : /案例|客户实例/.test(q.text)
      ? '公开案例'
      : /资质|主体|企业/.test(q.text)
        ? '企业官网'
        : '产品页'
  const existing = pages.filter((m) => m.category === page)
  const linked = q.keyword && existing.some((m) => normalized(m.content).includes(normalized(q.keyword)))
  const needed: string[] = []
  const observed: string[] = [present]
  const assumptions: string[] = []
  if (!profile.brand || !profile.business || !profile.industry) {
    needed.push('补全品牌、行业和主营业务，核对同名主体、别名和排除词。')
    observed.push('企业档案缺项')
  }
  if (!profile.website) needed.push('补录官网及可公开阅读的页面地址。')
  if (!profile.products) needed.push('补录产品或服务介绍、使用限制和交付说明。')
  if (!q.keyword || !q.intent) needed.push('核实核心关键词和真实用户意图。')
  if (!q.demand) needed.push('取得授权的独立需求记录并去重。')
  if (!q.confirmedAt) needed.push('请客户核对该原问与采样入口。')
  if (!row || row.missing) needed.push('按原问取得可核验的联网回答并封存。')
  if (!existing.length) {
    observed.push('未登记' + page + '资料')
    needed.push('核对' + page + '是否存在、能否公开访问以及正文是否回答原问。')
  } else if (!linked) {
    assumptions.push('已登记的' + page + '与本问可能不匹配，需逐段核对。')
  }
  if (existing.some((m) => /全网第一|行业领先|最佳|顶级|绝对|百分百|保证效果|独家/.test(m.content))) {
    assumptions.push('已登记页面存在宣传性措辞，建议改用可核实的条款。')
  }
  if (!pages.some((m) => m.category === '行业资料'))
    needed.push('核对可引用的行业规范、权威资料和版本日期。')
  if (!pages.some((m) => m.category === '公开案例') && /案例|项目|客户|实践|经验/.test(q.text))
    needed.push('补充脱敏项目记录和公开授权。')
  if (pages.some((m) => m.category === '同行页面'))
    assumptions.push('核对已登记的同行页面是否提供了更具体的资料。')
  if (!supported) needed.push(brief.needs)
  if (!decision) needed.push('保存对应渠道的发文决策，逐题选定已审核、可公开的有效事实。')
  if (!assumptions.length)
    assumptions.push(write ? '先核查企业主体、正文与问句的对应关系。' : '暂不推断未覆盖原因。')
  // 内部排期使用透明的规则分，不推算流量、收入或平台排序。
  const score =
    (write ? 30 : 0) +
    (supported ? 25 : 0) +
    (q.demand ? 15 : 0) +
    (q.kind === '选购题' ? 10 : 0) +
    (q.priority ? Math.max(1, 21 - Math.ceil(q.priority / 5)) : 0)
  return {
    text: q.text,
    keyword: q.keyword,
    intent: q.intent,
    topic: q.topic,
    score,
    observation: observed.join('。'),
    assumption: assumptions.join(''),
    unknown: '无法据此确认平台选取原因、同行资料优势或页面是否被索引。',
    page,
    needed,
    next: guidance[action],
  }
}
