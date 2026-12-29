import { seedDemo } from './demo'
import { Store, demoEnabled } from './db'
import { buildApp } from './app'
const live = new Store('live')
const demo = demoEnabled() ? new Store('demo') : undefined
if (demo) seedDemo(demo)
const app = await buildApp(live, demo, Date.now())
const port = Number(process.env.PORT || 3000),
  host = process.env.HOST || '127.0.0.1'
const address = await app.listen({ port, host })
const bound = Number(new URL(address).port || 80)
process.send?.({ ready: true, port: bound })
console.log('基连互动 GEO 已启动，端口', bound, demo ? '（含隔离演示）' : '（仅正式库）')
for (const event of ['SIGINT', 'SIGTERM'] as const)
  process.once(event, async () => {
    await app.close()
    live.close()
    demo?.close()
  })
