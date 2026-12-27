import type { Ctx } from '../auth'
import { ensure } from '../db'
import { beijingDay, recommendation } from '../../shared/cockpit'
import { type Platform, compare, platforms, summarize } from '../../shared/coverage'
import { byPlatform, type Policy, type Proof, readable, type Round } from '../../shared/monitor'
import { readRows, roundList, type Reading } from './rounds'
import { intersect, policies } from './rules'
import { releasesBefore } from './release-state'

type ReadingRow = ReturnType<typeof readRows>[number]
type Selected = { row: ReadingRow; platform: Platform }
type Signal = {
  qid: string
  platform: Platform
  observed: number
  position: ReturnType<typeof recommendation>
  citations: string[]
  verified: string[]
}

// 仅供服务端分析已授权公共副本。核对正文时仍需经 /cells 接口重新检查留存期和可读权限。
export function forEachPermitted(
  ctx: Ctx,
  r: Round,
  mode: Reading,
  rows: ReadingRow[],
  read: (item: Selected & { proof: Proof; match: string; observed: number }) => void,
) {
  const { db, pid } = ctx
  const current = policies(ctx, r.entry)
  const selected = new Map<string, Selected>()
  const now = Date.now()
  for (const row of rows)
    for (const platform of platforms) {
      const meta = row.meta[platform]
      if (!meta.available || !meta.selected || row.cells[platform] === 'UNKNOWN' || meta.limited) continue
      const permission = intersect(r.config.rules[platform], current[platform])
      if (readable(permission) && permission.analyze && (mode !== 'export' || permission.export))
        selected.set(meta.selected, { row, platform })
    }
  const ids = [...selected.keys()]
  // 分段读取选中记录，避免一次性保留数千条原文。只处理校验通过的脱敏副本。
  for (let i = 0; i < ids.length; i += 64) {
    const batch = ids.slice(i, i + 64)
    const data = db.all<{ id: string; cell: string; proof: string; policy: string; observed: number }>(
      `SELECT a.id,a.cell,a.proof,a.policy,a.observed FROM attempts a JOIN cells c ON c.id=a.cell AND c.selected=a.id AND c.pid=a.pid
       WHERE a.pid=? AND c.rid=? AND a.purged IS NULL AND a.expires>? AND a.id IN (${batch.map(() => '?').join(',')})
       AND a.proof IS NOT NULL AND proof_ok(a.proof,a.digest)`,
      pid,
      r.id,
      now,
      ...batch,
    )
    for (const a of data) {
      const { row, platform } = selected.get(a.id)!
      const policy = JSON.parse(a.policy) as Policy
      if (
        !readable(policy) ||
        !policy.analyze ||
        (mode === 'export' && !policy.export) ||
        row.meta[platform].id !== a.cell
      )
        continue
      const { public: proof, match } = JSON.parse(a.proof) as { public: Proof; match: string }
      read({ row, platform, proof, match, observed: a.observed })
    }
  }
}
function signalsFor(ctx: Ctx, r: Round, mode: Reading, rows: ReadingRow[], releaseCutoff: number) {
  const { db, pid } = ctx
  const releases = new Map<string, number>()
  const snapshot = releasesBefore(pid, releaseCutoff)
  for (const l of db.all<{ url: string; published: number }>(
    `SELECT url,min(published) AS published FROM (${snapshot.sql}) WHERE result='通过' GROUP BY url`,
    ...snapshot.params,
  ))
    releases.set(l.url, l.published)
  const items: Signal[] = []
  const sources = new Set<string>()
  forEachPermitted(ctx, r, mode, rows, ({ row, platform, proof, match, observed }) => {
    const position =
      row.cells[platform] === 'HIT' && !row.meta[platform].risk && !proof.ambiguous
        ? recommendation(proof.body, match)
        : null
    const citations = [...new Set(proof.citations)]
    for (const url of citations) sources.add(url)
    const verified = citations.filter((url) => (releases.get(url) ?? Infinity) <= observed)
    items.push({ qid: row.qid, platform, observed, position, citations, verified })
  })
  return {
    eligible: items.length,
    recommended: items.filter((x) => x.position).length,
    first: items.filter((x) => x.position === 'first').length,
    citations: items.reduce((n, x) => n + x.citations.length, 0),
    sources: sources.size,
    verified: items.reduce((n, x) => n + x.verified.length, 0),
    items: items.filter((x) => x.position || x.citations.length),
  }
}

function snapshot(row: ReadingRow) {
  return {
    qid: row.qid,
    text: row.text,
    topic: row.topic,
    kind: row.kind,
    result: row.result,
    cells: row.cells,
    ids: byPlatform((p) => (row.meta[p].limited ? null : row.meta[p].id)),
  }
}
function historical(rr: Round, rows: ReadingRow[]) {
  return { round: rr, byId: new Map(rows.map((row) => [row.qid, row])) }
}
type History = ReturnType<typeof historical>
function delta(row: ReadingRow, r: Round, source?: History) {
  const past = source?.byId.get(row.qid)
  return compare(
    row.cells,
    past?.cells,
    !!past && source?.round.signature === r.signature && past.text === row.text,
  )
}
// 复跑、延迟封存都不能证明跨日复现。三轮的四格采样日期必须依次分离。
function sampledEarlier(before: ReadingRow, after: ReadingRow) {
  const end = Math.max(...platforms.map((p) => before.meta[p].observed ?? Infinity))
  const start = Math.min(...platforms.map((p) => after.meta[p].observed ?? -Infinity))
  return beijingDay(end) < beijingDay(start)
}
function point(r: Round, rows: ReadingRow[], previous?: History) {
  const summary = summarize(
    rows.map((row) => ({ cells: row.cells, change: delta(row, r, previous) })),
    r.target,
  )
  return { id: r.id, no: r.no, created: r.created, sealed: r.sealed, label: r.label, summary }
}

export function cockpit(ctx: Ctx, rid: string, mode: Reading = 'internal', releaseCutoff = Date.now() + 1) {
  const { db, pid } = ctx
  const all = roundList(ctx)
  const r = all.find((x) => x.id === rid)
  ensure(r, '轮次不存在或没有访问权限', 404)
  ensure(r.scope === 'formal', '探索批次不能计入正式客户驾驶舱')
  const history = all
    .filter((x) => x.entry === r.entry && x.scope === r.scope && x.sealed && x.no < r.no)
    .reverse()
  const first = history[0] ?? r
  const hasBaseline = first.config.serviceBefore ?? (first.entry === 'demo' && first.label === '服务前基线')
  const trend: ReturnType<typeof point>[] = []
  const observed = new Map<string, { platform: Platform; time: number }>()
  const byDay = new Map<number, number>()
  const raw = readRows(ctx, r, mode)
  const words = new Map(
    db
      .all<{ qid: string; keyword: string }>(
        'SELECT q.qid,q.keyword FROM questions q JOIN items i ON i.qid=q.qid AND i.pid=q.pid AND i.text=q.text WHERE q.pid=? AND i.bank=?',
        pid,
        r.bank,
      )
      .map((q) => [q.qid, q.keyword]),
  )
  const byId = new Map(raw.map((x) => [x.qid, x.text]))
  let previousData: History | undefined
  let baselineData: History | undefined
  // 每个轮次只读一次。只保留基线和最近一轮的逐题索引，汇总不跨轮拼接采样。
  for (const rr of [...history, r]) {
    const list = rr.id === r.id ? raw : readRows(ctx, rr, mode)
    for (const row of list) {
      for (const platform of platforms) {
        const time = row.meta[platform].observed
        if (!time || row.cells[platform] === 'UNKNOWN') continue
        const date = beijingDay(time)
        byDay.set(date, (byDay.get(date) ?? 0) + 1)
        if (row.cells[platform] !== 'HIT' || byId.get(row.qid) !== row.text) continue
        if (time < (observed.get(row.qid)?.time ?? Infinity)) observed.set(row.qid, { platform, time })
      }
    }
    trend.push(point(rr, list, previousData))
    if (rr.id !== r.id) {
      previousData = historical(rr, list)
      if (rr.id === first.id && hasBaseline) baselineData = previousData
    }
  }
  const rows = raw.map((row) => {
    const discovery = observed.get(row.qid)
    const prior = previousData?.byId.get(row.qid)
    const base = baselineData?.byId.get(row.qid)
    const change = delta(row, r, previousData)
    const baselineChange = delta(row, r, baselineData)
    return {
      qid: row.qid,
      text: row.text,
      topic: row.topic,
      kind: row.kind,
      keyword: words.get(row.qid) || '',
      result: row.result,
      cells: row.cells,
      change,
      baselineChange,
      repeatedGain: Boolean(
        r.sealed &&
        baselineChange === 'gained' &&
        change === 'kept' &&
        base &&
        prior &&
        sampledEarlier(base, prior) &&
        sampledEarlier(prior, row),
      ),
      firstSeen: discovery?.time ?? null,
      firstPlatform: discovery?.platform ?? null,
      previous: prior ? snapshot(prior) : null,
      baseline: base ? snapshot(base) : null,
    }
  })
  const cumulative = summarize(
    rows.map((row) => ({ cells: row.cells, change: row.baselineChange })),
    r.target,
  )
  const next = db.one<{ due: number | null }>(
    `SELECT min(j.due) AS due FROM jobs j
    JOIN cells c ON c.id=j.cell AND c.pid=j.pid JOIN rounds rr ON rr.id=c.rid AND rr.pid=c.pid
    WHERE j.pid=? AND rr.scope='formal' AND rr.entry=? AND rr.sealed IS NULL AND j.status='waiting'`,
    pid,
    r.entry,
  )
  return {
    current: trend.at(-1)!,
    previous: trend.at(-2) ?? null,
    baseline: hasBaseline ? trend[0] : null,
    baselineRows: hasBaseline
      ? baselineData
        ? [...baselineData.byId.values()].map(snapshot)
        : raw.map(snapshot)
      : [],
    cumulative,
    trend,
    rows,
    sampling: [...byDay].map(([date, valid]) => ({ date, valid })).sort((a, b) => a.date - b.date),
    signals: signalsFor(ctx, r, mode, raw, releaseCutoff),
    nextDetection: next.due,
  }
}
export type CockpitData = ReturnType<typeof cockpit>
