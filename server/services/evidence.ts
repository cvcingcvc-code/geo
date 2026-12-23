import { z } from 'zod'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { type Platform, type Cell } from '../../shared/coverage'
import { required, date } from '../../shared/project'
import { type Proof, evidenceSchema, classify, readable, cleanBody } from '../../shared/monitor'
import { type Ctx, operations, review, customer } from '../auth'
import { ensure, uid, json, sha, day, type Store } from '../db'
import { capturedRule, round } from './rounds'
import { policies, intersect } from './rules'
type StoredCell = {
  id: string
  pid: string
  rid: string
  qid: string
  text: string
  platform: Platform
  verdict: Cell
  reason: string
  locked: number
  selected: string | null
  risk: number
}
type Attempt = {
  id: string
  cell: string
  seq: number
  channel: string
  verdict: Cell
  reason: string
  risk: number
  proof: string | null
  policy: string
  digest: string | null
  observed: number
  created: number
  expires: number
  author: string
  purged: number | null
}
type Saved = { original: Proof; public: Proof; match: string; eligible: boolean; attachment: string | null }
type Revision = {
  id: string
  attempt: string
  previous: Cell
  verdict: Cell
  reason: string
  created: number
  displayName: string
}
export function cellInfo(ctx: Ctx, id: string) {
  const { db, pid } = ctx
  const cell = db.one<StoredCell>(
    'SELECT c.*,i.text FROM cells c JOIN items i ON i.bank=c.bank AND i.qid=c.qid AND i.pid=c.pid WHERE c.pid=? AND c.id=?',
    pid,
    id,
  )
  const r = round(ctx, cell.rid)
  const rule = intersect(r.config.rules[cell.platform], policies(ctx, r.entry)[cell.platform])
  return { cell, r, rule }
}
function mask(s: string) {
  return s.replace(/(?:\+?86[- ]?)?1[3-9]\d{9}|\b\d{17}[\dX]\b|[\w.-]+@[\w.-]+\.\w+/gi, '[已脱敏]')
}
function redact(proof: Proof): Proof {
  const safe = (raw: string) => {
    const u = new URL(raw)
    for (const k of [...u.searchParams.keys()])
      if (/token|key|sid|session|auth|sign|user|phone|email|cookie|code/i.test(k)) u.searchParams.delete(k)
    u.hash = ''
    return u.href
  }
  return {
    ...proof,
    body: mask(proof.body),
    network: mask(proof.network),
    url: proof.url ? safe(proof.url) : '',
    search: proof.search.map(safe),
    citations: proof.citations.map(safe),
  }
}
export function record(ctx: Ctx, body: unknown) {
  operations(ctx)
  return capture(ctx, body, false)
}
export function capture(ctx: Ctx, body: unknown, automatic: boolean, offlineTest = false) {
  ensure(!offlineTest || ctx.db.path === ':memory:', '仅内存测试库允许离线协议样本')
  const { cell: id, observed = Date.now() } = z
    .object({ cell: required(), observed: date.optional() })
    .parse(body)
  const { cell, r, rule } = cellInfo(ctx, id)
  const { db, pid, user } = ctx,
    now = Date.now()
  ensure(!r.sealed && !cell.locked, '已封存或已有首个有效回答，不能重复检测')
  ensure(r.entry === 'api' ? automatic : !automatic, '官方 API 与人工记录必须分开')
  ensure(now >= r.starts && now <= r.ends && observed >= r.starts && observed <= now, '不在本轮采样窗口内')
  ensure(observed >= r.created, '采样记录不得早于词单和配置冻结时间')
  const seq = db.count('SELECT count(*) n FROM attempts WHERE cell=?', id) + 1
  ensure(seq <= 1 + r.config.retries, '已达到预先约定的尝试上限')
  const canStore = readable(rule)
  // 先判断许可。未授权时仅读取计划格键，无正文、摘要、链接、附件或用户自定义错误落库。
  const input = evidenceSchema.parse(canStore ? body : { error: 'restricted' })
  const decision = classify(input, r.entity)
  const attempt = uid('e')
  let saved: string | null = null,
    bytes: Buffer | null = null,
    mime = ''
  if (canStore) {
    ensure(
      !/(?:bearer\s+\S+|(?:api[_-]?key|access_token|sessionid|authorization|cookie|token)\s*[=:]\s*\S+|<think>|reasoning_content)/i.test(
        json(input),
      ),
      '检测到疑似令牌或内部推理，请先移除',
    )
    const { attachment } = z.object({ attachment: z.string().max(2900000).optional() }).parse(body)
    if (attachment) {
      ensure(rule.attachment, '未获附件留存许可')
      const parts = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(attachment)
      ensure(parts, '仅支持 PNG、JPEG 格式')
      mime = parts[1]
      bytes = Buffer.from(parts[2], 'base64')
      const isPNG = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      const isJPEG = bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
      ensure(
        bytes.length > 24 && bytes.length <= 2_097_152 && (mime === 'image/png' ? isPNG : isJPEG),
        '请上传 2 MB 以内的脱敏 PNG 或 JPEG 图片',
      )
    }
    saved = json({
      original: input,
      public: redact(input),
      match: decision.match,
      eligible: decision.eligible,
      attachment: bytes ? sha(bytes) : null,
    } satisfies Saved)
  }
  const channel = offlineTest
    ? '离线协议测试'
    : ctx.db.realm === 'demo'
      ? '模拟数据'
      : automatic
        ? '官方直连'
        : '人工提交'
  db.run(
    'INSERT INTO attempts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)',
    attempt,
    pid,
    id,
    seq,
    channel,
    decision.verdict,
    decision.reason,
    Number(decision.risk),
    saved,
    json(rule),
    saved ? sha(saved) : null,
    observed,
    now,
    observed + rule.days * day,
    user.id,
  )
  if (bytes) db.run('INSERT INTO attachments VALUES (?,?,?,?)', attempt, pid, mime, bytes)
  // 同名需要复核原样本，不能以歧义为由再采一条。
  const locked = decision.eligible || decision.verdict !== 'UNKNOWN'
  db.run(
    'UPDATE cells SET verdict=?,reason=?,selected=?,risk=?,locked=? WHERE id=? AND pid=?',
    decision.verdict,
    decision.reason,
    attempt,
    Number(decision.risk),
    Number(locked),
    id,
    pid,
  )
  return attempt
}
export function reviewAttempt(ctx: Ctx, body: unknown) {
  review(ctx)
  const { id, verdict, reason } = z
    .object({ id: required(), verdict: z.enum(['HIT', 'MISS', 'UNKNOWN']), reason: required(500).min(4) })
    .parse(body)
  const { db, pid, user } = ctx
  const a = db.one<Attempt>('SELECT * FROM attempts WHERE pid=? AND id=?', pid, id)
  const { cell, r, rule } = cellInfo(ctx, a.cell)
  ensure(!r.sealed && cell.selected === id, '只能复核进行中轮次的当前样本')
  ensure(
    readable(capturedRule(rule, a.policy)) &&
      a.proof &&
      a.expires > Date.now() &&
      sha(a.proof) === a.digest,
    '证据不可用、已到期或校验失败',
  )
  const data = JSON.parse(a.proof) as Saved
  ensure(data.eligible || verdict === 'UNKNOWN', '缺失或失败的回答不得改为有效')
  ensure(verdict !== 'HIT' || data.match, '没有明确对应的正文片段，不能改为搜到')
  ensure(a.author !== user.id, '请由另一位审核人复核样本')
  const revision = uid('v')
  db.run(
    'INSERT INTO revisions VALUES(?,?,?,?,?,?,?,?)',
    revision,
    pid,
    id,
    cell.verdict,
    verdict,
    mask(reason),
    user.id,
    Date.now(),
  )
  db.run(
    "UPDATE cells SET verdict=?,reason='已人工复核',locked=? WHERE pid=? AND id=?",
    verdict,
    Number(data.eligible),
    pid,
    cell.id,
  )
  return revision
}
const signingKey = randomBytes(32)
function attachmentToken(ctx: Ctx, id: string, until: number) {
  return createHmac('sha256', signingKey)
    .update(json([ctx.pid, ctx.user.id, id, until]))
    .digest('hex')
}
export function downloadAttachment(ctx: Ctx, id: string, until: number, token: string) {
  ensure(
    until > Date.now() &&
      /^[0-9a-f]{64}$/.test(token) &&
      timingSafeEqual(Buffer.from(token, 'hex'), Buffer.from(attachmentToken(ctx, id, until), 'hex')),
    '下载授权已失效，请重新打开证据',
    403,
  )
  const { db, pid } = ctx
  const a = db.one<Attempt>('SELECT * FROM attempts WHERE pid=? AND id=?', pid, id)
  const rule = capturedRule(cellInfo(ctx, a.cell).rule, a.policy)
  ensure(
    !a.purged && a.proof && a.expires > Date.now() && readable(rule) && rule.attachment && rule.export,
    '附件过期或受限',
    403,
  )
  const file = db.one<{ mime: string; bytes: Uint8Array }>(
    'SELECT mime,bytes FROM attachments WHERE pid=? AND attempt=?',
    pid,
    id,
  )
  const bytes = Buffer.from(file.bytes)
  ensure(sha(a.proof) === a.digest && sha(bytes) === JSON.parse(a.proof).attachment, '附件校验失败')
  return { mime: file.mime, bytes }
}
export function detail(ctx: Ctx, id: string) {
  const { db, pid } = ctx,
    { cell, r, rule } = cellInfo(ctx, id)
  const canSee = readable(rule)
  let selectedRule = rule
  const attempts = db
    .all<Attempt>('SELECT * FROM attempts WHERE pid=? AND cell=? ORDER BY seq DESC', pid, id)
    .map((a) => {
      const expired = !!a.purged || a.expires <= Date.now()
      const effective = capturedRule(rule, a.policy)
      if (a.id === cell.selected) selectedRule = effective
      const permitted = readable(effective) && !(a.purged && a.purged < a.expires)
      const ok = permitted && !expired && a.proof && sha(a.proof) === a.digest
      const data: Saved | null = ok ? JSON.parse(a.proof!) : null
      const until = Math.min(a.expires, Date.now() + 300000)
      const attachment =
        data?.attachment && effective.attachment && effective.export
          ? `/api/projects/${pid}/attachments/${a.id}?until=${until}&token=${attachmentToken(ctx, a.id, until)}`
          : null
      const answer = data?.public
      const matched = data?.match || ''
      const idx = answer && matched ? cleanBody(answer.body).indexOf(matched) : -1
      return {
        id: a.id,
        seq: a.seq,
        channel: a.channel,
        observed: a.observed,
        created: a.created,
        expires: a.expires,
        verdict: permitted ? a.verdict : ('UNKNOWN' as Cell),
        reason: permitted ? a.reason : '权限受限',
        status: !permitted
          ? '权限受限'
          : expired
            ? '证据已到期，不可回放'
            : !ok
              ? '未留存或校验失败'
              : '校验通过',
        attachment,
        analyzable: !!answer && effective.analyze,
        proof: answer ?? null,
        digest: ok ? a.digest : null,
        match: matched,
        excerpt:
          idx < 0 ? '' : cleanBody(answer!.body).slice(Math.max(0, idx - 24), idx + matched.length + 24),
      }
    })
  const revisions = canSee
    ? db
        .all<Revision>(
          `SELECT v.id,v.attempt,v.previous,v.verdict,v.reason,v.created,u.displayName FROM revisions v JOIN attempts a ON a.id=v.attempt JOIN users u ON v.uid=u.id WHERE v.pid=? AND a.cell=? AND a.expires>? AND a.purged IS NULL ORDER BY v.created DESC`,
          pid,
          id,
          Date.now(),
        )
        .filter((v) => attempts.some((a) => a.id === v.attempt && a.proof))
    : []
  const selected = attempts.find((a) => a.id === cell.selected)
  const visible = canSee && selected?.status !== '权限受限'
  const damaged = selected?.status === '未留存或校验失败'
  return {
    cell: {
      ...cell,
      verdict: visible && !damaged ? cell.verdict : ('UNKNOWN' as Cell),
      risk: visible && !damaged ? cell.risk : 0,
      reason: !visible ? '权限受限' : damaged ? '原始证据校验异常' : cell.reason,
    },
    // 新采样仍按现行与冻结许可判断。查看选中记录时不扩展其核查和导出权限。
    rule: {
      ...rule,
      onsite: selectedRule.onsite,
      export: selectedRule.export,
      analyze: selectedRule.analyze,
    },
    r,
    attempts,
    revisions,
  }
}
export type Detail = ReturnType<typeof detail>
export function prune(db: Store, now = Date.now()) {
  return db.transaction(() => {
    const stopYuanbao = db.realm === 'live' && process.env.ALLOW_YUANBAO_RETENTION !== 'true'
    const predicate =
      'SELECT id FROM attempts WHERE purged IS NULL AND (expires<=?' +
      (stopYuanbao
        ? " OR cell IN (SELECT c.id FROM cells c JOIN rounds r ON c.rid=r.id WHERE c.platform='yuanbao' AND r.entry='api')"
        : '') +
      ')'
    db.run('DELETE FROM attachments WHERE attempt IN (' + predicate + ')', now)
    db.run(
      "UPDATE revisions SET reason='证据到期，复核说明已清除' WHERE attempt IN (" + predicate + ')',
      now,
    )
    const result = db.run(
      'UPDATE attempts SET proof=NULL,digest=NULL,purged=? WHERE id IN (' + predicate + ')',
      now,
      now,
    )
    db.run('DELETE FROM sessions WHERE expires<=?', now)
    return result.changes
  })
}
export function sampleIds(ids: string[], seed: string) {
  return ids
    .map((qid) => ({ qid, key: sha(seed + '|' + qid) }))
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(0, 10)
    .map((x) => x.qid)
}
export function draw(ctx: Ctx, body: unknown) {
  const { rid } = z.object({ rid: required() }).parse(body)
  const { db, pid, user } = ctx,
    r = round(ctx, rid)
  const all = db.all<{ qid: string }>('SELECT qid FROM items WHERE pid=? AND bank=?', pid, r.bank)
  const seed = uid('seed'),
    id = uid('draw')
  db.run(
    'INSERT INTO draws VALUES (?,?,?,?,?,?,?)',
    id,
    pid,
    rid,
    seed,
    json(
      sampleIds(
        all.map((x) => x.qid),
        seed,
      ),
    ),
    user.id,
    Date.now(),
  )
  return id
}
export function feedback(ctx: Ctx, body: unknown) {
  customer(ctx)
  const { cell, detail, checked } = z
    .object({ cell: required(), detail: required(600), checked: date })
    .parse(body)
  const { db, pid, user } = ctx,
    { r } = cellInfo(ctx, cell)
  ensure(checked >= r.starts - 59999 && checked <= Date.now(), '请核对复问时间')
  const id = uid('issue')
  db.run(
    'INSERT INTO feedback VALUES (?,?,?,?,?,?,?,NULL,NULL,NULL)',
    id,
    pid,
    cell,
    user.id,
    mask(detail),
    checked,
    Date.now(),
  )
  return id
}
export function resolveFeedback(ctx: Ctx, body: unknown) {
  review(ctx)
  const { id, resolution } = z.object({ id: required(), resolution: required(600) }).parse(body)
  const { db, pid, user } = ctx
  ensure(
    db.run(
      'UPDATE feedback SET resolution=?,resolvedBy=?,resolved=? WHERE pid=? AND id=? AND resolved IS NULL',
      mask(resolution),
      user.id,
      Date.now(),
      pid,
      id,
    ).changes,
    '异议已处理或不存在',
    404,
  )
  return id
}
