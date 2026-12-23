import { Store, demoEnabled } from './db'
import { runNext, recover } from './agents/queue'
import { prune } from './services/evidence'

const stores = [new Store('live')]
if (demoEnabled()) stores.push(new Store('demo'))
let busy = 0,
  stopping = false,
  cursor = 0
function cleanup() {
  for (const db of stores) {
    recover(db)
    prune(db)
  }
}
function next() {
  if (stopping || busy >= 8) return
  const db = stores[cursor++ % stores.length]
  busy++
  runNext(db)
    .catch(() => console.error('调度失败，待恢复'))
    .finally(() => {
      busy--
      if (stopping && busy === 0) stores.forEach((s) => s.close())
    })
}
cleanup()
const tasks = setInterval(next, 400)
const timer = setInterval(cleanup, 60_000)
console.log('GEO 工作进程已启动')
for (const event of ['SIGINT', 'SIGTERM'] as const)
  process.once(event, () => {
    stopping = true
    clearInterval(tasks)
    clearInterval(timer)
    if (!busy) stores.forEach((s) => s.close())
  })
