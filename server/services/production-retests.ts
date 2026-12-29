import { z } from 'zod'
import { sameContentConfig } from '../../shared/content-comparison'
import { required } from '../../shared/project'
import type { Platform } from '../../shared/coverage'
import { readable } from '../../shared/monitor'
import type { ScheduleState } from '../../shared/production'
import { type Ctx, type User, operations, allow, access, audit } from '../auth'
import { type Store, ensure, day, Problem } from '../db'
import { enqueue } from '../agents/queue'
import { startRound, round } from './rounds'
import { linkRetest } from './publication'
import { project } from './enterprise'
import { intersect, policies } from './rules'
import { assertContentBasis, type Reminder } from './content'
import { contentPlatforms, contentScope } from './content-scope'

type Dispatch = {
  reminder: string
  pid: string
  uid: string
  api: number
  maxCalls: number
  maxCents: number
  state: ScheduleState
  rid: string | null
  note: string
  updated: number
}
const setting = z.object({
  release: required(),
  enabled: z.boolean(),
  api: z.boolean().default(false),
  approved: z.boolean().default(false),
  maxCalls: z.number().int().min(0).max(8000).default(0),
  maxCents: z.number().int().min(0).max(10000000).default(0),
})
function checkRelease(ctx: Ctx, id: string) {
  const { db, pid } = ctx
  const check = db.get<{ result: string; versionId: string }>(
    `SELECT c.result,l.versionId FROM release_checks c JOIN releases l ON l.id=c.release AND c.pid=l.pid
    WHERE c.pid=? AND c.release=? AND l.verified IS NOT NULL ORDER BY c.rowid DESC LIMIT 1`,
    pid,
    id,
  )
  ensure(check?.result === '通过', '最新核验未通过，先确认发布页面与版本')
  assertContentBasis(ctx, check.versionId)
}
export function configureRetest(ctx: Ctx, body: unknown) {
  operations(ctx)
  const input = setting.parse(body)
  const { db, pid, user } = ctx
  const reminders = db.all<Reminder>(
    'SELECT * FROM reminders WHERE pid=? AND release=? AND completedRound IS NULL',
    pid,
    input.release,
  )
  ensure(reminders.length, '没有可调度的复测计划')
  if (input.enabled) checkRelease(ctx, input.release)
  if (input.api) {
    allow(ctx, 'admin')
    ensure(ctx.user.admin === 1, '自动付费复测须由平台管理员单独授权', 403)
    ensure(
      input.approved && input.enabled && input.maxCalls > 0 && db.realm === 'live',
      '自动提交官方 API 需管理员核准每轮次数及金额上限',
    )
    ensure(
      reminders.every((m) => round(ctx, m.rid).entry === 'api'),
      '仅官方 API 同入口可自动调用',
    )
  }
  let changes = 0
  for (const m of reminders) {
    const existing = db.get<Dispatch>(
      'SELECT * FROM retest_dispatches WHERE pid=? AND reminder=?',
      pid,
      m.id,
    )
    if (existing?.rid && (existing.state === 'started' || !input.enabled)) continue
    if (existing?.api) {
      allow(ctx, 'admin')
      ensure(ctx.user.admin === 1, '请平台管理员检查已授权的付费复测计划', 403)
    }
    if (!input.enabled && !existing) continue
    const state = !input.enabled ? 'paused' : existing?.rid ? 'started' : 'scheduled'
    const msg = !input.enabled
      ? '未建轮计划已暂停'
      : existing?.rid
        ? '重新检查已建轮的完成情况'
        : input.api
          ? '到期核对调用授权与费用上限'
          : '到期创建原配置轮次，等待采样'
    db.run(
      `INSERT INTO retest_dispatches(reminder,pid,uid,api,maxCalls,maxCents,state,rid,note,updated)
      VALUES(?,?,?,?,?,?,?,NULL,?,?) ON CONFLICT(reminder) DO UPDATE SET
      uid=excluded.uid,api=excluded.api,maxCalls=excluded.maxCalls,maxCents=excluded.maxCents,
      state=excluded.state,note=excluded.note,updated=excluded.updated`,
      m.id,
      pid,
      user.id,
      Number(input.api),
      input.api ? input.maxCalls : 0,
      input.api ? input.maxCents : 0,
      state,
      msg,
      Date.now(),
    )
    changes++
  }
  ensure(changes > 0, '没有可更改的计划，已建轮请进入任务调度管理')
  return input.release
}

function mark(ctx: Ctx, m: Reminder, state: ScheduleState, note: string, rid: string) {
  ctx.db.run(
    'UPDATE retest_dispatches SET state=?,note=?,rid=?,updated=? WHERE reminder=? AND pid=?',
    state,
    note,
    rid,
    Date.now(),
    m.id,
    ctx.pid,
  )
  audit(ctx.db, ctx.pid, ctx.user.id, state === 'completed' ? '自动关联发布复测' : '自动创建发布复测', rid)
  return rid
}
const waitForSeal = '等待同入口的检测轮次封存，未提交新采样'
class WaitForSeal extends Error {}
function execute(ctx: Ctx, row: Dispatch) {
  operations(ctx)
  const { db, pid } = ctx
  const now = Date.now()
  const m = db.one<Reminder>('SELECT * FROM reminders WHERE pid=? AND id=?', pid, row.reminder)
  ensure(row.uid === ctx.user.id && row.pid === pid, '计划执行身份不一致', 403)
  ensure(m.due <= now, '复测尚未到期')
  if (m.completedRound) return mark(ctx, m, 'completed', '已手动关联封存结果', m.completedRound)
  checkRelease(ctx, m.release)
  if (row.rid) {
    ensure(round(ctx, row.rid).sealed, '轮次尚未封存')
    linkRetest(ctx, {
      id: m.id,
      rid: row.rid,
      note: '按原轮同问、同入口与同配置关联。同期其他影响尚未排除。',
    })
    return mark(ctx, m, 'completed', '已按原签认范围补齐关联题目', row.rid)
  }
  ensure(row.state === 'scheduled', '计划未启用')
  const before = round(ctx, m.rid)
  const p = project(ctx)
  const end = p.end ? Date.parse(p.end + 'T23:59:59.999+08:00') : Number.POSITIVE_INFINITY
  ensure(
    now < end && (!p.start || Date.parse(p.start + 'T00:00:00+08:00') <= now),
    '不在服务期内，请核对项目起止日期',
  )
  const current = policies(ctx, before.entry)
  const chosen = contentPlatforms(ctx, before)
  const prices = chosen.map((platform) => intersect(before.config.rules[platform], current[platform]))
  ensure(
    prices.every((rule) => rule.analyze && readable(rule)),
    '原轮或当前采样权限不足，请核对授权',
  )
  if (row.api) {
    allow(ctx, 'admin')
    ensure(ctx.user.admin === 1, '自动付费复测须由平台管理员单独授权', 403)
    ensure(
      db.realm === 'live' &&
        before.entry === 'api' &&
        prices.every((rule) => rule.paid && rule.unitCents !== null),
      '官方 API 授权或单价已改变',
    )
    ensure(now - m.due < day, '计划已逾期一天，自动付费调用已停止，请改为人工确认后另行排程')
  }
  // 多篇文章同一时段到期时，共用满足原问和配置的完整轮次，不重复产生调用费用。
  const shared = db.get<{ id: string }>(
    `SELECT r.id FROM rounds r JOIN retest_dispatches d ON d.rid=r.id AND d.pid=r.pid
    WHERE r.pid=? AND r.entry=? AND r.scope='formal' AND r.starts>=? AND r.starts<=?
      AND r.starts<? AND d.api=? AND r.sealed IS NULL AND r.ends>?
      AND NOT EXISTS(SELECT 1 FROM retest_dispatches used JOIN reminders orig ON orig.id=used.reminder AND orig.pid=used.pid
        WHERE used.rid=r.id AND used.pid=r.pid AND orig.release=? AND orig.rid=?)
      AND NOT EXISTS(
        SELECT 1 FROM sections s JOIN decisions q ON q.id=s.decision JOIN releases l ON l.versionId=s.versionId
          JOIN items b ON b.bank=? AND q.qid=b.qid AND b.pid=q.pid
          WHERE l.pid=r.pid AND l.id=? AND q.pid=r.pid AND q.rid=?
          AND NOT EXISTS(SELECT 1 FROM items i WHERE i.pid=r.pid AND i.bank=r.bank AND i.qid=b.qid AND i.text=b.text)
      ) LIMIT 1`,
    pid,
    before.entry,
    m.due,
    now,
    m.due + day,
    row.api,
    now,
    m.release,
    before.id,
    before.bank,
    m.release,
    before.id,
  )
  if (shared) {
    const candidate = round(ctx, shared.id)
    const platform = contentScope(ctx, before)?.platform
    if (
      platform === contentScope(ctx, candidate)?.platform &&
      sameContentConfig(before, candidate, platform)
    )
      return mark(ctx, m, 'started', '已并入同配置复测轮，未重复提交采样', shared.id)
  }
  if (
    db.get(
      "SELECT 1 FROM rounds WHERE pid=? AND entry=? AND scope='formal' AND sealed IS NULL",
      pid,
      before.entry,
    )
  )
    throw new WaitForSeal(waitForSeal)
  const rid = startRound(ctx, {
    ...before.config,
    scope: 'formal',
    entry: before.entry,
    serviceBefore: false,
    starts: now,
    ends: Math.min(now + day, end),
    reminder: m.id,
    label: '发布后第 ' + m.days + ' 天复测',
  })
  if (chosen.length === 1)
    ensure(round(ctx, rid).bank === before.bank, '独立内容复测题库已变化，请重新签认并建立基线')
  if (!row.api) return mark(ctx, m, 'started', '已建轮，需按原入口补齐采样和审核封存', rid)
  const cells = db
    .all<{ id: string; platform: Platform }>(
      'SELECT id,platform FROM cells WHERE pid=? AND rid=?',
      pid,
      rid,
    )
    .filter((c) => chosen.includes(c.platform))
  const maxPrice = (prices.reduce((sum, x) => sum + (x.unitCents ?? 0), 0) * cells.length) / chosen.length
  ensure(cells.length <= row.maxCalls && maxPrice <= row.maxCents, '超出本轮授权次数或费用上限')
  enqueue(ctx, { rid, cells: cells.map((c) => c.id), approved: true, autoRetry: false })
  return mark(ctx, m, 'started', '已按核准上限排入官方 API 队列，待采样与审核封存', rid)
}
export function triggerRetest(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { id } = z.object({ id: required() }).parse(body)
  const row = ctx.db.one<Dispatch>(
    'SELECT * FROM retest_dispatches WHERE pid=? AND reminder=?',
    ctx.pid,
    id,
  )
  ensure(!row.api, '官方 API 由服务端按授权调度，手动操作请在检测中心办理')
  try {
    return execute(ctx, row)
  } catch (error) {
    if (error instanceof WaitForSeal) ensure(false, waitForSeal)
    throw error
  }
}

// 独立工作进程调用，各项单独事务。失败不保留空轮、不复投已提交的外部任务。
export function runDueRetests(db: Store, limit = 12) {
  const candidates = db.all<{ reminder: string }>(
    `SELECT d.reminder FROM retest_dispatches d JOIN reminders m ON d.reminder=m.id AND d.pid=m.pid
     LEFT JOIN rounds r ON r.id=d.rid AND r.pid=d.pid
     WHERE m.due<=? AND ((d.state='scheduled' AND d.rid IS NULL)
       OR (d.state='started' AND (m.completedRound IS NOT NULL OR r.sealed IS NOT NULL)))
     ORDER BY CASE WHEN d.note=? THEN d.updated ELSE 0 END,m.due,d.reminder LIMIT ?`,
    Date.now(),
    waitForSeal,
    limit,
  )
  let completed = 0
  for (const { reminder } of candidates) {
    try {
      completed += db.transaction(() => {
        const row = db.get<Dispatch>(
          "SELECT * FROM retest_dispatches WHERE reminder=? AND state IN ('scheduled','started')",
          reminder,
        )
        if (!row) return 0
        if (
          row.state === 'started' &&
          !db.get(
            `SELECT m.id FROM reminders m LEFT JOIN rounds r ON r.id=? AND r.pid=m.pid
            WHERE m.id=? AND m.pid=? AND (r.sealed IS NOT NULL OR m.completedRound IS NOT NULL)`,
            row.rid,
            reminder,
            row.pid,
          )
        )
          return 0
        const user = db.get<User>(
          'SELECT id,username,displayName,admin FROM users WHERE id=? AND active=1',
          row.uid,
        )
        ensure(user, '原操作账号不可用，请重新授权')
        execute(access(db, user, row.pid), row)
        return 1
      })
    } catch (error) {
      // 保存脱敏原因。不记录 API 参数、材料、密钥或外部响应。
      const reason = error instanceof Problem ? error.message : '调度异常，请检查服务端配置'
      db.transaction(() => {
        const row = db.get<Dispatch>(
          "SELECT * FROM retest_dispatches WHERE reminder=? AND state IN ('scheduled','started')",
          reminder,
        )
        if (!row) return
        if (error instanceof WaitForSeal && row.state === 'scheduled' && !row.rid) {
          db.run(
            'UPDATE retest_dispatches SET note=?,updated=? WHERE reminder=?',
            waitForSeal,
            Date.now(),
            reminder,
          )
          if (row.note !== waitForSeal) audit(db, row.pid, row.uid, '自动复测等待前一轮封存', reminder)
          return
        }
        if (
          row.state === 'started' &&
          !db.get('SELECT id FROM rounds WHERE pid=? AND id=? AND sealed IS NOT NULL', row.pid, row.rid)
        )
          return
        db.run(
          "UPDATE retest_dispatches SET state='blocked',note=?,updated=? WHERE reminder=?",
          reason,
          Date.now(),
          reminder,
        )
        audit(db, row.pid, row.uid, '自动复测受阻', reminder)
      })
    }
  }
  return completed
}
export function retestDispatches(ctx: Ctx) {
  return ctx.db.all<Dispatch>('SELECT * FROM retest_dispatches WHERE pid=? ORDER BY updated DESC', ctx.pid)
}
