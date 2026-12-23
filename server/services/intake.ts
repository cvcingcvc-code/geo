import { z } from 'zod'
import { platforms } from '../../shared/coverage'
import { evidenceSchema, readable } from '../../shared/monitor'
import { date, required } from '../../shared/project'
import { operations, type Ctx } from '../auth'
import { ensure, Problem } from '../db'
import { round } from './rounds'
import { cellInfo, record } from './evidence'

const schema = z.object({
  rid: required(),
  approved: z.literal(true),
  rows: z
    .array(
      evidenceSchema
        .extend({
          qid: required(),
          question: required(3000),
          platform: z.enum(platforms),
          observed: date,
        })
        .strict(),
    )
    .min(1)
    .max(600),
})
// 由命令总线包裹事务。途中出现错题、无权限或重复采样时整份回滚。
export function importEvidence(ctx: Ctx, input: unknown) {
  operations(ctx)
  const { rid, rows } = schema.parse(input)
  const { pid, db } = ctx
  const r = round(ctx, rid)
  ensure(!r.sealed && r.entry !== 'api', '请选择仍在采样中的人工入口或模拟轮次')
  const seen = new Set<string>()
  for (const [i, row] of rows.entries()) {
    try {
      const { qid, platform, question, ...data } = row
      const { id } = db.one<{ id: string }>(
        'SELECT id FROM cells WHERE pid=? AND rid=? AND qid=? AND platform=?',
        pid,
        rid,
        qid,
        platform,
      )
      const { cell, rule } = cellInfo(ctx, id)
      ensure(readable(rule), '该平台缺少采样或留存权限')
      ensure(cell.text === question, '原问与冻结版本不一致')
      ensure(!seen.has(id), '同一采样格重复出现')
      seen.add(id)
      ensure(
        !db.get('SELECT id FROM attempts WHERE pid=? AND cell=? AND observed>=?', pid, id, row.observed),
        '本次采样时间必须晚于此前记录',
      )
      ensure(data.error || data.body, '缺少正文和异常原因')
      record(ctx, { cell: id, ...data })
    } catch (e) {
      if (e instanceof Problem) throw new Problem('第 ' + (i + 1) + ' 个有效数据行，' + e.message, e.status)
      throw e
    }
  }
  return rid
}
