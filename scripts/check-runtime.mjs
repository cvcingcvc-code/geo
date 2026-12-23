import './check-node.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

if (existsSync('.env')) process.loadEnvFile()
// 永远仅访问本机，不从环境中读取外部地址或用户密码。
const port = Number(process.env.PORT || 3000)
assert.ok(Number.isInteger(port) && port > 0 && port < 65536, 'PORT 必须为有效端口')
const base = 'http://127.0.0.1:' + port
async function check(path, options = {}) {
  const res = await fetch(base + path, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  assert.equal(res.status, 200, '请求 ' + path.split('?')[0] + ' 失败，状态 ' + res.status)
  return res
}
// 仅为刚启动的本机服务等待监听。请求一旦到达服务器，任何异常状态立即报告。
async function waitUntilListening() {
  const start = Date.now()
  for (;;) {
    try {
      return await check('/api/health')
    } catch (error) {
      if (error?.cause?.code !== 'ECONNREFUSED') throw error
      if (Date.now() - start >= 45_000) {
        throw new Error('等待本机服务超时，请检查端口和启动日志。')
      }
      await delay(350)
    }
  }
}
const health = await (await waitUntilListening()).json()
assert.equal(health.ok, true)
const session = await (await check('/api/session')).json()
assert.equal(session.user, null, '未携带会话时应为未登录')
const html = await (await check('/login')).text()
assert.match(html, /基连互动/)
const src = html.match(/src="(\/assets\/[^"]+\.js)"/)
assert.ok(src, '请先执行 npm run build')
assert.ok((await (await check(src[1])).arrayBuffer()).byteLength > 1024)
console.log('健康检查、正式登录页、前端资源及空会话通过。')
if (session.demoEnabled) {
  const asJSON = { 'Content-Type': 'application/json', 'X-Geo-Request': '1' }
  const resp = await check('/api/demo', {
    method: 'POST',
    headers: asJSON,
    body: JSON.stringify({ role: 'customer' }),
  })
  const cookie = resp.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie && cookie.startsWith('geo_session=demo.'), '缺少演示会话')
  const headers = { cookie }
  try {
    const who = await (await check('/api/session', { headers })).json()
    assert.ok(who.demo && who.projects.length)
    const path = '/api/projects/' + who.projects[0].id
    const view = await (await check(path, { headers })).json()
    assert.equal(view.role, 'customer')
    const fixed = view.rounds.find(
      (r) => r.no === 2 && r.entry === 'demo' && r.config.models === '模拟配置 V1',
    )
    if (fixed) {
      const d = await (await check(path + '?round=' + fixed.id, { headers })).json()
      assert.deepEqual(
        [
          d.rows.length,
          d.summary.valid,
          d.summary.FOUND,
          d.summary.NOT_FOUND,
          d.summary.PENDING,
          d.summary.net,
        ],
        [150, 580, 68, 62, 20, 8],
      )
      console.log('演示库客户身份、固定样例与可比变化通过。')
    } else console.log('已验证演示客户会话。项目中没有预置轮次，未核对固定样例。')
  } finally {
    await check('/api/logout', { method: 'POST', headers: { ...headers, ...asJSON }, body: '{}' })
  }
} else console.log('运行环境已关闭演示。未写入正式业务数据。')
