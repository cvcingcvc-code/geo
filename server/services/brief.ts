import type { Ctx } from '../auth'
import { day } from '../db'
import { matrix, type MatrixRow } from './rounds'
import type { Round } from '../../shared/monitor'
import { compare, platforms, summarize } from '../../shared/coverage'
import { z } from 'zod'

export const periods = {
  round: '本轮报告',
  day: '客户日报',
  week: '周报（7 天）',
  month: '月报（30 天）',
  service: '服务周期总结',
}
export const periodSchema = z.enum(['round', 'day', 'week', 'month', 'service']).catch('round')
export type Period = keyof typeof periods
export const midnight = (t: number) => Math.floor((t + 8 * 3600000) / day) * day - 8 * 3600000
export const isoDay = (t: number) => new Date(t + 8 * 3600000).toISOString().slice(0, 10)

type Article = {
  article: string
  version: number
  channel: string
  title: string
  created: number
  approved: number | null
}
type Post = {
  article: string
  version: number
  channel: string
  url: string
  published: number
  status: string
  verified: number | null
}
export function briefFor(
  ctx: Ctx,
  r: Round,
  all: Round[],
  rows: MatrixRow[],
  period: Period,
  until: number,
  filtered: boolean,
  scheduled = false,
) {
  const { pid, db } = ctx
  const relevant = all.filter((x) => x.scope === r.scope && x.entry === r.entry && x.no <= r.no)
  const first = relevant.at(-1) ?? r
  const isBase =
    first.scope === 'formal' &&
    (first.config.serviceBefore ?? (first.entry === 'demo' && first.label === '服务前基线'))
  const origin = isBase ? matrix(ctx, first, 'export', all) : []
  const baseById = new Map(origin.map((x) => [x.qid, x]))
  const baselineRows = filtered
    ? rows.flatMap((row) => {
        const prev = baseById.get(row.qid)
        return prev?.text === row.text ? [prev] : []
      })
    : origin
  const baseline = baselineRows.length ? summarize(baselineRows, first.target).FOUND : null
  const comparison = rows.map((row) => {
    const prev = baseById.get(row.qid)
    const same = first.id !== r.id && first.signature === r.signature && row.text === prev?.text
    return { qid: row.qid, cells: row.cells, change: compare(row.cells, prev?.cells, same) }
  })
  const cumulative = summarize(comparison, first.target)
  const start =
    period === 'round'
      ? r.starts
      : period === 'service'
        ? Math.min(first.starts, first.created)
        : scheduled && period === 'month'
          ? Date.parse(isoDay(until - 1).slice(0, 7) + '-01T00:00:00+08:00')
          : midnight(until - 1) - day * { day: 0, week: 6, month: 29 }[period]
  const range = isoDay(start) + ' 至 ' + isoDay(until - 1)
  // 工作量按项目统计，轮次与入口只作证据范围，不能把发布算作新增覆盖。
  const scoped = !filtered && r.scope === 'formal'
  const articles = scoped
    ? db.all<Article>(
        `SELECT a.id article,v.version,a.channel,
   CASE WHEN v.approved<? THEN v.title ELSE '未审核文稿' END title,
   a.created,CASE WHEN v.approved<? THEN v.approved END approved
   FROM articles a JOIN versions v ON v.article=a.id AND v.pid=a.pid
   WHERE a.pid=? AND a.created<? AND v.version=(SELECT max(n.version) FROM versions n WHERE n.article=a.id AND n.pid=a.pid AND n.created<?)
   AND (a.created>=? OR (v.approved>=? AND v.approved<?)) ORDER BY a.created`,
        until,
        until,
        pid,
        until,
        until,
        start,
        start,
        until,
      )
    : []
  const posts = scoped
    ? db.all<Post>(
        `SELECT v.article,v.version,l.channel,CASE WHEN c.result='通过' THEN l.url ELSE '' END url,l.published,
   COALESCE(c.result,'待核验') status, CASE WHEN c.result='通过' THEN c.created END verified FROM releases l
   JOIN versions v ON v.id=l.versionId AND v.pid=l.pid
   LEFT JOIN release_checks c ON c.id=(SELECT rc.id FROM release_checks rc WHERE rc.pid=l.pid AND rc.release=l.id AND rc.created<? ORDER BY rc.created DESC,rc.rowid DESC LIMIT 1)
   WHERE l.pid=? AND l.published>=? AND l.published<? AND l.created<? ORDER BY l.published,l.id`,
        until,
        pid,
        start,
        until,
        until,
      )
    : []
  const checked = posts.filter((x) => x.verified !== null).length
  const drafts = articles.filter((x) => x.created >= start).length
  const approved = articles.filter((x) => x.approved && x.approved >= start).length
  const problems = rows.filter((x) => x.result !== 'FOUND')
  const count = rows.filter((x) => x.result === 'FOUND').length
  const rate = rows.length ? ((count * 100) / rows.length).toFixed(1) + '%' : '无可用问题'
  const valid = rows.reduce((n, x) => n + platforms.filter((p) => x.cells[p] !== 'UNKNOWN').length, 0)
  const observed = rows.reduce(
    (n, x) =>
      n +
      platforms.filter(
        (p) =>
          x.meta[p].observed !== null &&
          x.meta[p].observed! >= start &&
          x.meta[p].observed! < until &&
          x.cells[p] !== 'UNKNOWN',
      ).length,
    0,
  )
  const work = scoped
    ? `本期项目新建 ${drafts} 篇，审核通过 ${approved} 篇，发布回填 ${posts.length} 条，核验通过 ${checked} 条。`
    : '当前仅统计所选问题。'
  const before = baseline === null ? '尚无明确的服务前基线。' : `服务前搜到 ${baseline} 条。`
  const delta =
    cumulative.net === null
      ? '与基线暂无可比变化。'
      : `与基线可比 ${cumulative.comparable} 条，新增 ${cumulative.gained} 条，丢失 ${cumulative.lost} 条，累计净增 ${cumulative.net} 条。`
  const next =
    valid < rows.length * 4
      ? '先核对缺测和受限原因，再按原问复测。'
      : problems.length
        ? '优先核对未覆盖问题对应的产品事实和公开资料，再安排复测。'
        : rows.length
          ? '保持相同采样条件，安排下次复测。'
          : '请先核对题库与筛选条件。'
  return {
    period,
    start,
    until,
    range,
    baseline,
    cumulative,
    rate,
    comparison,
    articles,
    posts,
    work,
    before,
    delta,
    next,
    observed,
    summary: `${before}第 ${r.no} 轮搜到 ${count} 条，覆盖率 ${rate}。${delta}`,
    scope: `${range}（北京时间）· 本期取得本轮有效回答 ${observed} 次，覆盖统计以本轮为准。`,
  }
}
