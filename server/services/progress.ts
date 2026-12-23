import type { Ctx } from '../auth'
import type { dashboard } from './rounds'
import { platforms, type Platform } from '../../shared/coverage'
import { byPlatform } from '../../shared/monitor'
import type { JobStatus } from '../../shared/jobs'

type Job = {
  cell: string
  status: JobStatus
  platform: Platform
  updated: number
  started: number | null
  due: number
  cents: number | null
  paid: number | null
}
type Worker = { heartbeat: number; note: string }
export function samplingProgress(ctx: Ctx, state: Pick<ReturnType<typeof dashboard>, 'round' | 'rows'>) {
  const { db, pid } = ctx,
    { round: r, rows } = state
  const staff = ['admin', 'operator'].includes(ctx.role)
  const now = Date.now()
  const worker =
    staff && db.realm === 'live'
      ? db.get<Worker>("SELECT heartbeat,note FROM worker_health WHERE name='worker'")
      : null
  if (worker) {
    const alerts =
      ctx.role === 'admin'
        ? db.get<{ note: string }>("SELECT note FROM worker_health WHERE name='delivery-warning'")?.note
        : ''
    // 曾通过验收的包在授权收紧后需要重建，不能追记为首交逾期。
    const { missed, rebuild } = db.one<{ missed: number; rebuild: number }>(
      `SELECT count(*) FILTER (WHERE digest IS NULL AND cutoff+28800000<=?) missed,
        count(*) FILTER (WHERE digest IS NOT NULL AND status='failed') rebuild
       FROM delivery_runs WHERE pid=? AND status<>'ready' AND (? IS NULL OR entry=?)`,
      now,
      pid,
      r?.entry ?? null,
      r?.entry ?? null,
    )
    worker.note = [
      worker.note,
      alerts,
      missed ? missed + ' 项交付已过 08:00 仍未就绪' : '',
      rebuild ? rebuild + ' 项交付需重建' : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const jobs =
    r?.entry === 'api'
      ? db.all<Job>(
          `SELECT j.cell,c.platform,j.status,j.started,j.updated,j.due,k.cents,s.cents paid
 FROM cells c JOIN jobs j ON j.cell=c.id AND j.pid=c.pid LEFT JOIN costs k ON k.job=j.id AND k.pid=j.pid
 LEFT JOIN settlements s ON s.job=j.id AND s.pid=j.pid WHERE c.pid=? AND c.rid=? AND j.kind='detection'
 ORDER BY j.created,j.rowid`,
          pid,
          r.id,
        )
      : []
  const latest = new Map(jobs.map((j) => [j.cell, j]))
  const stats = byPlatform((p) => {
    let valid = 0,
      complete = 0,
      failed = 0,
      waiting = 0,
      paused = 0,
      running = 0
    for (const row of rows) {
      const m = row.meta[p]
      const stage = latest.get(m.id)?.status
      if (row.cells[p] !== 'UNKNOWN') {
        valid++
        complete++
        continue
      }
      if (stage === 'waiting') waiting++
      else if (stage === 'running') running++
      else if (stage === 'paused') paused++
      else if (m.count > 0 || stage === 'failed' || stage === 'uncertain' || stage === 'reconciled') {
        complete++
        if (stage === 'failed' || stage === 'uncertain' || stage === 'reconciled') failed++
      }
    }
    return {
      planned: rows.length,
      valid,
      complete,
      failed,
      remaining: rows.length - complete,
      waiting,
      paused,
      running,
    }
  })
  const sum = (k: keyof (typeof stats)[Platform]) => platforms.reduce((n, p) => n + stats[p][k], 0)
  const recent = jobs.filter(
    (j) => j.started && j.started >= now - 300000 && (j.status === 'done' || j.status === 'failed'),
  )
  const elapsed = recent.reduce((ms, j) => Math.max(ms, now - j.started!), 0)
  const active = sum('waiting') + sum('running'),
    remaining = sum('remaining')
  const eta =
    active > 0 &&
    remaining === active &&
    recent.length >= 4 &&
    elapsed >= 10000 &&
    worker &&
    now - worker.heartbeat < 150000 &&
    recent.some((j) => j.updated > now - 60000) &&
    !jobs.some((j) => j.status === 'waiting' && j.due > now)
      ? now + Math.ceil((elapsed * remaining) / recent.length)
      : null
  return {
    stats,
    complete: sum('complete'),
    remaining,
    active,
    failed: sum('failed'),
    paused: sum('paused'),
    eta,
    worker: worker ?? null,
    expense:
      staff && r?.entry === 'api'
        ? {
            attempts: jobs.filter((j) => j.cents !== null).length,
            unchecked: jobs.filter((j) => j.cents !== null && j.paid === null).length,
            reserved: jobs.reduce((n, j) => n + (j.paid === null ? (j.cents ?? 0) : 0), 0),
            actual: jobs.reduce((n, j) => n + (j.paid ?? 0), 0),
          }
        : null,
  }
}
