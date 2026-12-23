import { beijingDay } from '../../shared/cockpit'
import { compare, summarize, type Entry } from '../../shared/coverage'
import { entrySchema } from '../../shared/monitor'
import { audit, operations, projects, type Ctx, type User } from '../auth'
import { day, ensure } from '../db'
import { readRows, round } from './rounds'
import { entryAllowed } from './rules'
import { z } from 'zod'
import { entries } from '../../shared/coverage'
import { flags, labels, type Company } from '../../shared/portfolio'
import { listCSV } from '../../shared/production-files'
import { beijingTime } from '../../shared/expenses'

// 总览仅需首轮和最新正式轮。复用单项目的证据权限与三态规则，不加载全量历史、原文或附件。
function coverage(ctx: Ctx, entry: Entry) {
  const { db, pid } = ctx
  const byEntry = "SELECT id FROM rounds WHERE pid=? AND entry=? AND scope='formal' ORDER BY no"
  const currentId = db.get<{ id: string }>(byEntry + ' DESC LIMIT 1', pid, entry)?.id
  if (!currentId) return null
  const firstId = db.one<{ id: string }>(byEntry + ' ASC LIMIT 1', pid, entry).id
  const current = round(ctx, currentId)
  const start = firstId === currentId ? current : round(ctx, firstId)
  const base = start.config.serviceBefore ?? (start.entry === 'demo' && start.label === '服务前基线')
  const rows = readRows(ctx, current)
  const initial = !base ? [] : start === current ? rows : readRows(ctx, start)
  const before = new Map(initial.map((x) => [x.qid, x]))
  const comparable = start !== current && start.signature === current.signature
  const summary = summarize(
    rows.map((row) => {
      const past = before.get(row.qid)
      return {
        cells: row.cells,
        change: compare(row.cells, past?.cells, comparable && past?.text === row.text),
      }
    }),
    current.target,
  )
  return {
    id: current.id,
    no: current.no,
    sealed: current.sealed,
    baseline: base ? initial.filter((x) => x.result === 'FOUND').length : null,
    baselineTotal: initial.length,
    ...summary,
  }
}

function account(ctx: Ctx, entry: Entry, now: number) {
  const { db, pid } = ctx
  const today = beijingDay(now)
  const todayEnd = today + day
  // 所有金额以分保存。按原调用日分组，历史待核账单独列出，不混入当日实付。
  const cost = db.one<{
    todayReserved: number
    todayActual: number
    unchecked: number
    outstanding: number
  }>(
    `SELECT
     coalesce(sum(c.cents) FILTER (WHERE c.created>=? AND c.created<?),0) todayReserved,
     coalesce(sum(s.cents) FILTER (WHERE c.created>=? AND c.created<?),0) todayActual,
     count(*) FILTER (WHERE s.job IS NULL AND j.status IN ('done','failed','uncertain')) unchecked,
     coalesce(sum(c.cents) FILTER (WHERE s.job IS NULL AND j.status IN ('done','failed','uncertain')),0) outstanding
     FROM costs c JOIN jobs j ON j.pid=c.pid AND j.id=c.job
     LEFT JOIN settlements s ON s.pid=c.pid AND s.job=c.job WHERE c.pid=?`,
    today,
    todayEnd,
    today,
    todayEnd,
    pid,
  )
  // 只统计当前入口的真实任务。尚未汇总时不推断已就绪，不把昨天补交算进今天。
  const delivery = db.one<{
    total: number
    ready: number
    late: number
    failed: number
    reissue: number
    earliest: number | null
  }>(
    `SELECT count(*) FILTER (WHERE cutoff=?) total,
      count(*) FILTER (WHERE cutoff=? AND status='ready') ready,
      count(*) FILTER (WHERE status<>'ready' AND digest IS NULL AND cutoff<=?) late,
      count(*) FILTER (WHERE status<>'ready' AND digest IS NOT NULL) reissue,
      count(*) FILTER (WHERE status='failed') failed,
      min(cutoff) FILTER (WHERE status<>'ready') earliest
      FROM delivery_runs WHERE pid=? AND entry=? AND cutoff<=?`,
    today,
    today,
    now - 8 * 3600000,
    pid,
    entry,
    today,
  )
  const jobs = db.one<{ failed: number; uncertain: number; paused: number; stalled: number }>(
    `SELECT count(*) FILTER (WHERE status='failed') failed,
       count(*) FILTER (WHERE status='uncertain') uncertain,
       count(*) FILTER (WHERE status='paused') paused,
       count(*) FILTER (WHERE status='running' AND started<?) stalled
      FROM jobs WHERE pid=?`,
    now - 120000,
    pid,
  )
  const retests = db.one<{ due: number; blocked: number; next: number | null }>(
    `SELECT count(*) FILTER (WHERE m.due<=?) due,
       count(*) FILTER (WHERE d.state='blocked') blocked,
       min(m.due) FILTER (WHERE m.due>?) next
     FROM reminders m JOIN rounds r ON m.pid=r.pid AND m.rid=r.id
     LEFT JOIN retest_dispatches d ON d.pid=m.pid AND d.reminder=m.id
     WHERE m.pid=? AND r.entry=? AND r.scope='formal' AND m.completedRound IS NULL`,
    now,
    now,
    pid,
    entry,
  )
  const profile = db.one<{
    start: string | null
    end: string | null
    confirmed: number
    facts: number
    changes: number
  }>(
    `SELECT json_extract(p.profile,'$.start') start,json_extract(p.profile,'$.end') end,
       (SELECT count(*) FROM active_consents a JOIN questions q ON q.pid=a.pid AND q.qid=a.qid
          WHERE a.pid=p.id AND a.entry=? AND q.status IN ('confirmed','frozen')) confirmed,
       (SELECT count(*) FROM facts f WHERE f.pid=p.id AND f.publishable=1 AND f.reviewer IS NOT NULL AND f.expires>?
          AND NOT EXISTS(SELECT 1 FROM facts newer WHERE newer.pid=f.pid AND newer.label=f.label AND newer.version>f.version)) facts,
       (SELECT count(*) FROM renewals w WHERE w.pid=p.id AND w.status='pending') changes
       FROM projects p WHERE p.id=?`,
    entry,
    now,
    pid,
  )
  const expiry = Date.parse((profile.end || '') + 'T00:00:00+08:00')
  const daysLeft = Number.isFinite(expiry) ? Math.round((expiry - today) / day) : null
  return { ...profile, daysLeft, cost, jobs, retests, delivery }
}

export function portfolio(ctx: Ctx, id: string) {
  operations(ctx)
  const entry = entrySchema.parse(id)
  entryAllowed(ctx, entry)
  const { db } = ctx
  // 每次从最新用户和项目角色重新授权。客户、审核人身份不提升为其他项目的运营。
  const user = db.get<User>(
    'SELECT id,username,displayName,admin FROM users WHERE id=? AND active=1',
    ctx.user.id,
  )
  ensure(user, '账号停用或权限已变更', 403)
  const allowed = projects(db, user).filter((x) => x.role === 'admin' || x.role === 'operator')
  ensure(
    allowed.some((x) => x.id === ctx.pid),
    '当前企业无运营权限',
    403,
  )
  const at = Date.now()
  const items = allowed.map(({ id, name, target, role }) => {
    const local = { db, user, pid: id, role }
    const meta = account(local, entry, at)
    const missing = Math.max(0, target - meta.confirmed)
    const summary = coverage(local, entry)
    return { id, name, target, role, missing, ...meta, coverage: summary }
  })
  return { entry, at, items }
}
export type PortfolioData = ReturnType<typeof portfolio>

function followUp(x: Company) {
  const risk = flags(x)
  const priorities = [
    ['delivery', '交付中心核对失败与逾期，复核后重新生成'],
    ['tasks', '核查任务响应和费用，再决定是否重试'],
    ['retest', '核对发布链接、授权和复测日期'],
    ['billing', '核实供应商账单与实际扣费'],
    ['loss', '抽查丢失问题，核对回答和下一轮行动'],
    ['contract', '按入口确认独立原问，补齐合同范围'],
    ['missing', '核实服务日期、公开事实、基线和采样缺口'],
    ['renew', '安排阶段复盘，核实客户后续需求'],
  ] as const
  return (
    priorities
      .filter(([key]) => risk.includes(key))
      .map(([, action]) => action)
      .join('；') || '按原计划跟进'
  )
}

// 刷新账号和项目范围后，按界面顺序导出。权限或筛选结果发生变化时整批拒绝。
export function exportPortfolio(ctx: Ctx, entry: string, body: unknown) {
  const { ids, filter, term } = z
    .object({
      ids: z.array(z.string().min(1).max(100)).min(1).max(5000),
      filter: z.enum(Object.keys(labels) as [keyof typeof labels, ...(keyof typeof labels)[]]),
      term: z.string().max(200),
    })
    .parse(body)
  return ctx.db.transaction(() => {
    const data = portfolio(ctx, entry)
    const selected = new Map(
      data.items
        .filter(
          (x) =>
            x.name.toLowerCase().includes(term.trim().toLowerCase()) &&
            (filter === 'all' || flags(x).includes(filter)),
        )
        .map((x) => [x.id, x]),
    )
    ensure(
      new Set(ids).size === ids.length &&
        ids.length === selected.size &&
        ids.every((id) => selected.has(id)),
      '企业范围或权限已变化，请刷新后重新导出',
      409,
    )
    const stamp = beijingTime(data.at)
    const csv = listCSV([
      [
        '统计时间（北京时间）',
        '检测入口',
        '企业编号',
        '企业',
        '服务到期日',
        '跟进项',
        '建议行动',
        '合同题数',
        '已签认',
        '已覆盖',
        '未覆盖',
        '待核实',
        '服务前覆盖',
        '相对基线可比',
        '累计新增',
        '累计丢失',
        '累计净新增',
        '到期复测',
        '受阻复测',
        '今日交付就绪',
        '今日已排交付',
        '历史及今日交付失败',
        '首次准备逾期',
        '需重建',
        '待核账笔数',
        '预占待核账（元）',
      ],
      ...ids.map((id) => {
        const x = selected.get(id)!
        const c = x.coverage
        audit(ctx.db, x.id, ctx.user.id, '导出运营跟进清单', data.entry)
        return [
          stamp,
          entries[data.entry],
          x.id,
          x.name,
          x.end ?? '',
          flags(x)
            .map((k) => labels[k])
            .join('、'),
          followUp(x),
          x.target,
          x.confirmed,
          c?.FOUND ?? '',
          c?.NOT_FOUND ?? '',
          c?.PENDING ?? '',
          c?.baseline ?? '',
          c?.comparable ?? '',
          c?.comparable ? c.gained : '',
          c?.comparable ? c.lost : '',
          c?.net ?? '',
          x.retests.due,
          x.retests.blocked,
          x.delivery.ready,
          x.delivery.total,
          x.delivery.failed,
          x.delivery.late,
          x.delivery.reissue,
          x.cost.unchecked,
          (x.cost.outstanding / 100).toFixed(2),
        ]
      }),
    ])
    return { csv, date: stamp.slice(0, 10), count: ids.length }
  })
}
