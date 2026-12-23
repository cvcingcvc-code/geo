import type { Ctx } from '../auth'
import { operations } from '../auth'
import type { Period } from './brief'
import type { Entry, summarize } from '../../shared/coverage'
import { entrySchema } from '../../shared/monitor'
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
export function scheduledReports(ctx: Ctx, entry?: Entry) {
  const { db, pid } = ctx
  const now = Date.now()
  // 保留所有未就绪任务，已通过的按验收时间取每个入口最近 60 份，包括刚重建的历史包。
  const runs = db.all<DeliveryRun & { hadPacket: number }>(
    `WITH ranked AS (
     SELECT id,pid,rid,entry,period,cutoff,due,status,summary,note,created,updated,attempts,
     digest IS NOT NULL AS hadPacket,
     row_number() OVER (PARTITION BY entry,status ORDER BY updated DESC,cutoff DESC,id) AS position
     FROM delivery_runs WHERE pid=? AND (? IS NULL OR entry=?) AND (? OR status='ready')
    )
    SELECT id,pid,rid,entry,period,cutoff,due,status,summary,note,created,updated,attempts,hadPacket
    FROM ranked WHERE status<>'ready' OR position<=60 ORDER BY updated DESC,cutoff DESC,id`,
    pid,
    entry ?? null,
    entry ?? null,
    ctx.role === 'customer' ? 0 : 1,
  )
  return runs.map(({ hadPacket, ...row }) => ({
    ...row,
    late: row.status !== 'ready' && !hadPacket && row.cutoff + 8 * 3600000 <= now,
    rebuild: row.status !== 'ready' && !!hadPacket,
    summary:
      ctx.role === 'customer' || row.summary === '{}'
        ? null
        : (JSON.parse(row.summary) as ReturnType<typeof summarize>),
  }))
}
export function retryDelivery(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { id, entry } = z.object({ id: required(), entry: entrySchema.optional() }).parse(body)
  const now = Date.now()
  ensure(
    ctx.db.run(
      `UPDATE delivery_runs SET attempts=0,status='summarized',due=max(?,cutoff+450*60000),updated=?,owner=?,note='已申请重新生成'
        WHERE id=? AND pid=? AND (? IS NULL OR entry=?) AND status='failed'`,
      now,
      now,
      ctx.user.id,
      id,
      ctx.pid,
      entry ?? null,
      entry ?? null,
    ).changes,
    '仅失败的交付任务可重试',
  )
  return id
}
