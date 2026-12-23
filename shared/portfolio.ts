import type { PortfolioData } from '../server/services/portfolio'

export type Company = PortfolioData['items'][number]
export const labels = {
  all: '全部企业',
  renew: '续费跟进',
  delivery: '交付异常',
  loss: '覆盖流失',
  tasks: '任务异常',
  retest: '复测待办',
  billing: '待核账',
  contract: '签认缺口',
  missing: '数据缺口',
  quiet: '暂无提示',
}
export type Filter = keyof typeof labels
export function flags(x: Company): Filter[] {
  const risks: Filter[] = []
  const c = x.coverage
  if (x.daysLeft !== null && x.daysLeft <= 30) risks.push('renew')
  if (x.delivery.failed || x.delivery.late || x.delivery.reissue) risks.push('delivery')
  if (c?.lost) risks.push('loss')
  if (x.jobs.failed || x.jobs.uncertain || x.jobs.stalled) risks.push('tasks')
  if (x.retests.due || x.retests.blocked) risks.push('retest')
  if (x.cost.unchecked) risks.push('billing')
  if (x.missing) risks.push('contract')
  if (
    !x.start ||
    !x.end ||
    !x.facts ||
    !c ||
    c.baseline === null ||
    c.valid < c.planned ||
    c.total !== x.confirmed
  )
    risks.push('missing')
  return risks.length ? risks : ['quiet']
}
