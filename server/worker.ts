import { runQuick, cleanQuick } from './quick'
import { pruneSales } from './sales'
import { runDeliveries } from './daily'
import { runDueRetests } from './services/production-retests'
import { Store, demoEnabled } from './db'
import { runNext, recover } from './agents/queue'
import { prune } from './services/evidence'

const stores = [new Store('live')]
if (demoEnabled()) stores.push(new Store('demo'))
let busy = 0,
  stopping = false,
  cursor = 0
const maintaining = new Set<Store>()
function finish() {
  if (stopping && busy === 0 && maintaining.size === 0) stores.forEach((s) => s.close())
}
function cleanup() {
  if (stopping) return
  for (const db of stores) {
    if (maintaining.has(db)) continue
    maintaining.add(db)
    const issues: string[] = []
    if (!db.storage().ok) issues.push('磁盘空间不足或无法读取')
    for (const [name, task] of [
      ['任务恢复', recover],
      [
        '临时访客记录',
        (store: Store) => {
          if (store.realm === 'live') cleanQuick(store)
        },
      ],
      [
        '咨询保留期',
        (store: Store) => {
          if (store.realm === 'live') pruneSales(store)
        },
      ],
      ['证据留存', prune],
      ['到期复测', runDueRetests],
    ] as const) {
      try {
        task(db)
      } catch {
        issues.push(name)
      }
    }
    void (db.realm === 'live' ? runDeliveries(db, { stopped: () => stopping }) : Promise.resolve())
      .catch(() => {
        issues.push('定时交付')
      })
      .finally(() => {
        try {
          db.run("INSERT OR REPLACE INTO worker_health VALUES('worker',?,?)", Date.now(), issues.join('、'))
          if (issues.length) console.error('后台检查待处理', issues.join('、'))
        } catch {
          console.error('无法记录工作进程状态')
        }
        maintaining.delete(db)
        finish()
      })
  }
}
function next() {
  if (stopping || busy >= 8 || !stores[0].storage().ok) return
  const slot = cursor++ % (stores.length + 1)
  const job = slot === stores.length ? runQuick(stores[0]) : runNext(stores[slot])
  busy++
  job
    .catch(() => console.error('调度失败，待恢复'))
    .finally(() => {
      busy--
      finish()
    })
}
const tasks = setInterval(next, 400)
const timer = setInterval(cleanup, 60_000)
console.log('GEO 工作进程已启动')
for (const event of ['SIGINT', 'SIGTERM'] as const)
  process.once(event, () => {
    stopping = true
    clearInterval(tasks)
    clearInterval(timer)
    finish()
  })
cleanup()
