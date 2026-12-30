import { day, ensure, type Store } from './db'
import { audit, type User } from './auth'

type Lane = 'detection' | 'generation'

function canResume(db: Store) {
  return (
    db.realm === 'live' &&
    (process.env.PAUSE_PAID === 'false' ||
      (process.env.PAUSE_PAID === undefined && db.path === ':memory:')) &&
    db.storage().ok
  )
}

export function paidOpen(db: Store) {
  return canResume(db) && db.count('SELECT paused n FROM spending_guard WHERE singleton=1') === 0
}

export function pauseSpending(db: Store, user: User, paused: boolean) {
  ensure(db.realm === 'live' && user.admin === 1, '限平台管理员', 403)
  db.transaction(() => {
    ensure(paused || canResume(db), '服务端暂停或存储保护生效，无法恢复付费调用', 409)
    db.run('UPDATE spending_guard SET paused=?,updated=? WHERE singleton=1', Number(paused), Date.now())
    audit(db, null, user.id, paused ? '暂停全站付费调用' : '解除全站付费暂停')
  })
}

function ceiling(db: Store, name: string) {
  const v = process.env[name]
  if (v === undefined && db.path === ':memory:') return Number.MAX_SAFE_INTEGER
  return v && /^[1-9]\d{0,9}$/.test(v) ? Number(v) : 0
}

export function spendingSummary(db: Store, at = Date.now()) {
  const t = Math.floor((at + day / 3) / day) * day - day / 3
  const spend = (kind: Lane) =>
    db.count(
      `SELECT coalesce(sum(max(c.cents,coalesce(s.cents,0))),0) n FROM costs c
       JOIN jobs j ON j.id=c.job AND j.pid=c.pid LEFT JOIN settlements s ON s.job=j.id AND s.pid=c.pid
       WHERE c.created>=? AND c.created<? AND j.kind=?`,
      t,
      t + day,
      kind,
    )
  const visitor = db.count(
    'SELECT coalesce(sum(max(cents,coalesce(actual,0))),0) n FROM public_costs WHERE created>=? AND created<?',
    t,
    t + day,
  )
  const detection = spend('detection') + visitor
  const generation = spend('generation')
  return {
    open: paidOpen(db),
    canResume: canResume(db),
    visitor,
    detection,
    generation,
    total: detection + generation,
    siteCap: ceiling(db, 'SITE_DAILY_CENTS'),
    detectionCap: ceiling(db, 'DETECTION_DAILY_CENTS'),
    generationCap: ceiling(db, 'GENERATION_DAILY_CENTS'),
  }
}

export function checkCeiling(db: Store, lane: Lane, cents: number, at = Date.now()) {
  const usage = spendingSummary(db, at)
  ensure(usage.open, '全站已暂停付费调用')
  ensure(Number.isSafeInteger(cents) && cents > 0, '请先核定单次费用上限')
  ensure(usage.total + cents <= usage.siteCap, '全站当日预算未配置或已用尽')
  ensure(
    usage[lane] + cents <= (lane === 'detection' ? usage.detectionCap : usage.generationCap),
    '检测或生成的独立预算未配置或已用尽',
  )
}

export function reservePublic(db: Store, id: string, cents: number, at = Date.now()) {
  ensure(db.sql.isTransaction && id.length > 0, '请在领取任务的事务中预占费用')
  checkCeiling(db, 'detection', cents, at)
  db.run('INSERT INTO public_costs(call,cents,created) VALUES(?,?,?)', id, cents, at)
}

export function reconcilePublic(db: Store, user: User, id: string, cents: number) {
  ensure(db.realm === 'live' && user.admin === 1, '限平台管理员', 403)
  ensure(Number.isSafeInteger(cents) && cents >= 0 && cents <= 100000000, '请核对实际金额')
  db.transaction(() => {
    ensure(
      !db.get("SELECT 1 FROM quick_attempts WHERE id=? AND status='reserved'", id),
      '本次访客调用仍在执行中，请等待响应或中断核查',
      409,
    )
    const row = db.one<{ cents: number }>(
      'SELECT cents FROM public_costs WHERE call=? AND settled IS NULL',
      id,
    )
    const at = Date.now()
    db.run('UPDATE public_costs SET actual=?,settled=?,operator=? WHERE call=?', cents, at, user.id, id)
    if (cents > row.cents) db.run('UPDATE spending_guard SET paused=1,updated=? WHERE singleton=1', at)
    audit(db, null, user.id, cents > row.cents ? '实付超额，已全站暂停' : '访客检测核账', id)
  })
}

// 同一账号的后台任务与访客初查共享滑动一秒窗口，必须在同一领取事务中检查。
// 平台上限有变时先向下收紧。高于默认值需另行确认供应商配额。
export function assistantSlot(db: Store, now: number) {
  if (db.realm !== 'live') return false
  const since = now - 1000
  const internal = db.count(
    `SELECT count(*) n FROM costs v JOIN jobs j ON v.job=j.id AND v.pid=j.pid
     JOIN cells c ON c.id=j.cell AND c.pid=j.pid WHERE c.platform='doubao' AND v.created>?`,
    since,
  )
  return internal + db.count('SELECT count(*) n FROM public_costs WHERE created>?', since) < 2
}
