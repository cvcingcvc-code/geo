import { Store, ensure, uid, sha, json, day } from './db'
import { access, audit, type Ctx, type User } from './auth'
import { midnight, isoDay, type Period } from './services/brief'
import { exportData, type ExportData } from './services/reports'
import { deliveryTables, renderDelivery, verifyPackage } from './services/delivery-book'
import type { DeliveryRun } from './services/schedule'
import { policies } from './services/rules'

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
function snapshot(ctx: Ctx, d: ExportData) {
  const tables = deliveryTables(ctx, d)
  const fingerprint = sha(json([d.sealDigest, d.summary, d.brief, policies(ctx, d.round.entry), tables]))
  return { d, tables, fingerprint }
}
// 每个企业和入口独立选择截止昨日最后一个封存轮，按自然日、周一和月初建立任务。
function prepare(db: Store, now: number, cutoff: number) {
  let failed = false
  const periods: Period[] = ['day']
  const today = new Date(cutoff + 8 * 3600000)
  if (today.getUTCDay() === 1) periods.push('week')
  if (today.getUTCDate() === 1) periods.push('month')
  const sealed = db.all<{ pid: string; entry: string; id: string; endDate: string | null }>(
    `SELECT pid,entry,r.id,json_extract(p.profile,'$.end') endDate FROM
  (SELECT pid,entry,id,row_number() OVER (PARTITION BY pid,entry ORDER BY no DESC) AS ordinal
  FROM rounds WHERE scope='formal' AND sealed IS NOT NULL AND sealed<?) r JOIN projects p ON p.id=r.pid WHERE ordinal=1`,
    cutoff,
  )
  const yesterday = isoDay(cutoff - 1)
  for (const r of sealed) {
    if (r.endDate && r.endDate < yesterday) continue
    const planned: Period[] = r.endDate === yesterday ? [...periods, 'service'] : periods
    for (const period of planned) {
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
        failed = true
      }
    }
  }
  return !failed
}

// 每日汇总完成后保存位置。当前日优先，停机漏掉的日期分批补齐。
// 首次启用从当天开始，避免在新安装中追溯所有历史业务。
function prepareDue(db: Store, now: number) {
  const current = midnight(now)
  const latest = now >= current + 420 * minute ? current : current - day
  const marker = db.get<{ heartbeat: number }>(
    "SELECT heartbeat FROM worker_health WHERE name='delivery-cursor'",
  )
  const cursor = marker?.heartbeat ?? current - day
  if (!marker) db.run("INSERT OR IGNORE INTO worker_health VALUES('delivery-cursor',?,'')", cursor)
  if (latest <= cursor) return
  const ok = prepare(db, now, latest)
  let last = cursor
  for (let i = 0; i < 3 && last < latest; i++) {
    const next = last + day
    if (!(next === latest ? ok : prepare(db, now, next))) break
    last = next
  }
  db.run("UPDATE worker_health SET heartbeat=max(heartbeat,?) WHERE name='delivery-cursor'", last)
  const note =
    !ok || last < Math.min(cursor + 3 * day, latest)
      ? '部分企业汇总受阻，请检查授权、负责人或封存数据'
      : last < latest
        ? '停机期间的报告正在补齐'
        : ''
  db.run("INSERT OR REPLACE INTO worker_health VALUES('delivery-warning',?,?)", now, note)
}
function claim(db: Store, now: number) {
  return db.transaction(() => {
    db.run(
      `UPDATE delivery_runs SET status='failed',note='生成进程中断，等待恢复',lease=NULL,due=? WHERE status='building' AND updated<=?`,
      now,
      now - 15 * minute,
    )
    const run = db.get<Run>(
      `SELECT * FROM delivery_runs WHERE status IN ('summarized','failed') AND attempts<3 AND due<=? ORDER BY cutoff DESC,due,created LIMIT 1`,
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
  prepareDue(db, now)
  for (let i = 0; i < limit; i++) {
    const run = claim(db, now)
    if (!run) break
    try {
      const source = () => {
        const ctx = actor(db, run.pid, run.owner)
        return snapshot(ctx, exportData(ctx, run.rid, { period: run.period }, run.cutoff))
      }
      const { d, tables, fingerprint } = db.transaction(source, true)
      const bytes = await renderDelivery(d, tables)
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
        ensure(source().fingerprint === fingerprint, '口径发生变化，需重新生成')
        db.run(
          'INSERT INTO delivery_packets VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',
          run.id,
          bytes,
        )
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
  const bytes = db.transaction(() => {
    const run = db.one<Run>("SELECT * FROM delivery_runs WHERE pid=? AND id=? AND status='ready'", pid, id)
    const live = exportData(ctx, run.rid, { period: run.period }, run.cutoff)

    const { payload } = db.one<{ payload: Uint8Array }>(
      'SELECT payload FROM delivery_packets WHERE id=?',
      id,
    )
    const data = Buffer.from(payload)
    if (snapshot(ctx, live).fingerprint !== run.fingerprint || sha(data) !== run.digest) {
      db.run(
        `UPDATE delivery_runs SET status='failed',attempts=3,updated=?,summary='{}',note='授权、报告内容或文件已变化，请重新生成' WHERE pid=? AND id=?`,
        Date.now(),
        pid,
        id,
      )
      audit(db, pid, ctx.user.id, '交付包复验未通过，暂停下载', id)
      return null
    }
    audit(db, pid, ctx.user.id, '下载定时交付包', id)
    return data
  })
  ensure(bytes, '交付包校验状态已变化，请通知运营重新生成', 409)
  return bytes
}
