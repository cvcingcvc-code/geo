import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { buildApp } from '../server/app'
import { Store, day, sha } from '../server/db'
import { insertUser, access } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { createBillingOrder } from '../server/services/membership'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
Object.assign(process.env, {
  PAUSE_PAID: 'true',
  ENABLE_DEMO: 'false',
  ALLOW_DETECTION: 'false',
  ALLOW_GENERATION: 'false',
  ALLOW_RESEARCH: 'false',
  GEO_REQUIRE_ENTITLEMENTS: 'true',
})
const dir = mkdtempSync(join(tmpdir(), 'geo-rc-stability-'))
const path = join(dir, 'isolated.sqlite')
const db = new Store('live', path)
const observer = new Store('live', path)
const app = await buildApp(db)
const width = 8
const history = 1500
const cycles = 120
try {
  const admin = insertUser(db, 'synthetic', '合成管理员', null, true)
  const users = db.transaction(() =>
    Array.from({ length: width }, (_, n) => {
      const user = insertUser(db, 'synthetic-' + n, '合成用户' + n, null)
      const pid = createProject(db, admin, { name: '合成并行企业' + n })
      const token = 'live.' + randomUUID()
      db.run("INSERT INTO members VALUES(?,?,'operator')", pid, user.id)
      db.run('INSERT INTO sessions VALUES(?,?,?)', sha(token), user.id, Date.now() + day)
      const ctx = access(db, admin, pid)
      for (let i = 0; i < history; i++) createBillingOrder(ctx, { tier: 'standard', amountFen: n + 100 })
      return { pid, cookies: { geo_session: token } }
    }),
  )
  const start = performance.now()
  const latencies: number[] = []
  const heapMiB: number[] = []
  let calls = 0
  let orders = 0
  for (let tick = 0; tick < cycles; tick++) {
    await Promise.all(
      users.map(async ({ pid, cookies }, n) => {
        const at = performance.now()
        const check = await app.inject({ url: '/api/projects/' + pid + '/membership', cookies })
        latencies.push(performance.now() - at)
        assert.equal(check.statusCode, 200)
        const rows = check.json().orders
        assert.equal(rows.length, 50)
        assert(rows.every((row: { amountFen: number }) => row.amountFen === 100 + n))
        calls++
        if (tick % 8 === 0) {
          const payload = {
            action: '创建会员订单',
            request: randomUUID(),
            data: { tier: 'standard', amountFen: n + 100 },
          }
          const post = () =>
            app.inject({
              url: '/api/projects/' + pid + '/actions',
              method: 'POST',
              cookies,
              headers: { 'content-type': 'application/json', 'x-geo-request': '1' },
              payload,
            })
          const [first, duplicate] = await Promise.all([post(), post()])
          assert.equal(first.statusCode, 200)
          assert.equal(duplicate.statusCode, 200)
          assert(first.json().id)
          assert.equal(first.json().id, duplicate.json().id)
          orders++
          calls += 2
        }
        if (tick % 10 === 0) {
          const other = users[(n + 1) % width].pid
          assert.equal(
            (await app.inject({ url: '/api/projects/' + other + '/membership', cookies })).statusCode,
            404,
          )
          calls++
        }
      }),
    )
    assert.equal(observer.count('SELECT count(*) n FROM billing_orders'), width * history + orders)
    if (tick % 20 === 19) {
      global.gc?.()
      heapMiB.push(Number((process.memoryUsage().heapUsed / 1048576).toFixed(2)))
    }
    await delay(Math.max(0, start + 1000 * (tick + 1) - performance.now()))
  }
  assert.equal(db.count('SELECT count(*) n FROM costs'), 0)
  assert.equal(db.count('SELECT count(*) n FROM public_costs'), 0)
  assert.equal(observer.all('PRAGMA foreign_key_check').length, 0)
  assert.equal(observer.one<{ integrity_check: string }>('PRAGMA integrity_check').integrity_check, 'ok')
  latencies.sort((a, b) => a - b)
  console.log(
    '合成稳定性',
    JSON.stringify({
      width,
      history,
      calls,
      orders,
      elapsedMs: Math.round(performance.now() - start),
      heapMiB,
      peakRssKiB: process.resourceUsage().maxRSS,
      readP95Ms: Number(latencies[Math.ceil(latencies.length * 0.95) - 1].toFixed(2)),
    }),
  )
} finally {
  await app.close()
  observer.close()
  db.close()
  rmSync(dir, { recursive: true, force: true })
}
