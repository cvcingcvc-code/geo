import { z } from 'zod'
import { canWrite, defaultChannels, formats } from '../../shared/content'
import { batchSources, type BatchSource, type ProductionPlan } from '../../shared/production'
import { required, date, safeURL } from '../../shared/project'
import { type Ctx, operations } from '../auth'
import { day, uid, ensure, Problem, json } from '../db'
import { channels, decisions, generate } from './content'
import { project } from './enterprise'
import { productionPlan } from './production-analysis'
import { configureRetest, triggerRetest, retestDispatches } from './production-retests'
import { release } from './publication'
import { questions } from './questions'
import { materials, validFacts } from './research'
import { round } from './rounds'
import { contentRows } from './content-scope'

const schedule = z.object({
  start: date.default(() => Date.now()),
  days: z.number().int().min(1).max(365).default(30),
  owner: required(100),
})
const batchInput = schedule.extend({
  source: z.enum(Object.keys(batchSources) as BatchSource[]),
  count: z.number().int().min(1).max(500),
  rid: required().optional(),
  qids: z.array(required(64)).min(1).max(500).optional(),
  format: z.enum(formats),
  channel: required(100),
  draft: z.boolean().default(false),
})
type Batch = Omit<z.output<typeof batchInput>, 'draft' | 'count' | 'rid'> & {
  id: string
  pid: string
  rid: string | null
  requested: number
  uid: string
  created: number
}
type Item = {
  id: string
  pid: string
  batch: string
  position: number
  qid: string
  title: string
  plan: string
  owner: string
  scheduled: number
  article: string | null
  reason: string
  updated: number
}
type CareerItem = { qid: string; title: string; channel: string; day: number }

function prepare(ctx: Ctx, b: Batch) {
  const { db, pid } = ctx
  const session = b.rid ? round(ctx, b.rid) : null
  if (session) ensure(session.scope === 'formal' && session.sealed, '请选择已封存的正式轮次')
  const signed = new Set(
    session
      ? db
          .all<{ qid: string }>(
            'SELECT qid FROM active_consents WHERE pid=? AND entry=?',
            pid,
            session.entry,
          )
          .map((v) => v.qid)
      : [],
  )
  const rows = new Map((session ? contentRows(ctx, session) : []).map((row) => [row.qid, row]))
  const latest = new Map<string, ReturnType<typeof decisions>[number]>()
  for (const d of session ? decisions(ctx) : []) {
    if (d.rid === b.rid && !latest.has(d.qid)) latest.set(d.qid, d)
  }
  const profile = project(ctx)
  const sources = materials(ctx).filter((m) => m.kind === 'supply')
  const usable = new Set(validFacts(ctx).map((f) => f.id))
  const qs = questions(ctx).filter((q) => !['retired', 'excluded', 'variant'].includes(q.status))
  const career =
    b.source === 'career'
      ? db.all<CareerItem>(
          'SELECT qid,title,channel,day FROM career_plan WHERE pid=? ORDER BY position',
          pid,
        )
      : []
  const entries = new Map(career.map((p, i) => [p.qid, { ...p, rank: i }]))
  const candidates = qs.flatMap((q) => {
    const row = rows.get(q.qid),
      decision = latest.get(q.qid),
      planned = entries.get(q.qid)
    if (session && (!row || row.text !== q.text)) return []
    if (b.source === 'career' && !planned) return []
    if (b.source === 'opportunities' && row?.result === 'FOUND') return []
    const chosen = decision?.plan
    if (b.source === 'decisions' && (!chosen || !canWrite(chosen.action) || chosen.channel !== b.channel))
      return []
    const endorsed = chosen?.facts.length && chosen.facts.every((id) => usable.has(id))
    const plan = productionPlan(profile, sources, q, row, decision, !!endorsed)
    let reason = ''
    if (!session) reason = '候选选题。需需求资料、客户签认、正式检测与逐题事实核实。'
    else if (!signed.has(q.qid) || !q.confirmedAt || !row?.demand) reason = '请核对客户签认与独立需求资料。'
    else if (row.result === 'PENDING') reason = '待核实。先补齐有效采样，封存后按新轮次建批。'
    else if (!chosen) reason = '缺少发文决策与对应的公开事实。'
    else if (!canWrite(chosen.action)) reason = '现有决策要求先' + chosen.action + '。'
    else if (chosen.channel !== b.channel)
      reason = '发文决策的渠道为' + chosen.channel + '，请核对本批渠道。'
    else if (!endorsed) reason = '请逐题核实可公开的有效事实、原始材料与使用授权。'
    else if (chosen.evidence.text !== q.text) reason = '原问已调整，请重新核实资料和发文决策。'
    const title = planned?.title || b.format + '｜' + q.text
    return [{ q, plan, decision, reason, planned, title }]
  })
  return candidates.sort((a, c) =>
    b.source === 'career'
      ? a.planned!.rank - c.planned!.rank
      : (session ? c.plan.score - a.plan.score : 0) ||
        (a.q.priority ?? 10001) - (c.q.priority ?? 10001) ||
        a.q.qid.localeCompare(c.q.qid),
  )
}

function scheduled(start: number, days: number, i: number, n: number) {
  const t = start + Math.floor((days * i) / n) * day
  ensure(Number.isSafeInteger(t) && t <= 8640000000000000, '排期日期超出范围')
  return t
}

function createBatch(ctx: Ctx, body: unknown) {
  operations(ctx)
  const input = batchInput.parse(body)
  const { db, pid, user } = ctx
  const { source, channel, count, format, owner, start, days } = input
  ensure(
    defaultChannels.includes(channel) || channels(ctx).some((c) => c.name === channel && c.active),
    '渠道不存在或不可用',
  )
  const needsRound = source === 'opportunities' || source === 'decisions'
  ensure(!needsRound || input.rid, '请先选择正式检测轮次')
  const rid = needsRound ? input.rid! : null
  const id = uid('batch'),
    now = Date.now()
  const batch: Batch = {
    id,
    pid,
    rid,
    source,
    channel,
    requested: count,
    format,
    owner,
    start,
    days,
    uid: user.id,
    created: now,
  }
  const picked = input.qids ? new Set(input.qids) : null
  const selected = prepare(ctx, batch)
    .filter((x) => !picked || picked.has(x.q.qid))
    .slice(0, count)
  ensure(
    selected.length,
    source === 'career'
      ? '请切换到已建立 30 天计划的博百家职场项目。'
      : '未找到符合范围的独立问题，请核对所选轮次、渠道与发文决策。',
  )
  db.run(
    'INSERT INTO production_batches VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    pid,
    source,
    rid,
    count,
    owner,
    channel,
    format,
    start,
    days,
    user.id,
    now,
  )
  for (const [i, x] of selected.entries()) {
    const due =
      x.planned && days === 30
        ? scheduled(start, 30, x.planned.day - 1, 30)
        : scheduled(start, days, i, selected.length)
    db.run(
      'INSERT INTO production_items VALUES(?,?,?,?,?,?,?,?,?,NULL,?,?)',
      uid('task'),
      pid,
      id,
      i + 1,
      x.q.qid,
      x.title,
      json(x.plan),
      owner,
      due,
      x.reason,
      now,
    )
  }
  if (input.draft && needsRound) draftBatch(ctx, { batch: id })
  return id
}

// 一个候选批次可以分次满足条件。同一原始任务最多进入一个执行批次，保留原有排期和负责人。
function promoteBatch(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { batch, rid } = z.object({ batch: required(), rid: required() }).parse(body)
  const { pid, db, user } = ctx
  const original = db.one<Batch>('SELECT * FROM production_batches WHERE pid=? AND id=?', pid, batch)
  ensure(
    !original.rid && (original.source === 'career' || original.source === 'candidates'),
    '请选择候选排期批次',
  )
  ensure(
    defaultChannels.includes(original.channel) ||
      channels(ctx).some((c) => c.name === original.channel && c.active),
    '渠道已停用，请核对渠道配置',
  )
  const available = new Map(prepare(ctx, { ...original, rid }).map((x) => [x.q.qid, x]))
  const pending = db.all<Item>(
    `SELECT i.* FROM production_items i WHERE i.pid=? AND i.batch=? AND i.article IS NULL
 AND i.id NOT IN (SELECT json_extract(x.plan,'$.originItem') FROM production_items x WHERE x.pid=? AND json_extract(x.plan,'$.originItem') IS NOT NULL) ORDER BY i.position`,
    pid,
    batch,
    pid,
  )
  const eligible = pending.flatMap((task) => {
    const x = available.get(task.qid)
    const before = JSON.parse(task.plan) as ProductionPlan
    if (!x || x.reason || !x.decision || x.q.text !== before.text) return []
    return [{ task, plan: { ...x.plan, originItem: task.id } }]
  })
  ensure(
    eligible.length,
    '没有可转入的选题。请核对原问、签认、检测、有效资料和同渠道发文决策，已转入的选题不会重复使用。',
  )
  const id = uid('batch'),
    now = Date.now()
  db.run(
    'INSERT INTO production_batches VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    pid,
    original.source,
    rid,
    eligible.length,
    original.owner,
    original.channel,
    original.format,
    original.start,
    original.days,
    user.id,
    now,
  )
  for (const [idx, { task, plan }] of eligible.entries()) {
    db.run(
      'INSERT INTO production_items VALUES(?,?,?,?,?,?,?,?,?,NULL,?,?)',
      uid('task'),
      pid,
      id,
      idx + 1,
      task.qid,
      task.title,
      json(plan),
      task.owner,
      task.scheduled,
      '',
      now,
    )
    db.run(
      'UPDATE production_items SET reason=?,updated=? WHERE pid=? AND id=?',
      '已转入执行批次 ' + id,
      now,
      pid,
      task.id,
    )
  }
  return id
}

function draftBatch(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { batch, item } = z.object({ batch: required(), item: required().optional() }).parse(body)
  const { db, pid } = ctx
  const b = db.one<Batch>('SELECT * FROM production_batches WHERE pid=? AND id=?', pid, batch)
  ensure(b.rid, '候选排期仅用于准备资料，签认并封存后请根据正式轮次创建生产批次。')
  const current = new Map(prepare(ctx, b).map((x) => [x.q.qid, x]))
  const pending = db.all<Item>(
    'SELECT * FROM production_items WHERE pid=? AND batch=? AND article IS NULL ORDER BY position',
    pid,
    batch,
  )
  if (item)
    ensure(
      pending.some((x) => x.id === item),
      '该选题不存在或已生成文章',
    )
  for (const work of pending) {
    if (item && work.id !== item) continue
    const previous = JSON.parse(work.plan) as ProductionPlan
    const x = current.get(work.qid)
    let article: string | null = null
    let reason = x?.reason ?? '问题、资料或发文范围发生变化，请重新核对。'
    if (x?.decision && !reason) {
      // 单条失败只回退该文，其他稿件仍可送审。系统异常交由外层命令事务完整回滚。
      db.run('SAVEPOINT production_draft')
      try {
        article = generate(ctx, {
          decisions: [x.decision.id],
          facts: x.decision.plan.facts,
          format: b.format,
        })
      } catch (e) {
        db.run('ROLLBACK TO production_draft')
        if (!(e instanceof Problem) || e.status !== 400) throw e
        reason = e.message
      } finally {
        db.run('RELEASE production_draft')
      }
    }
    db.run(
      'UPDATE production_items SET article=?,reason=?,plan=?,updated=? WHERE pid=? AND id=? AND article IS NULL',
      article,
      reason,
      x ? json({ ...x.plan, originItem: previous.originItem }) : work.plan,
      Date.now(),
      pid,
      work.id,
    )
  }
  return batch
}

function reschedule(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { batch, owner, start, days } = schedule.extend({ batch: required() }).parse(body)
  const { db, pid } = ctx
  const items = db.all<Item>(
    `SELECT w.* FROM production_items w WHERE w.pid=? AND w.batch=? AND NOT EXISTS(
 SELECT 1 FROM versions v JOIN releases l ON l.versionId=v.id AND l.pid=v.pid
 WHERE v.pid=w.pid AND v.article=w.article) ORDER BY w.position`,
    pid,
    batch,
  )
  ensure(items.length, '没有可调整的未发布选题')
  db.run(
    'UPDATE production_batches SET owner=?,start=?,days=? WHERE pid=? AND id=?',
    owner,
    start,
    days,
    pid,
    batch,
  )
  for (const [i, x] of items.entries())
    db.run(
      'UPDATE production_items SET owner=?,scheduled=?,updated=? WHERE pid=? AND id=?',
      owner,
      scheduled(start, days, i, items.length),
      Date.now(),
      pid,
      x.id,
    )
  return batch
}

function importReleases(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { rows } = z
    .object({
      rows: z
        .array(z.object({ versionId: required(), url: safeURL, position: required(500), published: date }))
        .min(1)
        .max(500),
    })
    .parse(body)
  const { db, pid } = ctx
  let last = ''
  db.run('SAVEPOINT publication_import')
  try {
    for (const [i, row] of rows.entries()) {
      const url = new URL(row.url)
      url.hash = ''
      const article = db.get<{ channel: string }>(
        `SELECT a.channel FROM versions v JOIN articles a ON v.article=a.id AND v.pid=a.pid AND v.version=a.version WHERE v.pid=? AND v.id=?`,
        pid,
        row.versionId,
      )
      ensure(article, '第 ' + (i + 1) + ' 条记录找不到对应的当前版本')
      ensure(
        !db.get(
          'SELECT id FROM releases WHERE pid=? AND versionId=? AND url=?',
          pid,
          row.versionId,
          url.href,
        ),
        '第 ' + (i + 1) + ' 条记录已登记',
      )
      last = release(ctx, { ...row, channel: article.channel })
    }
  } catch (e) {
    db.run('ROLLBACK TO publication_import')
    throw e
  } finally {
    db.run('RELEASE publication_import')
  }
  return last
}

export const productionCommands = {
  创建生产批次: createBatch,
  转入执行批次: promoteBatch,
  按批起草: draftBatch,
  批量排期: reschedule,
  批量回填发布: importReleases,
  自动复测设置: configureRetest,
  执行到期复测: triggerRetest,
}
export function productionState(ctx: Ctx) {
  const { db, pid, role } = ctx
  const staff = role === 'operator' || role === 'admin' || role === 'reviewer'
  const batches = staff
    ? db.all<Batch>('SELECT * FROM production_batches WHERE pid=? ORDER BY created DESC,rowid DESC', pid)
    : []
  const items = staff
    ? db
        .all<Item>('SELECT * FROM production_items WHERE pid=? ORDER BY batch,position', pid)
        .map((x) => ({ ...x, plan: JSON.parse(x.plan) as ProductionPlan }))
    : []
  return { batches, items, retests: staff ? retestDispatches(ctx) : [] }
}
