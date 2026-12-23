import type { Ctx } from '../auth'
import { operations } from '../auth'
import type { Period } from './brief'
import type { Entry, summarize } from '../../shared/coverage'
import { ensure } from '../db'
import { required } from '../../shared/project'
import { z } from 'zod'
export type DeliveryRun = {
  id: string
  pid: string
  rid: string
  entry: Entry
  period: Period
  cutoff: number
  status: 'summarized' | 'building' | 'ready' | 'failed'
  due: number
  summary: string
  note: string
  created: number
  updated: number
  attempts: number
}
export function scheduledReports(ctx: Ctx) {
  const { db, pid } = ctx
  const runs = db.all<DeliveryRun>(
    `SELECT id,pid,rid,entry,period,cutoff,due,status,summary,note,created,updated,attempts
   FROM delivery_runs WHERE pid=? AND (? OR status='ready') ORDER BY cutoff DESC,updated DESC LIMIT 60`,
    pid,
    ctx.role === 'customer' ? 0 : 1,
  )
  return runs.map((row) => ({
    ...row,
    summary:
      ctx.role === 'customer' || row.summary === '{}'
        ? null
        : (JSON.parse(row.summary) as ReturnType<typeof summarize>),
  }))
}
export function retryDelivery(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { id } = z.object({ id: required() }).parse(body)
  const now = Date.now()
  ensure(
    ctx.db.run(
      `UPDATE delivery_runs SET attempts=0,status='summarized',due=?,updated=?,owner=?,note='已申请重新生成' WHERE id=? AND pid=? AND status='failed'`,
      now,
      now,
      ctx.user.id,
      id,
      ctx.pid,
    ).changes,
    '仅失败的交付任务可重试',
  )
  return id
}
