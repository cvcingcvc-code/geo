import { Store, ensure, uid, sha, json } from './db'
import { access, audit, type Ctx, type User } from './auth'
import { midnight, type Period } from './services/brief'
import { exportData, type ExportData } from './services/reports'
import { deliveryPackage, verifyPackage } from './services/delivery-book'
import type { DeliveryRun } from './services/schedule'
import { platforms } from '../shared/coverage'

const minute = 60000
type Run = DeliveryRun & { owner: string; digest: string; fingerprint: string; lease: string }
function actor(db: Store, pid: string, id?: string) {
  const user = db.get<User>(
    `SELECT u.id,u.username,u.displayName,u.admin FROM users u
  LEFT JOIN members m ON m.uid=u.id AND m.pid=? WHERE u.active=1 AND (u.admin=1 OR m.role='operator') AND (?='' OR u.id=?)
  ORDER BY u.admin,u.id LIMIT 1`,
    pid,
    id || '',
    id || '',
  )
  ensure(user, '没有可用的交付负责人', 403)
  return access(db, user, pid)
}
function signature(d: ExportData) {
  return sha(
    json([
      d.sealDigest,
      d.rows.map((x) => [
        x.qid,
        x.change,
        x.baseline,
        platforms.map((p) => [x.cells[p], x.meta[p].limited, x.meta[p].available, x.meta[p].reviewed]),
      ]),
      d.brief,
    ]),
  )
}
// 每个企业和入口独立选择截止昨日最后一个封存轮，按自然日、周一和月初建立任务。
function prepare(db: Store, now: number) {
  const cutoff = midnight(now)
  if (now < cutoff + 420 * minute) return
  const periods: Period[] = ['day']
  const today = new Date(cutoff + 8 * 3600000)
  if (today.getUTCDay() === 1) periods.push('week')
  if (today.getUTCDate() === 1) periods.push('month')
  const sealed = db.all<{ pid: string; entry: string; id: string }>(
    `SELECT pid,entry,id FROM
  (SELECT pid,entry,id,row_number() OVER (PARTITION BY pid,entry ORDER BY no DESC) AS ordinal
  FROM rounds WHERE scope='formal' AND sealed IS NOT NULL AND sealed<?) WHERE ordinal=1`,
    cutoff,
  )
  for (const r of sealed)
    for (const period of periods) {
      if (
        db.get(
          'SELECT 1 FROM delivery_runs WHERE pid=? AND entry=? AND period=? AND cutoff=?',
          r.pid,
          r.entry,
          period,
          cutoff,
        )
      )
        continue
      try {
        const ctx = actor(db, r.pid)
        const d = exportData(ctx, r.id, { period }, cutoff)
        db.transaction(() => {
          const id = uid('day')
          if (
            db.run(
              `INSERT INTO delivery_runs(id,pid,rid,entry,period,cutoff,due,created,updated,status,owner,summary)
     VALUES(?,?,?,?,?,?,?,?,?,'summarized',?,?) ON CONFLICT(pid,entry,period,cutoff) DO NOTHING`,
              id,
              r.pid,
              r.id,
              r.entry,
              period,
              cutoff,
              cutoff + 450 * minute,
              now,
              now,
              ctx.user.id,
              json(d.summary),
            ).changes
          )
            audit(db, r.pid, ctx.user.id, '自动汇总昨日数据', id)
        })
      } catch {
        db.run(
          "INSERT OR REPLACE INTO worker_health VALUES('delivery-warning',?,?)",
          now,
          '存在无法汇总的企业，请核对负责人、封存及授权',
        )
      }
    }
}
function claim(db: Store, now: number) {
  return db.transaction(() => {
    db.run(
      `UPDATE delivery_runs SET status='failed',note='生成进程中断，等待恢复',lease=NULL,due=? WHERE status='building' AND updated<=?`,
      now,
      now - 15 * minute,
    )
    const run = db.get<Run>(
      `SELECT * FROM delivery_runs WHERE status IN ('summarized','failed') AND attempts<3 AND due<=? ORDER BY due,created LIMIT 1`,
      now,
    )
    if (!run) return
    const lease = uid()
    db.run(
      "UPDATE delivery_runs SET status='building',lease=?,updated=?,attempts=attempts+1 WHERE id=?",
      lease,
      now,
      run.id,
    )
    return { ...run, lease }
  })
}
export async function runDeliveries(db: Store, now = Date.now(), limit = 8) {
  prepare(db, now)
  for (let i = 0; i < limit; i++) {
    const run = claim(db, now)
    if (!run) break
    try {
      const ctx = actor(db, run.pid, run.owner)
      const source = () =>
        exportData(actor(db, run.pid, run.owner), run.rid, { period: run.period }, run.cutoff)
      const d = db.transaction(source, true)
      const fingerprint = signature(d)
      const bytes = await deliveryPackage(ctx, d)
      verifyPackage(bytes, d)
      db.transaction(() => {
        if (
          !db.get(
            "SELECT 1 FROM delivery_runs WHERE id=? AND lease=? AND status='building'",
            run.id,
            run.lease,
          )
        )
          return
        ensure(signature(source()) === fingerprint, '口径发生变化，需重新生成')
        db.run('INSERT INTO delivery_packets VALUES(?,?)', run.id, bytes)
        db.run(
          `UPDATE delivery_runs SET status='ready',updated=?,digest=?,fingerprint=?,summary=?,note='文件与指标校验通过，未对外发送',lease=NULL WHERE id=?`,
          Math.max(now, Date.now()),
          sha(bytes),
          fingerprint,
          json(d.summary),
          run.id,
        )
        audit(db, run.pid, run.owner, '自动交付内部验收通过', run.id)
      })
    } catch {
      db.run(
        `UPDATE delivery_runs SET status='failed',updated=?,due=?,lease=NULL,note=? WHERE id=? AND lease=?`,
        now,
        now + 5 * minute,
        '请检查中文字体、负责人、导出授权及封存完整性' +
          (run.attempts < 2 ? '，5 分钟后重试' : '，请人工处理'),
        run.id,
        run.lease,
      )
    }
  }
}
export function readPackage(ctx: Ctx, id: string) {
  const { db, pid } = ctx
  return db.transaction(() => {
    const run = db.one<Run>("SELECT * FROM delivery_runs WHERE pid=? AND id=? AND status='ready'", pid, id)
    const live = exportData(ctx, run.rid, { period: run.period }, run.cutoff)
    ensure(signature(live) === run.fingerprint, '当前授权或证据状态已变化，请使用最新报告导出', 409)
    const { payload } = db.one<{ payload: Uint8Array }>(
      'SELECT payload FROM delivery_packets WHERE id=?',
      id,
    )
    const data = Buffer.from(payload)
    ensure(sha(data) === run.digest, '交付包完整性校验失败', 409)
    audit(db, pid, ctx.user.id, '下载定时交付包', id)
    return data
  })
}
