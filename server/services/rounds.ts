import { providerFingerprint } from '../adapters'
import { z } from 'zod'
import { ensure, day, uid, json, sha } from '../db'
import { sameContentConfig } from '../../shared/content-comparison'
import { contentRows, contentScope } from './content-scope'
import { assertEntitlement } from './membership'
import { operations, review, type Ctx } from '../auth'
import {
  byPlatform,
  configSchema,
  entrySchema,
  readable,
  type Round,
  type Policy,
} from '../../shared/monitor'
import {
  type Cell,
  type Entry,
  type Platform,
  platforms,
  compare,
  resultOf,
  summarize,
  validCount,
} from '../../shared/coverage'
import { date, entityOf, field, required } from '../../shared/project'
import { leading } from '../../shared/questions'
import { questions } from './questions'
import { project, protectedProfiles } from './enterprise'
import { policies, intersect, entryAllowed } from './rules'

type StoredRound = Omit<Round, 'config' | 'entity'> & { config: string; entity: string }
const roundQuery =
  'SELECT r.*,b.version,b.entity,b.target FROM rounds r JOIN banks b ON b.id=r.bank AND b.pid=r.pid WHERE r.pid=?'
const parseRound = (r: StoredRound, shield: boolean): Round => ({
  ...r,
  config: JSON.parse(r.config),
  entity: { ...JSON.parse(r.entity), ...(shield ? { contact: '' } : {}) },
})
export function round({ db, pid }: Ctx, id: string) {
  return parseRound(db.one<StoredRound>(roundQuery + ' AND r.id=?', pid, id), protectedProfiles(db))
}
export function roundList({ db, pid }: Ctx) {
  return db
    .all<StoredRound>(roundQuery + ' ORDER BY r.no DESC', pid)
    .map((row) => parseRound(row, protectedProfiles(db)))
}
export const planSchema = configSchema.extend({
  entry: entrySchema,
  label: field(100),
  scope: z.enum(['formal', 'explore']).default('formal'),
  qids: z.array(required()).max(2000).default([]),
  starts: date.optional(),
  ends: date.optional(),
})
export function startRound(ctx: Ctx, body: unknown) {
  operations(ctx)
  const {
    entry,
    scope,
    qids,
    label,
    starts = Date.now(),
    ends = starts + day * 7,
    ...cfg
  } = planSchema.parse(body)
  const { db, pid, user } = ctx,
    now = Date.now(),
    p = project(ctx)
  entryAllowed(ctx, entry)
  ensure(starts < ends && ends > now && ends - starts <= day * 95, '请选择有效采样窗口，最长 95 天')
  ensure(
    !db.get(
      'SELECT 1 FROM rounds WHERE pid=? AND entry=? AND scope=? AND sealed IS NULL',
      pid,
      entry,
      scope,
    ),
    '同入口已有进行中的轮次，请先封存',
  )
  const hasBefore = db.get('SELECT 1 FROM rounds WHERE pid=? AND entry=? AND scope=?', pid, entry, scope)
  if (cfg.serviceBefore) {
    ensure(scope === 'formal' && !hasBefore, '仅本入口首个正式轮次可以登记服务前基线')
    ensure(
      !p.start || ends <= Date.parse(p.start + 'T00:00:00+08:00'),
      '服务前采样窗口必须在约定的服务开始日期之前结束',
    )
  }
  const all = questions(ctx)
  const consent = new Map(
    db
      .all<{ qid: string; uid: string; created: number }>(
        'SELECT qid,uid,created FROM active_consents WHERE pid=? AND entry=?',
        pid,
        entry,
      )
      .map((x) => [x.qid, x]),
  )
  const selected =
    scope === 'formal'
      ? all
          .filter((q) => consent.has(q.qid) && ['confirmed', 'frozen'].includes(q.status))
          .map((q) => ({
            ...q,
            confirmedAt: consent.get(q.qid)!.created,
            confirmedBy: consent.get(q.qid)!.uid,
          }))
      : all.filter((q) => qids.includes(q.qid) && ['candidate', 'pending', 'ready'].includes(q.status))
  ensure(
    selected.length,
    scope === 'formal' ? '请先让客户确认至少一条独立问题' : '请选择未签认的独立探索问题',
  )
  assertEntitlement(ctx, 'questions', selected.length)
  ensure(scope !== 'formal' || !qids.length, '正式轮次包含全部已签认问题，不能抽取有利子集')
  if (scope === 'explore') ensure(selected.length === new Set(qids).size, '探索题必须是未签认的独立问题')
  for (const q of selected) {
    ensure(!leading(q.text, p), '问题 ' + q.qid + ' 含指向性信息，禁止检测')
    if (scope === 'formal')
      ensure(q.demand && q.checkedBy && q.confirmedBy && q.confirmedAt, '问题 ' + q.qid + ' 缺少需求或签认')
  }
  const entity = entityOf(p)
  const provider = entry === 'api' ? byPlatform((p) => providerFingerprint(p)) : undefined
  const config = { ...cfg, rules: policies(ctx, entry), provider }
  const signature = sha(
    json([
      entity,
      entry,
      scope,
      cfg.region,
      cfg.strategy,
      cfg.models,
      cfg.rule,
      cfg.params,
      cfg.retries,
      provider,
    ]),
  )
  const fingerprint = sha(
    json([scope, p.target, entity, selected.map((q) => [q.qid, q.text, q.demand, q.confirmedAt])]),
  )
  let bank = db.get<{ id: string }>(
    'SELECT id FROM banks WHERE pid=? AND fingerprint=?',
    pid,
    fingerprint,
  )?.id
  if (cfg.reminder) {
    const m = db.one<{ rid: string; due: number; versionId: string; release: string }>(
      `SELECT m.rid,m.due,l.versionId,m.release FROM reminders m JOIN releases l ON l.id=m.release AND l.pid=m.pid
    WHERE m.pid=? AND m.id=? AND l.verified IS NOT NULL AND m.completedRound IS NULL`,
      pid,
      cfg.reminder,
    )
    const source = round(ctx, m.rid)
    const signed = contentScope(ctx, source)
    ensure(starts >= m.due, '请在约定的复测日期之后采样')
    ensure(!signed || bank === source.bank, '独立内容复测题库已变化，请重新签认并建立基线')
    ensure(
      source.sealed &&
        scope === 'formal' &&
        sameContentConfig(source, { entry, scope, bank: bank || '', signature, config }, signed?.platform),
      '企业主体、入口或配置与原轮次不同，请另外安排常规监测',
    )
    const items = db.all<{ qid: string; text: string }>(
      `SELECT i.qid,i.text FROM sections s JOIN decisions d ON d.id=s.decision
    JOIN items i ON i.pid=d.pid AND i.qid=d.qid WHERE i.bank=? AND d.pid=? AND d.rid=? AND s.versionId=?`,
      source.bank,
      pid,
      source.id,
      m.versionId,
    )
    ensure(
      items.length && items.every((x) => selected.some((q) => q.qid === x.qid && q.text === x.text)),
      '原问已变更或退出本期词单，请另行安排常规监测',
    )
    if (signed) {
      const { platform } = signed
      const rule = intersect(source.config.rules[platform], config.rules[platform])
      ensure(readable(rule) && rule.analyze, '独立内容复测采样或分析授权失效')
      ensure(entry !== 'api' || (rule.paid && !!rule.unitCents), '复测付费授权或单价已变化')
      ensure(
        db.get<{ result: string }>(
          'SELECT result FROM release_checks WHERE pid=? AND release=? ORDER BY rowid DESC LIMIT 1',
          pid,
          m.release,
        )?.result === '通过',
        '最新页面核验未通过',
      )
      const original = new Set(
        contentRows(ctx, source)
          .filter((x) => !x.missing)
          .map((x) => x.qid),
      )
      ensure(
        items.every((x) => original.has(x.qid)),
        '原轮证据已失效，请勿重复付费采样',
      )
    }
  }
  if (!bank) {
    bank = uid('b')
    const version = db.count('SELECT count(*) n FROM banks WHERE pid=?', pid) + 1
    db.run(
      'INSERT INTO banks VALUES (?,?,?,?,?,?,?,?)',
      bank,
      pid,
      version,
      scope,
      p.target,
      json(entity),
      fingerprint,
      now,
    )
    for (const q of selected) {
      db.run(
        'INSERT INTO items VALUES (?,?,?,?,?,?,?,?,?)',
        bank,
        pid,
        q.qid,
        q.text,
        q.topic,
        q.kind,
        q.demand,
        q.confirmedAt,
        q.confirmedBy,
      )
      if (scope === 'formal')
        db.run("UPDATE questions SET status='frozen' WHERE pid=? AND qid=?", pid, q.qid)
    }
  }
  const no = db.count('SELECT count(*) n FROM rounds WHERE pid=?', pid) + 1
  const id = uid('r')
  db.run(
    'INSERT INTO rounds VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL,?)',
    id,
    pid,
    bank,
    no,
    entry,
    scope,
    label ||
      (scope === 'explore'
        ? '探索采样'
        : hasBefore
          ? '常规复测'
          : cfg.serviceBefore
            ? '服务前基线'
            : '首次监测'),
    json(config),
    signature,
    starts,
    ends,
    now,
    user.id,
  )
  for (const q of selected)
    for (const platform of platforms) {
      db.run(
        'INSERT INTO cells(id,pid,rid,bank,qid,platform) VALUES(?,?,?,?,?,?)',
        uid('c'),
        pid,
        id,
        bank,
        q.qid,
        platform,
      )
    }
  return id
}
type Item = {
  qid: string
  text: string
  topic: string
  kind: string
  demand: string | null
  confirmedAt: number | null
}
type CellData = {
  id: string
  qid: string
  platform: Platform
  verdict: Cell
  reason: string
  selected: string | null
  locked: number
  risk: number
  expires: number | null
  purged: number | null
  observed: number | null
  count: number
  reviewed: number
  hasProof: number
  damaged: number
  revoked: number
  policy: string | null
}
type CellMeta = {
  id: string
  reason: string
  selected: string | null
  locked: boolean
  risk: boolean
  available: boolean
  expired: boolean
  observed: number | null
  count: number
  reviewed: boolean
  limited: boolean
}
export type Reading = 'internal' | 'export'
// rule 已经是轮次冻结许可与现行许可的交集。每次采样的许可是该条记录独有的上限。
export function capturedRule(rule: Policy, policy: string) {
  return intersect(JSON.parse(policy) as Policy, rule)
}
export function canExportAttempt(rule: Policy, policy: string) {
  const effective = capturedRule(rule, policy)
  return readable(effective) && effective.export
}
export function readRows(ctx: Ctx, r: Round, mode: Reading = 'internal', qid?: string) {
  const { db, pid } = ctx
  const filter = qid ? [qid] : []
  const items = db.all<Item>(
    'SELECT qid,text,topic,kind,demand,confirmedAt FROM items WHERE pid=? AND bank=?' +
      (qid ? ' AND qid=?' : '') +
      ' ORDER BY rowid',
    pid,
    r.bank,
    ...filter,
  )
  const current = policies(ctx, r.entry)
  const permissions = byPlatform((p) => intersect(r.config.rules[p], current[p]))
  const records = db.all<CellData>(
    `SELECT c.id,c.qid,c.platform,c.verdict,c.reason,c.selected,c.locked,c.risk,a.expires,a.purged,a.observed,a.policy,
 a.proof IS NOT NULL AS hasProof, (a.proof IS NOT NULL AND proof_ok(a.proof,a.digest)=0) AS damaged,
 (a.purged IS NOT NULL AND a.purged<a.expires) AS revoked, (SELECT count(*) FROM attempts t WHERE t.cell=c.id AND t.pid=c.pid) count,EXISTS(SELECT 1 FROM revisions v WHERE v.attempt=c.selected) reviewed
 FROM cells c LEFT JOIN attempts a ON a.id=c.selected AND a.pid=c.pid AND a.cell=c.id WHERE c.pid=? AND c.rid=?` +
      (qid ? ' AND c.qid=?' : ''),
    pid,
    r.id,
    ...filter,
  )
  // 不从其他尝试回填选中结果。仅导出且有重试时另取旧尝试的许可，避免统计受限记录。
  const prior = new Map<string, number>()
  if (mode === 'export' && records.some((c) => c.count > 1)) {
    const logs = db.all<{ cell: string; platform: Platform; policy: string }>(
      `SELECT a.cell,c.platform,a.policy FROM cells c JOIN attempts a ON a.pid=c.pid AND a.cell=c.id
       WHERE c.pid=? AND c.rid=? AND a.id<>c.selected AND (a.purged IS NULL OR a.purged>=a.expires)` +
        (qid ? ' AND c.qid=?' : ''),
      pid,
      r.id,
      ...filter,
    )
    for (const log of logs)
      if (canExportAttempt(permissions[log.platform], log.policy))
        prior.set(log.cell, (prior.get(log.cell) ?? 0) + 1)
  }
  const map = new Map(records.map((c) => [c.qid + ':' + c.platform, c]))
  return items.map((item) => {
    const record = (p: Platform) => map.get(item.qid + ':' + p)!
    const restricted = byPlatform((p) => {
      const c = record(p)
      if (c?.revoked || (c?.selected && !c.policy)) return true
      const effective = c?.policy ? capturedRule(permissions[p], c.policy) : permissions[p]
      return !readable(effective) || (mode === 'export' && !effective.export)
    })
    const cells = byPlatform<Cell>((p) =>
      restricted[p] || record(p)?.damaged ? 'UNKNOWN' : record(p)?.verdict || 'UNKNOWN',
    )
    const meta = byPlatform<CellMeta>((p) => {
      const c = record(p)
      const limited = restricted[p]
      const expired = !!c?.purged || (!!c?.expires && c.expires <= Date.now())
      const available = !c?.damaged && !!c?.hasProof && !expired && readable(permissions[p]) && !limited
      return {
        id: c?.id || '',
        reason: limited ? '权限受限' : c?.damaged ? '原始证据校验异常' : c?.reason || '尚未检测',
        selected: limited ? null : c?.selected,
        locked: !!c?.locked,
        risk: !limited && !!c?.risk,
        available,
        expired: limited ? false : expired,
        observed: limited ? null : c?.observed,
        count:
          mode === 'export' ? (prior.get(c?.id) ?? 0) + Number(!!c?.selected && !limited) : c?.count || 0,
        reviewed: !limited && !!c?.reviewed,
        limited,
      }
    })
    return {
      ...item,
      cells,
      meta,
      result: resultOf(cells),
      missing: 4 - validCount(cells),
      risk: platforms.some((p) => meta[p].risk),
      available: platforms.some((p) => meta[p].available),
    }
  })
}
export function matrix(ctx: Ctx, r: Round, mode: Reading = 'internal', all = roundList(ctx)) {
  const prior = all.filter((x) => x.entry === r.entry && x.scope === r.scope && x.no < r.no && x.sealed)
  const prev = prior[0],
    first = prior.at(-1) ?? r
  const explicit = first.config.serviceBefore ?? (first.entry === 'demo' && first.label === '服务前基线')
  const baseline = r.scope === 'formal' && explicit ? first : undefined
  const indexed = (rr: Round) => new Map(readRows(ctx, rr, mode).map((row) => [row.qid, row]))
  const history = prior.slice(0, 2).map(indexed)
  const base = baseline && baseline !== r ? history[prior.length - 1] || indexed(baseline) : undefined
  return readRows(ctx, r, mode).map((row) => {
    const before = history[0]?.get(row.qid)
    const same = prev?.signature === r.signature && before?.text === row.text
    const change = compare(row.cells, before?.cells, same)
    return {
      ...row,
      change,
      baseline: baseline === r ? row.result : (base?.get(row.qid)?.result ?? null),
      history: prior
        .slice(0, 2)
        .map((rr, i) => ({ no: rr.no, id: rr.id, cells: history[i].get(row.qid)?.cells ?? null })),
    }
  })
}
export type MatrixRow = ReturnType<typeof matrix>[number]
export type Draw = { id: string; seed: string; qids: string[]; created: number; uid: string; rid: string }
export function dashboard(ctx: Ctx, entry: Entry, id?: string) {
  entryAllowed(ctx, entry)
  const { db, pid } = ctx
  const all = roundList(ctx)
  const formal = all.filter((r) => r.entry === entry && r.scope === 'formal')
  const chosen = id
    ? all.find((r) => r.id === id && r.entry === entry)
    : formal.find((r) => r.sealed) || formal[0]
  if (id) ensure(chosen, '轮次不存在或入口不匹配', 404)
  const rows = chosen ? matrix(ctx, chosen, 'internal', all) : []
  const summary = summarize(rows, chosen?.target ?? project(ctx).target)
  const draws = chosen
    ? db
        .all<Omit<Draw, 'qids'> & { qids: string }>(
          'SELECT * FROM draws WHERE pid=? AND rid=? ORDER BY created DESC LIMIT 50',
          pid,
          chosen.id,
        )
        .map((x) => ({ ...x, qids: JSON.parse(x.qids) as string[] }))
    : []
  const feedback = db.all<{
    id: string
    cell: string
    rid: string
    platform: Platform
    qid: string
    detail: string
    created: number
    checked: number
    resolution: string | null
    resolved: number | null
  }>(
    'SELECT f.id,f.cell,c.rid,c.platform,c.qid,f.detail,f.created,f.checked,f.resolution,f.resolved FROM feedback f JOIN cells c ON c.id=f.cell WHERE f.pid=? ORDER BY f.created DESC',
    pid,
  )
  const reports = db.all<{ id: string; rid: string; created: number; digest: string }>(
    'SELECT id,rid,created,digest FROM reports WHERE pid=? ORDER BY created DESC',
    pid,
  )
  const shares = db.all<{ id: string; report: string; expires: number; revoked: number | null }>(
    'SELECT id,report,expires,revoked FROM shares WHERE pid=? ORDER BY created DESC',
    pid,
  )
  return {
    rounds: all,
    round: chosen ?? null,
    summary,
    rows,
    draws,
    feedback,
    reports,
    shares,
    rules: policies(ctx, entry),
  }
}
export function seal(ctx: Ctx, body: unknown, simulatedTime?: number) {
  if (simulatedTime !== undefined) ensure(ctx.db.realm === 'demo', '固定模拟时间只用于演示样本')
  review(ctx)
  const { rid } = z.object({ rid: required() }).parse(body)
  const { db, pid, user } = ctx,
    r = round(ctx, rid)
  ensure(!r.sealed, '该轮已经封存')
  ensure(
    !db.get(
      "SELECT 1 FROM jobs j JOIN cells c ON j.cell=c.id WHERE c.rid=? AND j.status IN ('waiting','running','paused')",
      rid,
    ),
    '请先处理未结束的队列任务',
  )
  const rows = matrix(ctx, r)
  const id = uid('report'),
    now = simulatedTime ?? Date.now()
  // 报告只冻结结果索引与当时的决策、发布对象，不复制证据正文。每次导出再按权限过滤。
  const manifest = json({
    rid,
    bank: r.bank,
    signature: r.signature,
    created: now,
    rows: rows.map((x) => ({
      qid: x.qid,
      cells: x.cells,
      change: x.change,
      attempts: byPlatform((p) => x.meta[p].selected),
    })),
    decisions: db.all('SELECT id FROM decisions WHERE pid=? AND rid=?', pid, rid),
    releases: db.all('SELECT id FROM releases WHERE pid=? AND verified IS NOT NULL', pid),
  })
  db.run('INSERT INTO reports VALUES(?,?,?,?,?,?,?)', id, pid, rid, manifest, sha(manifest), user.id, now)
  db.run('UPDATE rounds SET sealed=? WHERE id=? AND pid=?', now, rid, pid)
  return id
}
