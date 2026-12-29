import type { Store } from './db'

// 后台进程正常每分钟完成一次维护。只返回就绪信号，不向公开接口输出内部告警或项目数据。
export function workerReady(db: Store, now?: number, readyAfter = 0) {
  const row = db.get<{ heartbeat: number; note: string }>(
    "SELECT heartbeat,note FROM worker_health WHERE name='worker'",
  )
  if (!row || row.heartbeat < readyAfter || row.note || !db.storage().ok) return false
  const age = (now ?? Date.now()) - row.heartbeat
  return age >= 0 && age <= 180_000
}

export function queueHealth(db: Store, readyAfter = 0) {
  const count = (status: string) => db.count('SELECT count(*) n FROM jobs WHERE status=?', status)
  const quick = (state: string) =>
    db.count('SELECT count(*) n FROM quick_tasks WHERE state=? AND expires>?', state, Date.now())
  return {
    storage: db.storage(),
    ready: workerReady(db, undefined, readyAfter),
    waiting: count('waiting') + quick('queued'),
    running: count('running') + quick('running'),
    uncertain:
      count('uncertain') +
      db.count(
        `SELECT count(*) n FROM quick_attempts a JOIN public_costs c ON a.id=c.call
         WHERE a.status='uncertain' AND c.settled IS NULL`,
      ),
  }
}
