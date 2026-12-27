import { z } from 'zod'
import { beijingDay } from '../../shared/cockpit'
import { customer, type Ctx } from '../auth'
import { day, ensure, uid } from '../db'
import { project } from './enterprise'

const count = z.int().nonnegative().nullable()
const confirmation = z.strictObject({
  start: z.iso.date(),
  period: z.enum(['before', 'current']),
  days: z.int().min(1).max(30),
  visits: count,
  inquiries: count,
  deals: count,
  source: z.enum(['analytics', 'crm', 'both']),
  previousId: z.string().min(1).max(64).nullable(),
})
type Confirmation = z.infer<typeof confirmation>
type Summary = Pick<Confirmation, 'days' | 'visits' | 'inquiries' | 'deals' | 'source'> & {
  id: string
  created: number
}

function windowFor({ start = '', end }: ReturnType<typeof project>, now: number) {
  const today = beijingDay(now)
  const first = Date.parse(start + 'T00:00:00+08:00')
  const started = first <= today
  const until = end ? Math.min(today, Date.parse(end + 'T00:00:00+08:00') + day) : today
  const days = started ? Math.max(0, Math.min(30, (until - first) / day)) : 0
  return { start, started, days }
}

function latest(ctx: Ctx, window: ReturnType<typeof windowFor>, period: Confirmation['period']) {
  if (!window.started || (period === 'current' && window.days === 0)) return null
  const record = ctx.db.get<Summary>(
    `SELECT id, days, visits, inquiries, deals, source, created FROM customer_outcomes
     WHERE pid=? AND start=? AND period=? ORDER BY seq DESC LIMIT 1`,
    ctx.pid,
    window.start,
    period,
  )
  // 服务期缩短后，越界的累计值仅留档，不能推算成更短周期的成绩。
  if (record && period === 'current' && record.days > window.days) return null
  return record ?? null
}

export function customerOutcomes(ctx: Ctx, profile = project(ctx)) {
  const window = windowFor(profile, Date.now())
  return {
    start: window.start,
    started: window.started,
    days: window.days,
    before: latest(ctx, window, 'before'),
    current: latest(ctx, window, 'current'),
  }
}

export function confirmCustomerOutcomes(ctx: Ctx, body: unknown) {
  customer(ctx)
  const { start, period, days, visits, inquiries, deals, source, previousId } = confirmation.parse(body)
  ensure(visits !== null || inquiries !== null, '请至少填写一项实绩，未测量的项目留空')
  ensure(source !== 'analytics' || inquiries === null, '有效询盘需要客户跟进记录')
  ensure(source !== 'crm' || visits === null, 'AI 引荐到访需要站点统计')
  ensure(deals === null || (inquiries !== null && deals <= inquiries), '请填写有效询盘数，成交不能超过询盘')

  const now = Date.now()
  const window = windowFor(project(ctx), now)
  ensure(start === window.start, '服务起日已变更，请刷新后确认', 409)
  ensure(window.started, '服务前 30 天尚未结束')
  ensure(days === (period === 'before' ? 30 : window.days), '统计天数已变化，请刷新后核对', 409)
  const last = latest(ctx, window, period)
  ensure(previousId === (last?.id ?? null), '已有新的客户确认，请刷新后核对', 409)
  const id = uid('outcome')
  ctx.db.run(
    `INSERT INTO customer_outcomes(id, pid, start, period, days, visits, inquiries, deals, source, created)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
    id,
    ctx.pid,
    start,
    period,
    days,
    visits,
    inquiries,
    deals,
    source,
    now,
  )
  return id
}
