import { compare, platforms, summarize, type Cell } from '../../shared/coverage'
import { byPlatform, type Round } from '../../shared/monitor'
import type { Ctx } from '../auth'
import { ensure } from '../db'
import { capturedRule, readRows, round, roundList } from '../services/rounds'
import { contentRows, contentScope } from '../services/content-scope'
import { intersect, policies } from '../services/rules'

// 只传聚合数。失效、撤权、不可分析、不可导出或不可复核的原件不能贡献任何命中。
function permittedRows(ctx: Ctx, r: Round, qid?: string) {
  const rules = policies(ctx, r.entry)
  const effective = byPlatform((p) => intersect(r.config.rules[p], rules[p]))
  const stored = ctx.db.all<{ id: string; policy: string }>(
    `SELECT a.id,a.policy FROM attempts a JOIN cells c ON c.pid=a.pid AND a.id=c.selected AND c.id=a.cell
     WHERE c.pid=? AND c.rid=? AND a.purged IS NULL AND a.expires>?`,
    ctx.pid,
    r.id,
    Date.now(),
  )
  const policy = new Map(stored.map((row) => [row.id, row.policy]))
  return readRows(ctx, r, 'export', qid).map((row) => ({
    qid: row.qid,
    text: row.text,
    cells: byPlatform<Cell>((p) => {
      const m = row.meta[p]
      const snapshot = m.selected && policy.get(m.selected)
      if (!snapshot || !m.available || !capturedRule(effective[p], snapshot).analyze) return 'UNKNOWN'
      return row.cells[p]
    }),
  }))
}
export function exportSummary(ctx: Ctx, rid: string, qid?: string) {
  const r = round(ctx, rid)
  ensure(r.sealed && r.scope === 'formal', '仅允许汇总已封存的正式轮次')
  // 单题优化只可读取签认内容平台。报告辅助未指定题号，继续使用四平台正式口径。
  const signed = qid && contentScope(ctx, r)
  if (qid && signed) {
    const source = contentRows(ctx, r, qid)[0]
    const verdict = permittedRows(ctx, r, qid)[0]?.cells[signed.platform]
    ensure(
      source?.eligible.includes(signed.platform) && (verdict === 'HIT' || verdict === 'MISS'),
      '签认平台原件已失效或缺少分析及导出授权',
    )
    return {
      entry: r.entry,
      strategy: r.config.strategy,
      platform: signed.platform,
      platforms: 1,
      questions: 1,
      valid: 1,
      found: Number(verdict === 'HIT'),
      notFound: Number(verdict === 'MISS'),
      pending: 0,
      comparable: 0,
      gained: null,
      lost: null,
    }
  }
  const previous = roundList(ctx).find(
    (x) => x.sealed && x.scope === r.scope && x.entry === r.entry && x.no < r.no,
  )
  const comparable = previous && previous.signature === r.signature
  const before = new Map((comparable ? permittedRows(ctx, previous, qid) : []).map((x) => [x.qid, x]))
  const rows = permittedRows(ctx, r, qid).map((x) => {
    const prior = before.get(x.qid)
    return { cells: x.cells, change: compare(x.cells, prior?.cells, prior?.text === x.text) }
  })
  const s = summarize(rows, rows.length)
  ensure(s.valid > 0, '没有已授权分析、导出且证据有效的检测数据')
  return {
    entry: r.entry,
    strategy: r.config.strategy,
    platforms: platforms.length,
    questions: s.total,
    valid: s.valid,
    found: s.FOUND,
    notFound: s.NOT_FOUND,
    pending: s.PENDING,
    comparable: s.comparable,
    gained: s.comparable ? s.gained : null,
    lost: s.comparable ? s.lost : null,
  }
}
