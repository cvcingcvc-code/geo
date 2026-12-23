import { z } from 'zod'
import { required, field } from '../../shared/project'
import { type Ctx } from '../auth'
import { ensure } from '../db'
import { project } from '../services/enterprise'
import { researchReport } from '../services/research'
import { extract } from '../services/questions'
import { dashboard, round } from '../services/rounds'
import { diagnose, generate, assertPublishable } from '../services/content'
import { formats } from '../../shared/content'
export const localParams = z.object({
  agent: z.enum(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']),
  id: field(),
  rid: field(),
  qid: field(),
  decisions: z.array(required()).max(10).default([]),
  facts: z.array(required()).max(30).default([]),
  format: z.enum(formats).optional(),
})
export function local(ctx: Ctx, raw: unknown) {
  const input = localParams.parse(raw)
  const p = project(ctx)
  switch (input.agent) {
    case 'A': {
      const fields = [
        ['品牌', p.brand],
        ['服务地区', p.areas],
        ['企业官网', p.website],
        ['目标客户', p.audience],
        ['行业', p.industry],
        ['业务', p.business],
      ]
      const missing = fields.filter((x) => !x[1]).map((x) => x[0])
      return missing.length ? '待完善：' + missing.join('、') : '基本档案已齐备，公开事实仍需单独审核'
    }
    case 'B': {
      const report = researchReport(ctx)
      return `需求 ${report.demand} 份，供给 ${report.supply} 份，观测 ${report.observations} 条。${report.gaps.join('、')}`
    }
    case 'C':
      return '已处理询盘，末条编号 ' + extract(ctx, { id: input.id })
    case 'D': {
      const r = round(ctx, input.rid),
        s = dashboard(ctx, r.entry, r.id).summary
      return `本地计划核对：有效 ${s.valid} / ${s.planned} 次，缺 ${s.planned - s.valid} 次。没有发起外部请求。`
    }
    case 'E': {
      const diagnosis = diagnose(ctx, input)
      return diagnosis.qid + ' · ' + diagnosis.action + '。' + diagnosis.observation
    }
    case 'F':
      return '已起草，请核对文稿 ' + generate(ctx, input)
    case 'G': {
      const v = assertPublishable(ctx, input.id)
      return `版本 ${v.version}：事实与引用规则通过，仍需客户与审核人确认。`
    }
    case 'H': {
      const r = round(ctx, input.rid)
      ensure(r.sealed, '尚未封存')
      const s = dashboard(ctx, r.entry, r.id).summary
      return `第 ${r.no} 轮已封存，搜到 ${s.FOUND} 条，未搜到 ${s.NOT_FOUND} 条，待核实 ${s.PENDING} 条。请在客户交付下载。`
    }
  }
}
