import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { Store, sha } from '../server/db'
import { access, createAccount, delegate, enroll } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { submitLead } from '../server/sales'

test('两家合成企业各五种角色，独立会话与分配的销售线索逐一复核', async () => {
  const env = { ...process.env }
  process.env.GEO_LEAD_KEY = randomBytes(32).toString('hex')
  process.env.GEO_REQUIRE_ENTITLEMENTS = 'true'
  process.env.PAUSE_PAID = 'true'
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  const headers = { 'x-geo-request': '1' }
  const signIn = async (username: string, password: string) => {
    const res = await api.inject({
      url: '/api/login',
      method: 'POST',
      headers,
      payload: { username, password },
    })
    assert.equal(res.statusCode, 200)
    const token = res.cookies.find((x) => x.name === 'geo_session')
    assert.ok(token)
    const cookies = { geo_session: token.value }
    return (url: string, payload?: object) =>
      api.inject({ url, headers, cookies, method: payload ? 'POST' : 'GET', payload })
  }
  try {
    const pass = randomUUID()
    const owner = await createAccount(db, 'check.owner', '合成总管理', pass, true)
    const root = await signIn(owner.username, pass)
    const companies = ['合成江柏工业设备有限公司', '合成雨杉餐饮有限公司']
    const ids = companies.map((name) => createProject(db, owner, { name }))
    const leads = companies.map((company, i) =>
      submitLead(db, {
        taskId: randomUUID(),
        visitorHash: sha(randomUUID()),
        company,
        contact: '1390000000' + i,
        consent: true,
      }),
    )
    for (const [i, pid] of ids.entries()) {
      const ctx = access(db, owner, pid)
      for (const role of ['admin', 'operator', 'customer', 'reviewer', 'sales']) {
        const username = 'check.' + role + i
        const password = randomUUID()
        const account = { username, displayName: '合成岗位' + role + i, password }
        if (role === 'sales') {
          const res = await root('/api/sales', { op: 'create', ...account })
          assert.equal(res.statusCode, 200)
          const assign = { op: 'assign', id: leads[i].id, owner: res.json().id, revision: 1 }
          assert.equal((await root('/api/sales', assign)).statusCode, 200)
        } else {
          const id = await enroll(ctx, { ...account, role: role === 'admin' ? 'operator' : role })
          if (role === 'admin') delegate(ctx, { id, enabled: true })
        }
        const get = await signIn(username, password)
        const own = (await get('/api/session')).json().projects
        const other = '/api/projects/' + ids[1 - i]
        assert.equal((await get(other)).statusCode, 404)
        assert.equal((await get('/api/spending')).statusCode, 403)
        const board = await get('/api/sales')
        if (role === 'sales') {
          assert.equal(own.length, 0)
          assert.equal(board.statusCode, 200)
          assert.deepEqual(
            board.json().leads.map((v: { id: string }) => v.id),
            [leads[i].id],
          )
          assert.ok(!board.body.includes('1390000000' + i))
        } else {
          assert.equal(own.length, 1)
          assert.equal(own[0].id, pid)
          assert.equal(own[0].role, role)
          assert.equal(board.statusCode, 403)
        }
      }
    }
    assert.equal(db.count('SELECT count(*) n FROM users'), 11)
    assert.equal(db.count('SELECT count(*) n FROM costs'), 0)
    assert.equal(db.count('SELECT count(*) n FROM public_costs'), 0)
  } finally {
    await api.close()
    db.close()
    process.env = env
  }
})
