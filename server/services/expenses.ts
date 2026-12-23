import { z } from 'zod'
import { operations, type Ctx } from '../auth'
import { day, ensure } from '../db'
import { platforms } from '../../shared/coverage'
import { beijingOffset, beijingTime, type ExpenseChannel, type ExpenseEntry } from '../../shared/expenses'

const querySchema = z.strictObject({
  channel: z.enum(['all', ...platforms, 'generation', 'unknown', 'other']).default('all'),
  state: z.enum(['all', 'pending', 'settled', 'overrun']).default('all'),
  date: z.iso.date().optional(),
  limit: z
    .string()
    .regex(/^(?:[1-9]\d{0,2}|1000)$/)
    .default('1000'),
  cursor: z.string().min(1).max(80).optional(),
})
const totals = () => ({ calls: 0, settled: 0, pending: 0, actualCents: 0, pendingCents: 0, overruns: 0 })
type Totals = ReturnType<typeof totals>
function add(group: Totals, item: Totals) {
  for (const k of Object.keys(group) as (keyof Totals)[]) group[k] += item[k]
}
// 账务统计只读取本企业预占及其已核账记录。仅允许列表中的服务会出现在回包和下载文件中。
const channelSql = `CASE WHEN j.kind='detection' THEN
  CASE WHEN x.platform IN ('doubao','qwen','yuanbao','deepseek') THEN x.platform ELSE 'unknown' END
  WHEN j.kind='generation' THEN 'generation' ELSE 'other' END`
const source = ` FROM costs c
 JOIN jobs j ON j.pid=c.pid AND j.id=c.job
 LEFT JOIN cells x ON x.pid=c.pid AND x.id=j.cell
 LEFT JOIN settlements s ON s.pid=c.pid AND s.job=c.job AND s.created<=? `
const bounds = ' WHERE c.pid=? AND c.created BETWEEN ? AND ?'
const stateClause = {
  all: '',
  settled: ' AND s.job IS NOT NULL',
  pending: ' AND s.job IS NULL',
  overrun: ' AND s.cents>c.cents',
}
export function expenses(ctx: Ctx, window: string, query: Record<string, string> = {}) {
  operations(ctx)
  ensure(['1', '7', '30'].includes(window), '请选择今日、近 7 天或近 30 天')
  const { channel, state, date, cursor, limit } = querySchema.parse(query)
  const scope = [window, channel, state, date || 'all', ''].join('.')
  const now = Date.now()
  let asOf = now,
    offset = 0
  if (cursor) {
    const match = /^(\d{13})\.(0|[1-9]\d{0,6})$/.exec(cursor.slice(scope.length))
    ensure(cursor.startsWith(scope) && match, '无效的费用分页参数')
    asOf = Number(match[1])
    offset = Number(match[2])
    ensure(
      asOf <= now && now - asOf <= 15 * 60_000 && offset <= Number(window) * 100000,
      '查询已过期，请刷新成本明细',
    )
  }
  const start = Math.floor((asOf + beijingOffset) / day) * day - beijingOffset - (Number(window) - 1) * day
  const selected = date ? Date.parse(date + 'T00:00:00+08:00') : start
  ensure(selected >= start && selected <= asOf, '筛选日期不在当前时间范围内')
  const { db, pid } = ctx
  // 按预占日分组。延后核账只修正原日实付；零元核账也有核账记录。
  const groups = db.all<Totals & { channel: ExpenseChannel; date: string }>(
    `
 SELECT strftime('%Y-%m-%d',c.created/1000,'unixepoch','+8 hours') date, ${channelSql} channel,
 COUNT(*) calls, COUNT(s.job) settled, COUNT(*)-COUNT(s.job) pending,
 COALESCE(SUM(s.cents),0) actualCents,
 SUM(CASE WHEN s.job IS NULL THEN c.cents ELSE 0 END) pendingCents,
 SUM(CASE WHEN s.cents>c.cents THEN 1 ELSE 0 END) overruns
 ${source} ${bounds} GROUP BY 1,2 ORDER BY 1 DESC,2`,
    asOf,
    pid,
    start,
    asOf,
  )
  const summary = totals()
  const days = new Map<string, Totals>()
  const channels = new Map<ExpenseChannel, Totals>()
  let matched = 0
  for (const group of groups) {
    add(summary, group)
    const d = days.get(group.date) ?? totals(),
      c = channels.get(group.channel) ?? totals()
    add(d, group)
    add(c, group)
    days.set(group.date, d)
    channels.set(group.channel, c)
    if ((!date || group.date === date) && (channel === 'all' || group.channel === channel)) {
      matched += state === 'all' ? group.calls : state === 'overrun' ? group.overruns : group[state]
    }
  }
  ensure(offset === 0 || offset < matched, '费用明细已变更，请重新查询')
  const rows = db.all<ExpenseEntry>(
    `SELECT c.created, ${channelSql} channel,r.no roundNo,
 c.cents reservedCents,s.cents actualCents,s.created settledAt
 ${source}
 LEFT JOIN rounds r ON r.pid=c.pid AND r.id=x.rid
 ${bounds} ${stateClause[state]} ${channel === 'all' ? '' : ' AND ' + channelSql + '=?'}
 ORDER BY c.created DESC,c.id DESC LIMIT ? OFFSET ?`,
    asOf,
    pid,
    selected,
    date ? Math.min(selected + day - 1, asOf) : asOf,
    ...(channel === 'all' ? [] : [channel]),
    Number(limit),
    offset,
  )
  const pageKey = scope + asOf + '.'
  return {
    start: beijingTime(start).slice(0, 10),
    asOf,
    summary,
    byChannel: [...channels]
      .map(([channel, g]) => ({ channel, ...g }))
      .sort((a, b) => b.actualCents - a.actualCents || b.calls - a.calls),
    byDay: [...days].map(([date, g]) => ({ date, ...g })),
    matched,
    rows,
    offset,
    firstCursor: pageKey + '0',
    nextCursor: offset + rows.length < matched ? pageKey + (offset + rows.length) : null,
  }
}
export type ExpenseAnalysisData = ReturnType<typeof expenses>
