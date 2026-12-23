import { z } from 'zod'
import { operations, customer, type Ctx } from '../auth'
import { ensure, uid, json } from '../db'
import { type Entry } from '../../shared/coverage'
import { required } from '../../shared/project'
import { leading, normalized } from '../../shared/questions'
import { project } from './enterprise'
import { questions, history } from './questions'

type Renewal = {
  id: string
  pid: string
  original: string
  replacement: string
  reason: string
  contract: string
  entries: string
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn'
  submittedBy: string
  created: number
  repliedBy: string | null
  replied: number | null
  reply: string | null
}
export function renewals({ db, pid }: Ctx) {
  return db
    .all<Renewal>('SELECT * FROM renewals WHERE pid=? ORDER BY created DESC,rowid DESC', pid)
    .map((r) => ({ ...r, entries: JSON.parse(r.entries) as Entry[] }))
}
function check(ctx: Ctx, pair: Pick<Renewal, 'original' | 'replacement' | 'contract'>) {
  const { db, pid } = ctx
  ensure(
    !db.get("SELECT 1 FROM rounds WHERE pid=? AND scope='formal' AND sealed IS NULL", pid),
    '须先封存本项目所有正式轮次，期间不得换题',
  )
  ensure(
    db.get(
      "SELECT 1 FROM materials WHERE pid=? AND id=? AND kind='supply' AND category='企业文件'",
      pid,
      pair.contract,
    ),
    '需要本项目获准使用的合同变更资料，请先在市场调研录入企业文件',
  )
  const all = questions(ctx)
  const before = all.find((q) => q.qid === pair.original),
    after = all.find((q) => q.qid === pair.replacement)
  ensure(
    before &&
      ['confirmed', 'frozen'].includes(before.status) &&
      after?.status === 'ready' &&
      after.checkedBy &&
      after.demand,
    '需选择已签认的原题与已完成核验的新题',
  )
  ensure(
    normalized(before.text) !== normalized(after.text) && before.signature !== after.signature,
    '相同问法或近义改写请归入变体',
  )
  ensure(!leading(after.text, project(ctx)), '新问题含品牌或指向性内容')
  const entries = db
    .all<{ entry: Entry }>(
      'SELECT entry FROM active_consents WHERE pid=? AND qid=? ORDER BY entry',
      pid,
      pair.original,
    )
    .map((x) => x.entry)
  ensure(entries.length, '原题缺少入口签认')
  return entries
}
export function proposeRenewal(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { db, pid, user } = ctx
  const pair = z
    .object({
      original: required(64),
      replacement: required(64),
      contract: required(),
      reason: required(500).min(8, '请写明合同范围与需求的实际变化'),
    })
    .parse(body)
  const entries = check(ctx, pair)
  ensure(
    !db.get(
      "SELECT 1 FROM renewals WHERE pid=? AND status='pending' AND (original=? OR replacement=?)",
      pid,
      pair.original,
      pair.replacement,
    ),
    '换题已提交，等待客户签认',
  )
  const id = uid('renew')
  db.run(
    "INSERT INTO renewals VALUES (?,?,?,?,?,?,?,'pending',?,?,NULL,NULL,NULL)",
    id,
    pid,
    pair.original,
    pair.replacement,
    pair.contract,
    pair.reason,
    json(entries),
    user.id,
    Date.now(),
  )
  history(ctx, pair.original, '提出下期变更', pair.replacement + ' · ' + pair.reason)
  return id
}
export function resolveRenewal(ctx: Ctx, body: unknown) {
  const { db, pid, user } = ctx
  const data = z
    .object({
      id: required(),
      action: z.enum(['accept', 'reject', 'withdraw']),
      reply: required(500).min(4, '请写明处理原因'),
    })
    .parse(body)
  if (data.action === 'withdraw') operations(ctx)
  else customer(ctx)
  const pair = db.one<Renewal>(
    "SELECT * FROM renewals WHERE pid=? AND id=? AND status='pending'",
    pid,
    data.id,
  )
  const now = Date.now()
  if (data.action === 'accept') {
    const entries = check(ctx, pair)
    ensure(pair.entries === json(entries), '原题签认的入口已改变，请重新申请')
    ensure(pair.submittedBy !== user.id, '换题需客户本人签认')
    db.run('UPDATE questions SET retiredAt=? WHERE pid=? AND qid=?', now, pid, pair.original)
    db.run(
      "UPDATE questions SET status='confirmed',confirmedBy=?,confirmedAt=? WHERE pid=? AND qid=?",
      user.id,
      now,
      pid,
      pair.replacement,
    )
    for (const entry of entries)
      db.run('INSERT INTO entry_consents VALUES (?,?,?,?,?)', pid, pair.replacement, entry, user.id, now)
    history(ctx, pair.replacement, '客户签认替换 ' + pair.original, data.reply)
  }
  const status = { accept: 'accepted', reject: 'rejected', withdraw: 'withdrawn' }[data.action]
  db.run(
    'UPDATE renewals SET status=?,repliedBy=?,replied=?,reply=? WHERE pid=? AND id=?',
    status,
    user.id,
    now,
    data.reply,
    pid,
    data.id,
  )
  history(
    ctx,
    pair.original,
    { accept: '下期变更为 ' + pair.replacement, reject: '退回换题', withdraw: '撤回申请' }[data.action],
    data.reply,
  )
  return data.id
}
