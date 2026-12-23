import type { Store } from './db'

// 后台进程正常每分钟完成一次维护。只返回就绪信号，不向公开接口输出内部告警或项目数据。
export function workerReady(db: Store, now?: number) {
  const row = db.get<{ heartbeat: number; note: string }>(
    "SELECT heartbeat,note FROM worker_health WHERE name='worker'",
  )
  if (!row || row.note) return false
  const age = (now ?? Date.now()) - row.heartbeat
  return age >= 0 && age <= 180_000
}
