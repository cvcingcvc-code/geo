import { z } from 'zod'
import { operations, customer, audit, access, type Ctx } from '../auth'
import { day, ensure, uid, json } from '../db'
import { createProject, project } from './enterprise'
import {
  csvCandidates,
  parseCandidate,
  questions,
  transition,
  type Candidate,
  type Question,
} from './questions'
import { matrix, round, startRound } from './rounds'
import { leading, reviewIndex } from '../../shared/questions'
import { materials } from './research'
import { field, required } from '../../shared/project'
import { entrySchema } from '../../shared/monitor'
import { platforms } from '../../shared/coverage'
import {
  autoTopic,
  consultationQuestions,
  intentKey,
  questionRank,
  type Batch,
  type PlanItem,
  type Wordbank,
} from '../../shared/wordbank'
import { careerIdeas, expand, expansionInput } from './wordbank-seeds'

const available = ({ db }: Ctx) =>
  !!db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='wordbank_batches'")
function begin(ctx: Ctx) {
  operations(ctx)
  ensure(available(ctx), '词库尚未完成升级，请保存练习后刷新页面')
}
function nextBatch({ db, pid }: Ctx) {
  return db.count('SELECT coalesce(max(version),0)+1 n FROM wordbank_batches WHERE pid=?', pid)
}
type Totals = Pick<Batch, 'added' | 'skipped' | 'merged' | 'blocked'>
function logBatch(
  ctx: Ctx,
  kind: Batch['kind'],
  qids: string[],
  detail: unknown,
  stats: Totals = { added: 0, merged: 0, blocked: 0, skipped: 0 },
) {
  const { db, pid, user } = ctx
  const id = uid('wb')
  db.run(
    'INSERT INTO wordbank_batches(id,pid,version,kind,uid,created,added,merged,blocked,skipped,qids,detail) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    pid,
    nextBatch(ctx),
    kind,
    user.id,
    Date.now(),
    stats.added,
    stats.merged,
    stats.blocked,
    stats.skipped,
    json(qids),
    json(detail),
  )
  return id
}
// 拓展模板里的城市、人群、岗位只是限定语。比较核心问法和完整原文两组索引，均保留原问供复核。
function core(text: string, source: Record<string, string>) {
  const event = source['工作场景']
  const key = source['产品']
  const area = source['城市']
  const phase = source['阶段']
  if (event && text.includes(event + '，')) return intentKey(text.slice(text.indexOf(event + '，')))
  if (key && phase && text.includes(key + '在' + phase + '阶段，')) {
    const base = text.slice(text.indexOf(key + '在' + phase + '阶段，'))
    return intentKey(area ? base.replace('在' + area + '如何核实服务商', '在本地如何核实服务商') : base)
  }
  return intentKey(text)
}
// 每批使用项目内的主问题索引，避免为三千条候选逐个读取档案和扫描整库。
function saveBatch(ctx: Ctx, kind: 'career' | 'generate' | 'import' | 'consultation', inputs: Candidate[]) {
  const { db, pid, user } = ctx
  const p = project(ctx)
  const earlier = questions(ctx)
  const known = new Map(earlier.map((q) => [q.qid, q.text]))
  const main = new Map<string, string>()
  for (const q of earlier) {
    if (['variant', 'excluded', 'retired'].includes(q.status)) continue
    for (const key of [intentKey(q.text), core(q.text, q.original)])
      if (!main.has(key)) main.set(key, q.qid)
  }
  const now = Date.now()
  const prefix = 'T' + String(nextBatch(ctx)).padStart(3, '0') + '-'
  const tracked: string[] = []
  const pending: (string | number | null)[][] = []
  let skipped = 0,
    blocked = 0,
    merged = 0
  for (const [i, input] of inputs.entries()) {
    const q = parseCandidate(input)
    const id = q.qid || prefix + String(i + 1).padStart(4, '0')
    tracked.push(id)
    if (known.has(id)) {
      ensure(known.get(id) === q.text, '编号 ' + id + ' 的原问不一致，整批取消导入', 409)
      skipped++
      continue
    }
    const sig = intentKey(q.text)
    ensure(sig, '第 ' + (i + 1) + ' 行问句不能为空')
    const intent = core(q.text, q.original)
    const banned = leading(q.text, p)
    const parent = banned ? null : (main.get(sig) ?? main.get(intent) ?? null)
    const status = banned ? 'excluded' : parent ? 'variant' : 'candidate'
    const reason = banned
      ? '品牌、网址或联系方式，仅作自查'
      : parent
        ? '相同意图，归入 ' + parent + '，不计独立覆盖'
        : '待补需求依据，未经客户签认'
    known.set(id, q.text)
    if (banned) blocked++
    else if (parent) merged++
    else {
      main.set(intent, id)
      main.set(sig, id)
    }
    const topic = q.topic === '待分组' ? autoTopic(q.text) : q.topic
    pending.push([
      pid,
      id,
      q.text,
      topic,
      q.kind,
      q.audience || p.audience,
      q.intent,
      q.keyword,
      json(q.original),
      q.priority,
      sig,
      status,
      parent,
      reason,
      now,
    ])
  }
  // 保持每次绑定参数不超过 999 个，兼容浏览器演示库的 SQLite。
  for (let i = 0; i < pending.length; i += 50) {
    const group = pending.slice(i, i + 50)
    db.run(
      'INSERT INTO questions(pid,qid,text,topic,kind,audience,intent,keyword,original,priority,signature,status,parent,reason,created) VALUES ' +
        group.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').join(','),
      ...group.flat(),
    )
    db.run(
      'INSERT INTO question_history(pid,qid,action,reason,uid,created) VALUES ' +
        group.map(() => '(?,?,?,?,?,?)').join(','),
      ...group.flatMap((row) => [pid, row[1], '批量录入', row[13], user.id, now]),
    )
  }
  return logBatch(
    ctx,
    kind,
    [...new Set(tracked)],
    { rows: inputs.length },
    { added: pending.length, skipped, blocked, merged },
  )
}

function generate(ctx: Ctx, body: unknown) {
  begin(ctx)
  const settings = expansionInput.parse(body)
  const { preferNew } = z.object({ preferNew: z.boolean().default(false) }).parse(body)
  const before = preferNew ? questions(ctx) : []
  const pool = expand(project(ctx), { ...settings, count: Math.min(3000, settings.count + before.length) })
  const used = new Set(before.flatMap((q) => [intentKey(q.text), core(q.text, q.original)]))
  const list = preferNew
    ? pool
        .filter((q) => !used.has(intentKey(q.text)) && !used.has(core(q.text, q.original ?? {})))
        .slice(0, settings.count)
    : pool
  ensure(list.length, '本组模板没有新的独立问法，请调整核心产品、补充真实咨询，或取消优先新问后提取变体。')
  const sorted = list
    .map((x, i) => ({
      i,
      value: questionRank({
        ...x,
        keyword: x.keyword || '',
        kind: x.kind || '知识题',
        audience: x.audience || '',
      }).value,
    }))
    .sort((a, b) => b.value - a.value)
  sorted.forEach(({ i }, rank) => {
    list[i].priority = rank + 1
  })
  return saveBatch(ctx, 'generate', list)
}
function incoming(ctx: Ctx, body: unknown) {
  begin(ctx)
  return saveBatch(ctx, 'import', csvCandidates(body, true))
}
const subset = z
  .array(required(64))
  .min(1)
  .max(3000)
  .refine((ids) => new Set(ids).size === ids.length, '请勿重复选择同一条问题')
function consultations(ctx: Ctx, body: unknown) {
  begin(ctx)
  const { ids } = z.object({ ids: subset, checked: z.literal(true) }).parse(body)
  ensure(ids.length <= 200, '每次最多选择 200 份脱敏询盘')
  const wanted = new Set(ids)
  const records = materials(ctx).filter(
    (m) => wanted.has(m.id) && m.kind === 'demand' && m.category === '脱敏询盘',
  )
  ensure(records.length === ids.length, '仅可选取本项目的脱敏询盘，请核对资料编号')
  const byText = new Map<string, string>()
  for (const q of questions(ctx))
    if (!['variant', 'retired', 'excluded'].includes(q.status) && !byText.has(q.text))
      byText.set(q.text, q.qid)
  const inputs: Candidate[] = []
  const link = new Map<string, string>()
  for (const m of records) {
    const parts = consultationQuestions(m.content)
    ensure(parts.length, '资料 ' + m.id + ' 没有完整自然问句，请单独核实')
    for (const [i, text] of parts.entries()) {
      const id = byText.get(text) || 'D' + m.id.slice(1) + '-' + (i + 1)
      if (link.has(id)) continue
      const purchase = /哪家|推荐|采购|购买|供应商|服务商|选购/.test(text)
      inputs.push({
        qid: id,
        text,
        kind: purchase ? '选购题' : '知识题',
        topic: autoTopic(text),
        intent: purchase ? '选择供应商' : '咨询细节',
        original: { 关键词类型: '客户真实咨询问题', 资料编号: m.id, 来源: m.locator },
      })
      link.set(id, m.id)
      byText.set(text, id)
    }
  }
  ensure(inputs.length <= 3000, '超过 3000 条提问，请分批处理')
  const batch = saveBatch(ctx, 'consultation', inputs)
  // 必须是原文一致的独立问题才可自动关联。变体、品牌自查和待审、已签认记录保持原状。
  for (const q of questions(ctx)) {
    if (q.status === 'candidate' && link.has(q.qid))
      transition(ctx, { action: 'link', qid: q.qid, demand: link.get(q.qid) })
  }
  return batch
}

function edit(ctx: Ctx, body: unknown) {
  begin(ctx)
  const { qids, topic, keyword, audience, kind, reason } = z
    .object({
      qids: subset,
      topic: field(),
      keyword: field(300),
      audience: field(400),
      kind: z.enum(['', '知识题', '选购题']).default(''),
      reason: required(300),
    })
    .parse(body)
  const patch = Object.entries({ topic, keyword, audience, kind }).filter(([, value]) => value)
  ensure(patch.length, '请至少指定一项需要修改的字段')
  const { db, pid, user } = ctx,
    all = new Map(questions(ctx).map((q) => [q.qid, q]))
  const before = qids.map((id) => {
    const q = all.get(id)
    ensure(q && ['candidate', 'pending'].includes(q.status), '请仅选择本企业待验证或待核验的独立问题')
    return { qid: id, topic: q.topic, keyword: q.keyword, audience: q.audience, kind: q.kind }
  })
  const now = Date.now()
  const update = patch.map(([k]) => k + '=?').join(',')
  for (let i = 0; i < qids.length; i += 120) {
    const group = qids.slice(i, i + 120)
    db.run(
      'UPDATE questions SET ' + update + ' WHERE pid=? AND qid IN (' + group.map(() => '?').join(',') + ')',
      ...patch.map(([, v]) => v),
      pid,
      ...group,
    )
    db.run(
      'INSERT INTO question_history(pid,qid,action,reason,uid,created) VALUES ' +
        group.map(() => '(?,?,?,?,?,?)').join(','),
      ...group.flatMap((id) => [
        pid,
        id,
        '批量整理',
        reason + ' · ' + patch.map(([k, v]) => k + '=' + v).join('、'),
        user.id,
        now,
      ]),
    )
  }
  return logBatch(ctx, 'edit', qids, { reason, before, after: Object.fromEntries(patch) })
}
function sign(ctx: Ctx, body: unknown) {
  const { qids, reason, action, entry } = z
    .object({
      qids: subset,
      checked: z.literal(true),
      reason: field(300),
      action: z.enum(['approve', 'confirm']),
      entry: entrySchema,
    })
    .parse(body)
  if (action === 'approve') operations(ctx)
  else customer(ctx)
  const ids = new Set(qids)
  const all = questions(ctx)
  const selected = all.filter((q) => ids.has(q.qid))
  ensure(
    selected.length === ids.size &&
      selected.every((q) => q.status === (action === 'approve' ? 'pending' : 'ready')),
    '所选问题状态已变更，请刷新核对',
  )
  const index = action === 'approve' ? reviewIndex(all) : undefined
  const blocked = qids.find((id) => index?.has(id))
  ensure(!blocked, '问题 ' + blocked + ' 存在近义问句，请单独核对后再提交。')
  if (action === 'confirm') {
    const signed = ctx.db.count(
      "SELECT count(*) n FROM questions WHERE pid=? AND retiredAt IS NULL AND status IN ('confirmed','frozen')",
      ctx.pid,
    )
    ensure(signed + qids.length <= project(ctx).target, '所选问题超出合同剩余名额，请重新核对')
  }
  for (const qid of qids) transition(ctx, { qid, action, reason, entry }, index)
  return qids[0]
}

type Space = { pid: string; rid: string; high: string; focus: string; started: number }
const currentSpace = ({ db }: Ctx) =>
  db.realm === 'demo' ? db.get<Space>('SELECT * FROM career_spaces WHERE singleton=1') : undefined
function career(ctx: Ctx, body: unknown) {
  begin(ctx)
  const { db, user } = ctx
  ensure(db.realm === 'demo', '仅演示库可建立博百家职场专项', 403)
  const saved = currentSpace(ctx)
  if (saved) return access(db, user, saved.pid).pid
  const { channel } = z.object({ channel: required(50).default('百度百家号') }).parse(body)
  const pid = createProject(db, user, {
    name: '博百家职场 · 演示',
    brand: '博百家职场',
    business: '职场内容策划演练，品牌与业务待核实',
    industry: '职场内容',
    region: '中国大陆',
    audience: '求职者、职场新人、用人团队',
    target: 150,
    contract: '模拟项目，150 条为首批规划，尚未签认',
  })
  const demo = access(db, user, pid)
  const ideas = careerIdeas(project(demo), expansionInput.parse({ count: 1000, mode: 'career' }), true)
  // 同一具体场景的不同问法要分散排序，优先比较不同工作决策，防止单一主题占据整个首批。
  const seen = new Map<string, number>()
  const sorted = ideas
    .map((q) => ({
      q,
      score: questionRank({ text: q.text, keyword: q.keyword!, kind: q.kind!, audience: q.audience! })
        .value,
      primary: q.original?.['拓展层级'] === '场景主问',
      repeat: 0,
      level: 0,
    }))
    .sort((a, b) => Number(b.primary) - Number(a.primary) || b.score - a.score)
  const angles = new Map<string, number>()
  for (const row of sorted) {
    const key = row.q.keyword!
    row.level = seen.get(key) || 0
    seen.set(key, row.level + 1)
    const angle = row.level + '-' + row.q.intent
    row.repeat = angles.get(angle) ?? 0
    angles.set(angle, row.repeat + 1)
  }
  sorted.sort((a, b) => a.level - b.level || a.repeat - b.repeat || b.score - a.score)
  sorted.forEach(({ q }, i) => {
    q.priority = i + 1
  })
  saveBatch(demo, 'career', ideas)
  const eligible = questions(demo)
    .filter((q) => q.status === 'candidate')
    .sort((a, b) => a.priority! - b.priority!)
  ensure(eligible.length >= 300, '去重后候选量不足，请检查专项词库')
  const high = eligible.slice(0, 300).map((q) => q.qid)
  const focus = high.slice(0, 150)
  const started = Date.now()
  const rid = startRound(demo, {
    scope: 'explore',
    entry: 'demo',
    qids: focus,
    label: '职场首批模拟探索',
    models: '模拟演示，未调用真实平台',
    starts: started,
    ends: started + 30 * day,
  })
  db.run('INSERT INTO career_spaces VALUES (?,1,?,?,?,?)', pid, rid, json(high), json(focus), started)
  for (const [i, q] of eligible.slice(0, 100).entries()) {
    const title = q.keyword + ' · ' + q.original['编辑方向']
    db.run(
      'INSERT INTO career_plan(pid,qid,day,title,channel,position) VALUES(?,?,?,?,?,?)',
      pid,
      q.qid,
      Math.floor((i * 30) / 100) + 1,
      title,
      channel,
      i + 1,
    )
  }
  audit(db, pid, user.id, '建立职场演示计划', rid)
  return pid
}
export const wordbankCommands = {
  批量拓词: generate,
  批量提取咨询: consultations,
  批量导入词库: incoming,
  批量整理词库: edit,
  批量确认词条: sign,
  建立博百家职场演示: career,
}

export function wordbank(ctx: Ctx, all: Question[]): Wordbank {
  const { db, pid } = ctx
  const out: Wordbank = {
    batches: [],
    career: '',
    high: [],
    focus: [],
    plans: [],
    rid: '',
    started: 0,
    sampling: [],
  }
  if (!available(ctx)) return out
  const ops = ctx.role === 'admin' || ctx.role === 'operator'
  if (ops && all.length) {
    out.batches = db
      .all<Omit<Batch, 'qids'> & { qids: string }>(
        'SELECT b.id,version,kind,added,merged,blocked,skipped,qids,b.created,u.displayName actor FROM wordbank_batches b JOIN users u ON b.uid=u.id WHERE pid=? ORDER BY version DESC LIMIT 50',
        pid,
      )
      .map((row) => ({ ...row, qids: JSON.parse(row.qids) as string[] }))
  }
  const space = currentSpace(ctx)
  if (!space) return out
  if (ops || space.pid === pid) out.career = space.pid
  if (space.pid !== pid) return out
  out.high = JSON.parse(space.high)
  out.focus = JSON.parse(space.focus)
  out.rid = space.rid
  out.started = space.started
  out.plans = db.all<PlanItem>(
    'SELECT qid,day,title,channel,position FROM career_plan WHERE pid=? ORDER BY position',
    pid,
  )
  out.sampling = matrix(ctx, round(ctx, space.rid)).flatMap((row) =>
    platforms.map((p) => ({
      qid: row.qid,
      platform: p,
      selected: !!row.meta[p].selected && row.cells[p] !== 'UNKNOWN',
      verdict: row.cells[p],
    })),
  )
  return out
}
