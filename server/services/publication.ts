import { z } from 'zod'
import { issueStates } from '../../shared/content'
import { required, date, safeURL, field } from '../../shared/project'
import { type Ctx, operations, review } from '../auth'
import { ensure, day, uid, sha } from '../db'
import { type Platform } from '../../shared/coverage'
import { recommendation } from '../../shared/cockpit'
import { readable, type Proof, type Policy } from '../../shared/monitor'
import { policies, intersect } from './rules'
import { round, roundList, readRows } from './rounds'
import { assertPublishable, targets, channels, type Release, type Reminder } from './content'
import { validFacts } from './research'
import { detail } from './evidence'

function cleanURL(raw: string) {
  const url = new URL(raw)
  ensure(
    !/[?&](?:token|session|code|key|access_token|sign|auth)=/i.test(url.search),
    '请提供不含临时凭据的公开链接',
  )
  url.hash = ''
  return url.href
}
export function release(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { versionId, url, channel, position, published } = z
    .object({
      versionId: required(),
      url: safeURL,
      channel: required(100),
      position: required(500),
      published: date,
    })
    .parse(body)
  const v = assertPublishable(ctx, versionId),
    { db, pid, user } = ctx
  ensure(v.approved && v.confirmed && v.channel === channel, '仅可登记已审核版本及其批准渠道')
  const now = Date.now(),
    id = uid('pub')
  ensure(published <= now && published >= v.approved, '发布日期应在批准后且不晚于现在')
  const safe = cleanURL(url),
    custom = channels(ctx).find((x) => x.name === channel)
  if (custom) ensure(new URL(safe).hostname === custom.domain, '网址不属于已登记的发布渠道')
  db.run(
    'INSERT INTO releases VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)',
    id,
    pid,
    versionId,
    safe,
    channel,
    position,
    published,
    now,
    user.id,
  )
  return id
}
export function verifyRelease(ctx: Ctx, body: unknown) {
  review(ctx)
  const data = z
    .object({
      id: required(),
      result: z.enum(issueStates),
      note: required(800),
      public: z.boolean().default(false),
      matched: z.boolean().default(false),
      days: z.array(z.number().int().min(1).max(365)).min(1).max(8).default([7, 30]),
    })
    .parse(body)
  const { db, pid, user } = ctx,
    now = Date.now()
  const l = db.one<Release>('SELECT * FROM releases WHERE pid=? AND id=?', pid, data.id)
  ensure(l.author !== user.id, '应由另一名审核人检查发布结果')
  if (data.result === '通过') {
    ensure(
      data.public && data.matched && data.note.length >= 10,
      '须确认公开可读、核对正文和版本，并写明具体位置，不能仅填 HTTP 200',
    )
    const valid = validFacts(ctx)
    const v = db.one<{ facts: string }>(
      'SELECT facts FROM versions WHERE pid=? AND id=? AND approved IS NOT NULL',
      pid,
      l.versionId,
    )
    ensure(
      (JSON.parse(v.facts) as string[]).every((id) => valid.some((f) => f.id === id)),
      '关键事实失效，请先更新文章并重审',
    )
    if (!l.verified) {
      db.run(
        'UPDATE releases SET verified=?,verifier=?,verification=? WHERE pid=? AND id=?',
        now,
        user.id,
        data.note,
        pid,
        l.id,
      )
      for (const rid of new Set(targets(ctx, l.versionId).map((t) => t.rid))) {
        for (const days of new Set(data.days)) {
          db.run(
            "INSERT INTO reminders VALUES(?,?,?,?,?,?,NULL,'')",
            uid('due'),
            pid,
            l.id,
            rid,
            days,
            l.published + day * days,
          )
        }
      }
    }
  }
  db.run(
    'INSERT INTO release_checks VALUES (?,?,?,?,?,?,?)',
    uid('check'),
    pid,
    l.id,
    data.result,
    data.note,
    now,
    user.id,
  )
  return l.id
}
export function linkRetest(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { id, rid, note } = z.object({ id: required(), rid: required(), note: required(800) }).parse(body)
  const { db, pid } = ctx
  const reminder = db.one<Reminder>(
    'SELECT * FROM reminders WHERE pid=? AND id=? AND completedRound IS NULL',
    pid,
    id,
  )
  ensure(
    !db.get(
      'SELECT 1 FROM reminders WHERE pid=? AND release=? AND rid=? AND completedRound=?',
      pid,
      reminder.release,
      reminder.rid,
      rid,
    ),
    '同一发布记录的一轮采样只能用于一个复测时间点',
  )
  const before = round(ctx, reminder.rid),
    after = round(ctx, rid)
  ensure(
    before.scope === 'formal' &&
      after.scope === 'formal' &&
      before.entry === after.entry &&
      after.sealed &&
      after.starts >= reminder.due &&
      after.signature === before.signature &&
      after.no > before.no,
    '需选择到期后、已封存且配置与原轮一致的复测',
  )
  const l = db.one<Release>(
    'SELECT * FROM releases WHERE id=? AND pid=? AND verified IS NOT NULL',
    reminder.release,
    pid,
  )
  const requiredIds = targets(ctx, l.versionId)
    .filter((x) => x.rid === before.id)
    .map((x) => x.qid)
  ensure(
    db.get<{ result: string }>(
      'SELECT result FROM release_checks WHERE pid=? AND release=? ORDER BY rowid DESC LIMIT 1',
      pid,
      l.id,
    )?.result === '通过',
    '最近一次页面核验未通过',
  )
  const rows = readRows(ctx, after)
  const baseline = new Map(readRows(ctx, before).map((x) => [x.qid, x.text]))
  ensure(
    requiredIds.length &&
      requiredIds.every((qid) =>
        rows.some((x) => x.qid === qid && x.text === baseline.get(qid) && x.missing === 0),
      ),
    '原问题已更改或仍有缺测，不能销项',
  )
  db.run('UPDATE reminders SET completedRound=?,note=? WHERE pid=? AND id=?', rid, note, pid, id)
  // 手动补测也应同步关闭原有的暂停或受阻计划，保留旧轮次和采样记录。
  db.run(
    "UPDATE retest_dispatches SET state='completed',rid=?,note='已关联封存结果',updated=? WHERE pid=? AND reminder=?",
    rid,
    Date.now(),
    pid,
    id,
  )
  return id
}
type Check = { id: string; release: string; result: string; note: string; created: number }
type Ref = { rid: string; platform: Platform; qid: string; attempt: string; observed: number }
type Correction = {
  id: string
  cell: string
  note: string
  fact: string | null
  created: number
  resolution: string | null
  resolved: number | null
}
export function delivery(ctx: Ctx) {
  const { db, pid } = ctx
  const rounds = roundList(ctx)
  const list = db.all<Release>('SELECT * FROM releases WHERE pid=? ORDER BY published DESC', pid)
  const reminders = db.all<Reminder>('SELECT * FROM reminders WHERE pid=? ORDER BY due', pid)
  const corrections = db.all<Correction>('SELECT * FROM corrections WHERE pid=? ORDER BY created DESC', pid)
  const checks = db.all<Check>(
    'SELECT * FROM release_checks WHERE pid=? ORDER BY created DESC,rowid DESC',
    pid,
  )
  const references = new Map<string, Ref[]>()
  const searches = new Map<string, Ref[]>()
  const recommendations = new Map<string, Ref[]>()
  const hits = new Map<string, Ref[]>()
  const byRound = new Map(rounds.map((r) => [r.id, r]))
  const frozenText = new Map<string, string>()
  if (list.length) {
    const links = new Set(list.map((l) => l.url))
    for (const item of db.all<{ bank: string; qid: string; text: string }>(
      'SELECT bank,qid,text FROM items WHERE pid=?',
      pid,
    ))
      frozenText.set(item.bank + ':' + item.qid, item.text)
    const permissions = new Map(
      rounds.map((r) => [
        r.id,
        { frozen: r.config.rules, current: policies(ctx, r.entry), scope: r.scope },
      ]),
    )
    const observations = db.all<
      Ref & {
        proof: string | null
        digest: string | null
        verdict: string
        expires: number
        risk: number
        policy: string
      }
    >(
      `SELECT a.id AS attempt,c.rid,c.qid,c.platform,a.proof,a.digest,c.verdict,a.expires,a.observed,c.risk,a.policy
  FROM cells c JOIN attempts a ON a.id=c.selected WHERE c.pid=? AND a.pid=? AND c.verdict<>'UNKNOWN' AND (a.proof IS NULL OR proof_ok(a.proof,a.digest)) AND (a.purged IS NULL OR a.purged>=a.expires)`,
      pid,
      pid,
    )
    for (const {
      rid,
      qid,
      attempt,
      platform,
      observed,
      verdict,
      proof,
      digest,
      expires,
      risk,
      policy: atCapture,
    } of observations) {
      const source = permissions.get(rid)!
      const policy = intersect(
        JSON.parse(atCapture) as Policy,
        intersect(source.frozen[platform], source.current[platform]),
      )
      if (!readable(policy) || source.scope !== 'formal') continue
      if (verdict === 'HIT') {
        const existing = hits.get(qid) || []
        const matched = existing.find((x) => x.rid === rid)
        if (!matched) existing.push({ rid, qid, observed, platform, attempt })
        else if (observed > matched.observed) Object.assign(matched, { observed, platform, attempt })
        hits.set(qid, existing)
      }
      if (!policy.analyze || !policy.retain || !proof || sha(proof) !== digest || expires <= Date.now())
        continue
      const { public: captured, match } = JSON.parse(proof) as { public: Proof; match: string }
      const ref = { rid, qid, platform, attempt, observed }
      if (verdict === 'HIT' && !risk && !captured.ambiguous && recommendation(captured.body, match))
        recommendations.set(qid, [...(recommendations.get(qid) || []), ref])
      const collect = (urls: string[], map: Map<string, Ref[]>) => {
        const unique = new Set<string>()
        for (const raw of urls) {
          if (!URL.canParse(raw)) continue
          const u = new URL(raw)
          u.hash = ''
          if (links.has(u.href)) unique.add(u.href)
        }
        for (const url of unique) map.set(url, [...(map.get(url) || []), ref])
      }
      collect(captured.citations, references)
      collect(captured.search, searches)
    }
  }
  const releases = list.map((l) => {
    const sections = targets(ctx, l.versionId)
    const relevant = (ref: Ref) =>
      sections.some((t) => {
        if (t.qid !== ref.qid || ref.observed < l.published) return false
        const source = byRound.get(t.rid)!,
          after = byRound.get(ref.rid)!
        const initial = frozenText.get(source.bank + ':' + ref.qid)
        return (
          !!initial &&
          after.no > source.no &&
          source.signature === after.signature &&
          source.entry === after.entry &&
          initial === frozenText.get(after.bank + ':' + ref.qid)
        )
      })
    const later = (byQuestion: Map<string, Ref[]>) =>
      sections.flatMap((t) => byQuestion.get(t.qid) || []).filter(relevant)
    return {
      ...l,
      sections,
      checks: checks.filter((x) => x.release === l.id),
      hits: later(hits),
      recommendations: later(recommendations),
      searched: (searches.get(l.url) || []).filter(relevant),
      citations: (references.get(l.url) || []).filter(relevant),
      late: l.created - l.published > day,
    }
  })
  return { releases, reminders, corrections, channels: channels(ctx) }
}
export function correction(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { cell, note, fact } = z
    .object({ cell: required(), note: required(500), fact: field() })
    .parse(body)
  const info = detail(ctx, cell)
  ensure(info.cell.risk || info.cell.reason === '同名待消歧', '请选择需要纠正的事实风险记录')
  ensure(
    info.attempts.some((a) => a.id === info.cell.selected && a.analyzable),
    '当前无权分析该记录',
  )
  if (fact)
    ensure(
      validFacts(ctx).some((x) => x.id === fact),
      '请选择有效的公开事实',
    )
  const id = uid('fix')
  ctx.db.run(
    'INSERT INTO corrections VALUES(?,?,?,?,?,?,?,NULL,NULL,NULL)',
    id,
    ctx.pid,
    cell,
    note,
    fact || null,
    ctx.user.id,
    Date.now(),
  )
  return id
}
export function resolveCorrection(ctx: Ctx, body: unknown) {
  review(ctx)
  const { id, resolution } = z.object({ id: required(), resolution: required(500) }).parse(body)
  ensure(
    ctx.db.run(
      'UPDATE corrections SET resolution=?,resolved=?,reviewer=? WHERE id=? AND pid=? AND resolved IS NULL',
      resolution,
      Date.now(),
      ctx.user.id,
      id,
      ctx.pid,
    ).changes,
    '找不到未处理的纠错任务',
  )
  return id
}
