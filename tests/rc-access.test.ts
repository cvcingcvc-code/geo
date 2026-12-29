import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { Store, day, sha } from '../server/db'
import { insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'

const projects = [
  'GET',
  'POST /delegate',
  'POST /members',
  'POST /actions',
  'GET /metrics/synthetic',
  'GET /expenses/synthetic',
  'GET /portfolio/synthetic',
  'POST /portfolio/synthetic',
  'GET /portfolio/synthetic/feishu',
  'POST /portfolio/synthetic/feishu',
  'GET /competition/synthetic',
  'GET /cockpit/synthetic',
  'GET /diagnosis-iterations',
  'GET /diagnosis-trace/synthetic',
  'GET /competitor-benchmarks/synthetic',
  'GET /leads',
  'GET /website-audits',
  'GET /sampling-drafts',
  'GET /membership',
  'GET /daily/synthetic',
  'GET /advice/synthetic/synthetic',
  'GET /article/synthetic',
  'GET /shares/synthetic',
  'GET /export/synthetic/pdf',
  'GET /cells/synthetic',
  'GET /attachments/synthetic',
]
const privateRoutes = [
  'GET /spending',
  'GET /spending/receipts',
  'POST /spending',
  'GET /sales',
  'POST /sales',
  'POST /sales/access',
  'GET /entitlements',
  'POST /entitlements',
  'POST /account/password',
  'POST /projects',
]

test('合成库逐项核对项目路由和后台登录边界，拒绝时不返回档案或下载', async () => {
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  try {
    const admin = insertUser(db, 'rcadmin', '合成管理员', null, true)
    const operator = insertUser(db, 'rcagent', '合成运营', null)
    const first = createProject(db, admin, { name: '合成海棠机械有限公司' })
    const second = createProject(db, admin, { name: '合成云霞设备有限公司' })
    db.run("INSERT INTO members VALUES(?,?,'operator')", first, operator.id)
    const sid = 'live.' + randomUUID()
    db.run('INSERT INTO sessions VALUES(?,?,?)', sha(sid), operator.id, Date.now() + day)
    async function check(path: string, prefix: string, status: number) {
      const [method, suffix = ''] = path.split(' ')
      const result = await api.inject({
        url: prefix + suffix,
        method: method === 'GET' ? 'GET' : 'POST',
        cookies: status === 401 ? undefined : { geo_session: sid },
        headers: { 'x-geo-request': '1', 'content-type': 'application/json' },
        payload: method === 'GET' ? undefined : {},
      })
      assert.equal(result.statusCode, status, path)
      assert.equal(result.headers['cache-control'], 'private, no-store')
      assert.deepEqual(Object.keys(result.json()), ['message'])
      if (status === 404) assert.equal(result.json().message, '项目不存在或没有访问权限')
      assert.equal(result.headers['content-disposition'], undefined)
      assert.doesNotMatch(result.body, /海棠机械|云霞设备/)
    }
    for (const path of projects) {
      await check(path, '/api/projects/' + second, 401)
      await check(path, '/api/projects/' + second, 404)
    }
    for (const path of privateRoutes) await check(path, '/api', 401)
    const own = await api.inject({ url: '/api/projects/' + first, cookies: { geo_session: sid } })
    assert.equal(own.statusCode, 200)
    assert.equal(own.json().role, 'operator')
    assert.doesNotMatch(own.body, /云霞设备/)
    assert.equal(db.count('SELECT count(*) n FROM projects'), 2)
    assert.equal(db.count('SELECT count(*) n FROM costs'), 0)
  } finally {
    await api.close()
    db.close()
  }
})
