import { consultationQuestions, intentKey } from '../../shared/wordbank'
import { entrySchema } from '../../shared/monitor'
import { entryAllowed } from './rules'
import { z } from 'zod'
import { parse } from 'csv-parse/sync'
import { candidateHeaders, leading, reviewIndex, signature, type QState } from '../../shared/questions'
import { field, required } from '../../shared/project'
import { operations, customer, type Ctx } from '../auth'
import { ensure, json, uid, Problem } from '../db'
import { project } from './enterprise'
import { type Material } from './research'
const idSchema = required(64).regex(/^[a-z0-9_-]+$/i, '编号仅支持字母、数字和横线')
const schema = z.object({
  qid: idSchema.optional(),
  text: required(400).min(4, '请使用完整的自然问句'),
  topic: field().transform((v) => v || '待分组'),
  kind: z.enum(['选购题', '知识题']).default('知识题'),
  audience: field(400),
  intent: field(500),
  keyword: field(300),
  priority: z.number().int().min(1).max(10000).nullable().default(null),
  original: z.record(z.string(), z.string().max(2000)).default({}),
})
export type Candidate = z.input<typeof schema>
export const parseCandidate = (candidate: Candidate) => schema.parse(candidate)
export type Question = Omit<z.output<typeof schema>, 'qid'> & {
  qid: string
  signature: string
  status: QState
  parent: string | null
  reason: string
  demand: string | null
  checkedBy: string | null
  confirmedBy: string | null
  confirmedAt: number | null
  created: number
}
type DbQuestion = Omit<Question, 'original'> & { original: string; retiredAt: number | null }
export function questions({ db, pid }: Ctx) {
  return db
    .all<DbQuestion>('SELECT * FROM questions WHERE pid=? ORDER BY created,rowid', pid)
    .map((q): Question => ({
      ...q,
      status: q.retiredAt ? 'retired' : q.status,
      original: JSON.parse(q.original) as Record<string, string>,
    }))
}
export function counts(all: Question[]) {
  const n = (fn: (q: Question) => boolean) => all.filter(fn).length
  return {
    total: all.length,
    topics: new Set(all.map((q) => q.topic)).size,
    buying: n((q) => q.kind === '选购题'),
    knowledge: n((q) => q.kind === '知识题'),
    variants: n((q) => q.status === 'variant'),
    ready: n((q) => q.status === 'ready'),
    confirmed: n((q) => ['confirmed', 'frozen'].includes(q.status)),
  }
}
export function trial(all: Question[]) {
  const order = all
    .filter(
      (q) => q.priority && q.status !== 'retired' && q.status !== 'excluded' && q.status !== 'variant',
    )
    .sort((a, b) => a.priority! - b.priority!)
  return [
    ...order.filter((q) => q.kind === '选购题').slice(0, 6),
    ...order.filter((q) => q.kind === '知识题').slice(0, 4),
  ].sort((a, b) => a.priority! - b.priority!)
}
export function history({ db, pid, user }: Ctx, qid: string, action: string, reason: string) {
  db.run(
    'INSERT INTO question_history(pid,qid,action,reason,uid,created) VALUES (?,?,?,?,?,?)',
    pid,
    qid,
    action,
    reason,
    user.id,
    Date.now(),
  )
}
export function addQuestion(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { db, pid } = ctx,
    q = schema.parse(body),
    p = project(ctx)
  const qid = q.qid || uid('Q').slice(0, 10).toUpperCase()
  const prior = db.get<{ text: string }>('SELECT text FROM questions WHERE pid=? AND qid=?', pid, qid)
  if (prior) {
    ensure(prior.text === q.text, '编号 ' + qid + ' 已被其他问题使用，原问未覆盖', 409)
    return qid
  }
  const sig = intentKey(q.text)
  ensure(sig, '问题不能为空')
  const match = db.get<{ qid: string }>(
    "SELECT qid FROM questions WHERE pid=? AND signature IN (?,?) AND retiredAt IS NULL AND status NOT IN ('variant','excluded') ORDER BY created LIMIT 1",
    pid,
    sig,
    signature(q.text),
  )
  const banned = leading(q.text, p)
  const status = banned ? 'excluded' : match ? 'variant' : 'candidate'
  const reason = banned
    ? '包含品牌、网址、联系方式或定向暗示，仅供自查'
    : match
      ? '相同意图或无业务差异的地区改写，默认合并'
      : '尚需需求依据'
  db.run(
    'INSERT INTO questions (pid,qid,text,topic,kind,audience,intent,keyword,original,priority,signature,status,parent,reason,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    pid,
    qid,
    q.text,
    q.topic,
    q.kind,
    q.audience || p.audience,
    q.intent,
    q.keyword,
    json(q.original),
    q.priority,
    sig,
    status,
    status === 'variant' ? match!.qid : null,
    reason,
    Date.now(),
  )
  history(ctx, qid, '录入', reason)
  return qid
}
export function csvCandidates(body: unknown, bulk = false): Candidate[] {
  // 保留最后一列原值中的空格，服务端与文件选择器按相同的 UTF-8 字节数计量。
  const { csv } = z.object({ csv: z.string().min(1) }).parse(body)
  const max = bulk ? 2 : 1
  ensure(Buffer.byteLength(csv, 'utf8') <= max * 1_000_000, '请选择不超过 ' + max + ' MB 的 UTF-8 CSV 文件')
  let rows: string[][]
  try {
    rows = parse(csv, { bom: true, skip_empty_lines: true, max_record_size: 24000 })
  } catch {
    throw new Problem('无法读取 CSV，请检查 UTF-8 编码、引号和列数')
  }
  ensure(rows.length > 1 && rows.length <= 3001, '单次导入 1 到 3000 行')
  const headers = rows.shift()!
  ensure(
    headers.length <= 32 &&
      new Set(headers).size === headers.length &&
      headers.every(
        (s) => s.length <= 80 && s.trim() && !['__proto__', 'constructor', 'prototype'].includes(s),
      ),
    '请检查列名数量、空列或重复列',
  )
  const find = (re: RegExp) => headers.findIndex((h) => re.test(h.trim()))
  const idIndex = find(/^(问题|词条|问句|候选问题)\s*(ID|编号)|^qid$|^ID$/i)
  let textIndex = find(
    /^(标准(自然)?问(句|题)|自然问(题|句|法)|检测问句|候选(自然)?问(题|句)|原始问题|问题原文|试问问题|用户问法|用户问题|问题$|question$)/i,
  )
  if (textIndex < 0) textIndex = find(/问句|自然问题|实际提问|模拟提问|建议提问/)
  ensure(idIndex !== -1 && textIndex !== -1, '缺少问题ID或标准问句，请参考模板')
  return rows.map((row) => {
    ensure(
      row.every((x) => !/^[\p{Z}\s\p{Cf}]*[=+@＝＋－＠-]/u.test(x) && !x.includes('\u0000')),
      '单元格包含不安全的公式前缀或控制字符',
    )
    const value = (re: RegExp) => row[find(re)]?.trim() || ''
    const priority = Number(value(/试问顺序|试测顺序|试问序号/).match(/\d+/)?.[0]) || null
    const topic = [
      value(/^(主题|分组)(编号|ID|编码)/i),
      value(/^主题(名称|分类|名)?$|^主题[（(]|所属主题|^分组$/),
    ]
      .filter(Boolean)
      .join(' ')
    const kind = value(/问题类型|问句类型|问题类别|选购.*知识|意图类型|题型|需求类型|问题性质/)
    return {
      qid: row[idIndex].trim(),
      text: row[textIndex].trim(),
      topic,
      kind: /选购|采购|找服务|找供应商/.test(kind || row.find((x) => x === '选购题') || '')
        ? '选购题'
        : '知识题',
      audience: value(/目标客群|谁会问|目标用户|提问人|客户群体/),
      intent: value(/意图|决策|需求场景/),
      keyword: value(/核心关键词|核心词|短词/),
      priority,
      original: Object.fromEntries(headers.map((k, i) => [k, row[i]])),
    }
  })
}
export function importCSV(ctx: Ctx, body: unknown) {
  operations(ctx)
  let last = ''
  for (const row of csvCandidates(body)) last = addQuestion(ctx, row)
  return last
}
type ReviewItem = Pick<Question, 'qid' | 'text' | 'demand' | 'status'>
const reviewBody = z.object({
  reviewed: z.array(z.object({ qid: idSchema, demand: required().nullable() })).optional(),
  checked: z.unknown().optional(),
})
function approvalReason(body: unknown, qid: string, reason: string, group: readonly ReviewItem[] = []) {
  const { reviewed = [], checked } = reviewBody.parse(body)
  if (!group.length && !reviewed.length) return reason
  const expected = new Map(reviewed.map((q) => [q.qid, q.demand]))
  ensure(
    checked === true &&
      group.length === reviewed.length &&
      group.every((q) => expected.get(q.qid) === q.demand),
    '请在单题中逐条核对近义问句及其需求依据。清单有变时请刷新。',
  )
  ensure(reason.replace(/[\p{P}\s\p{Cf}]/gu, '').length >= 4, '请用至少 4 个字说明与近义问句的业务差异')
  const peers = group.filter((q) => q.qid !== qid)
  return '已对照近义问句 ' + peers.map((q) => q.qid).join('、') + ' · ' + reason
}
// 排版、全半角和句末问号变化不构成独立业务需求。保留地区、数量、操作符和英文词界。
function questionText(text: string) {
  return text
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/(?<=\p{Script=Han}) | (?=\p{Script=Han})/gu, '')
    .replace(/[?。!]+$/u, '')
    .trim()
}

export function transition(ctx: Ctx, body: unknown, index?: ReadonlyMap<string, readonly ReviewItem[]>) {
  const { db, pid, user } = ctx
  const { qid, action, demand, parent, reason } = z
    .object({
      qid: idSchema,
      action: z.enum(['link', 'approve', 'confirm', 'merge', 'split', 'return']),
      demand: field(),
      parent: field(),
      reason: field(600),
    })
    .parse(body)
  if (action === 'confirm') {
    const { entry = ctx.db.realm === 'demo' ? 'demo' : 'app' } = z
      .object({ entry: entrySchema.optional() })
      .parse(body)
    return confirmEntry(ctx, { entry, qid })
  }
  const q = db.one<DbQuestion>(
    'SELECT * FROM questions WHERE pid=? AND qid=? AND retiredAt IS NULL',
    pid,
    qid,
  )
  ensure(
    !db.get(
      "SELECT 1 FROM renewals WHERE pid=? AND status='pending' AND (replacement=? OR original=?)",
      pid,
      qid,
      qid,
    ),
    '存在待确认的换题申请，请先处理',
  )
  ensure(!['confirmed', 'frozen', 'excluded'].includes(q.status), '已签认、冻结或定向的题目不能更改')
  if (action === 'return') customer(ctx)
  else operations(ctx)
  const p = project(ctx)
  ensure(!leading(q.text, p), '含企业指向信息，不能纳入')
  let note = reason
  if (action === 'merge') {
    ensure(
      reason &&
        parent !== qid &&
        db.get(
          "SELECT 1 FROM questions WHERE pid=? AND qid=? AND retiredAt IS NULL AND status NOT IN ('excluded','variant')",
          pid,
          parent,
        ),
      '请选择独立的主问题并填写理由',
    )
    db.run('UPDATE questions SET parent=? WHERE pid=? AND parent=?', parent, pid, qid)
    db.run(
      "UPDATE questions SET status='variant',parent=?,reason=?,checkedBy=NULL WHERE pid=? AND qid=?",
      parent,
      reason,
      pid,
      qid,
    )
  } else if (action === 'split') {
    ensure(q.status === 'variant' && reason.length >= 4, '必须注明独立业务差异')
    const active = db.all<{ text: string }>(
      `SELECT text FROM questions WHERE pid=? AND (qid=? OR
       (retiredAt IS NULL AND status NOT IN ('variant','excluded')))`,
      pid,
      q.parent,
    )
    const text = questionText(q.text)
    ensure(!active.some((item) => questionText(item.text) === text), '完全相同的问句不可拆分')
    db.run(
      "UPDATE questions SET status='candidate',parent=NULL,reason=?,demand=NULL WHERE pid=? AND qid=?",
      reason,
      pid,
      qid,
    )
  } else if (action === 'link') {
    ensure(['candidate', 'pending'].includes(q.status), '仅能给独立的待验证题补材料')
    ensure(
      db.get("SELECT 1 FROM materials WHERE pid=? AND id=? AND kind='demand'", pid, demand),
      '需要可追溯的真实需求依据，供给资料与 AI 观测不能代替',
    )
    db.run(
      "UPDATE questions SET demand=?,status='pending',reason='等待人工去重' WHERE pid=? AND qid=?",
      demand,
      pid,
      qid,
    )
  } else if (action === 'approve') {
    ensure(q.status === 'pending' && q.demand && reason, '请核对需求和近义词，填写去重理由')
    // 批量复核复用服务端在同一事务读取的索引。单题复核也必须按项目当前原问核对。
    const matches =
      index ??
      reviewIndex(
        db.all<ReviewItem>(
          'SELECT qid,text,demand,status FROM questions WHERE pid=? AND retiredAt IS NULL ORDER BY created,rowid',
          pid,
        ),
      )
    note = approvalReason(body, qid, reason, matches.get(qid))
    db.run(
      "UPDATE questions SET status='ready',checkedBy=?,reason=? WHERE pid=? AND qid=?",
      user.id,
      note,
      pid,
      qid,
    )
  } else if (action === 'return') {
    ensure(q.status === 'ready' && reason, '请填写退回原因')
    db.run(
      "UPDATE questions SET status='pending',checkedBy=NULL,reason=? WHERE pid=? AND qid=?",
      reason,
      pid,
      qid,
    )
  }
  history(
    ctx,
    qid,
    {
      link: '关联需求',
      approve: '人工去重',
      confirm: '客户签认',
      merge: '合并',
      split: '拆分自 ' + q.parent,
      return: '退回',
    }[action],
    note || demand || parent,
  )
  return qid
}
export function extract(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { id } = z.object({ id: required() }).parse(body),
    p = project(ctx)
  const m = ctx.db.one<Material>(
    "SELECT * FROM materials WHERE pid=? AND id=? AND kind='demand'",
    ctx.pid,
    id,
  )
  const parts = consultationQuestions(m.content)
  ensure(parts.length, '没有识别到完整自然问句，请在词库手工整理')
  let last = ''
  for (const text of parts.slice(0, 20)) {
    const qid = 'D' + id.slice(1, 7) + '-' + (parts.indexOf(text) + 1)
    const buying = /哪家|哪些|推荐|供应商|服务商|选购/.test(text)
    last = addQuestion(ctx, {
      qid,
      text,
      kind: buying ? '选购题' : '知识题',
      audience: p.audience,
      topic: /付费|报价|价格|收费/.test(text) ? '报价与计费' : p.industry || '咨询摘录',
      intent: buying ? '选择供应商' : '了解服务',
      original: {
        资料编号: id,
        来源: m.locator,
        关键词类型: m.category === '脱敏询盘' ? '客户真实咨询问题' : '需求摘录',
      },
    })
    if (ctx.db.get("SELECT 1 FROM questions WHERE pid=? AND qid=? AND status='candidate'", ctx.pid, last))
      transition(ctx, { action: 'link', qid: last, demand: id })
  }
  return last
}
export { candidateHeaders }

export function confirmEntry(ctx: Ctx, body: unknown) {
  customer(ctx)
  const { qid, entry } = z.object({ qid: idSchema, entry: entrySchema }).parse(body)
  entryAllowed(ctx, entry)
  const { db, pid, user } = ctx,
    p = project(ctx)
  const q = db.one<DbQuestion>(
    'SELECT * FROM questions WHERE pid=? AND qid=? AND retiredAt IS NULL',
    pid,
    qid,
  )
  ensure(
    !db.get(
      "SELECT 1 FROM renewals WHERE pid=? AND status='pending' AND (replacement=? OR original=?)",
      pid,
      qid,
      qid,
    ),
    '存在待确认的换题申请，请先处理',
  )
  ensure(
    ['ready', 'confirmed', 'frozen'].includes(q.status) && q.checkedBy && q.demand,
    '需先完成调研与人工去重',
  )
  ensure(!leading(q.text, p), '含企业指向信息，不能纳入')
  const now = Date.now()
  if (q.status === 'ready') {
    ensure(
      db.count(
        "SELECT count(*) n FROM questions WHERE pid=? AND retiredAt IS NULL AND status IN ('confirmed','frozen')",
        pid,
      ) < p.target,
      '已达合同目标，请先更新合同',
    )
    db.run(
      "UPDATE questions SET status='confirmed',confirmedBy=?,confirmedAt=? WHERE pid=? AND qid=?",
      user.id,
      now,
      pid,
      qid,
    )
  }
  if (
    db.run('INSERT OR IGNORE INTO entry_consents VALUES (?,?,?,?,?)', pid, qid, entry, user.id, now).changes
  )
    history(ctx, qid, '客户签认', entry)
  return qid
}
