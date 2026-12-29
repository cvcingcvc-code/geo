import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { day, sha, Store } from '../server/db'
import { insertUser } from '../server/auth'
import { submitLead, revokeLead, pruneSales } from '../server/sales'
import { createProject } from '../server/services/enterprise'

const key = () => randomBytes(32).toString('hex')
const sample = () => ({
  contact: '13900000001',
  taskId: randomUUID(),
  visitorHash: sha(randomUUID()),
  company: '梧桐工坊（合成）',
  consent: true,
  channel: '小红书',
})

test('公开咨询仅凭同意写入正式库，重复有回执，撤回、过期独立于模型与密钥', (t) => {
  const db = new Store('live', ':memory:')
  const demo = new Store('demo', ':memory:')
  const prior = process.env.GEO_LEAD_KEY
  t.after(() => {
    db.close()
    demo.close()
    if (prior === undefined) delete process.env.GEO_LEAD_KEY
    else process.env.GEO_LEAD_KEY = prior
  })
  const data = sample()
  delete process.env.GEO_LEAD_KEY
  assert.throws(() => submitLead(db, data), /未配置/)
  process.env.GEO_LEAD_KEY = key()
  assert.throws(() => submitLead(db, { ...data, consent: false }), /同意/)
  assert.throws(() => submitLead(demo, data))
  const a = submitLead(db, data)
  assert.deepEqual(
    db.transaction(() => submitLead(db, data)),
    a,
  )
  const b = submitLead(db, sample())
  assert.notEqual(a.id, b.id)
  assert(!JSON.stringify(db.all('SELECT * FROM sales_leads')).includes(data.contact))
  revokeLead(db, data.taskId, sha('other'))
  assert.equal(db.count('SELECT count(*) n FROM sales_leads'), 2)
  revokeLead(db, data.taskId, data.visitorHash)
  assert.equal(db.count('SELECT count(*) n FROM sales_leads'), 1)
  delete process.env.GEO_LEAD_KEY
  pruneSales(db)
  assert.equal(db.count('SELECT count(*) n FROM sales_leads'), 1)
  db.run('UPDATE sales_leads SET expires=?', Date.now() - 1)
  pruneSales(db)
  assert.equal(db.count('SELECT count(*) n FROM sales_leads'), 0)
})

test('销售只能看本人线索，管理权限、并发更新、核销、轮换与审计均由服务端控制', async (t) => {
  const db = new Store('live', ':memory:')
  const app = await buildApp(db)
  const old = process.env.GEO_LEAD_KEY
  const previous = process.env.GEO_LEAD_PREVIOUS_KEY
  t.after(async () => {
    await app.close()
    db.close()
    if (old === undefined) delete process.env.GEO_LEAD_KEY
    else process.env.GEO_LEAD_KEY = old
    if (previous === undefined) delete process.env.GEO_LEAD_PREVIOUS_KEY
    else process.env.GEO_LEAD_PREVIOUS_KEY = previous
  })
  process.env.GEO_LEAD_KEY = key()
  const admin = insertUser(db, 'manager', '合成管理员', null, true)
  const customer = insertUser(db, 'user-1', '企业客户', null)
  const login = (id: string) => {
    const token = 'live.' + randomUUID()
    db.run('INSERT INTO sessions VALUES(?,?,?)', sha(token), id, Date.now() + day)
    return token
  }
  const token = login(admin.id)
  const call = (session: string, payload?: Record<string, unknown>) =>
    app.inject({
      method: payload ? 'POST' : 'GET',
      url: '/api/sales',
      cookies: { geo_session: session },
      headers: { 'x-geo-request': '1', 'content-type': 'application/json' },
      payload,
    })
  assert.equal((await call('live.expired')).statusCode, 401)
  assert.equal((await call(login(customer.id))).statusCode, 403)
  const add = async (username: string) => {
    const res = await call(token, { op: 'create', username, displayName: username, password: randomUUID() })
    assert.equal(res.statusCode, 200)
    const id = res.json().id
    return { id, session: login(id) }
  }
  const a = await add('staff-a')
  const b = await add('staff-b')
  const receipt = sample()
  const { id } = submitLead(db, receipt)
  const duplicate = submitLead(db, sample())
  const board = (await call(token)).json()
  assert.equal(board.leads.length, 2)
  assert.equal(board.leads[0].duplicate, 1)
  assert.equal(board.overview.gross, null)
  assert.equal((await call(a.session)).json().leads.length, 0)
  const assignment = { op: 'assign', id, owner: a.id, revision: 1 }
  assert.equal((await call(a.session, assignment)).statusCode, 403)
  assert.equal((await call(token, assignment)).statusCode, 200)
  assert.equal((await call(token, assignment)).statusCode, 409)
  const result = await call(a.session)
  assert.equal(result.json().leads.length, 1)
  assert.equal(result.json().overview, null)
  assert(!result.body.includes(receipt.contact))
  const verify = async (session: string, actor: string, ids: string[]) =>
    app.inject({
      method: 'POST',
      url: '/api/sales/access',
      cookies: { geo_session: session },
      headers: { 'x-geo-request': '1', 'content-type': 'application/json' },
      payload: { actor, ids },
    })
  assert.deepEqual((await verify(a.session, a.id, [id])).json(), { allowed: true, admin: false })
  assert.deepEqual((await verify(b.session, b.id, [id])).json(), { allowed: false, admin: false })
  assert.equal((await verify(a.session, b.id, [id])).json().allowed, false)
  assert.equal((await verify(a.session, a.id, [id, duplicate.id])).json().allowed, false)
  assert.equal((await verify(a.session, a.id, Array(26).fill(id))).statusCode, 400)
  assert.equal((await verify(token, admin.id, [id, duplicate.id])).json().allowed, true)
  assert.equal((await verify(login(customer.id), customer.id, [id])).statusCode, 403)
  assert.equal((await verify('live.expired', admin.id, [id])).statusCode, 401)
  const reveal = { op: 'reveal', id, revision: 2, confirmed: true }
  assert.equal((await call(b.session, reveal)).statusCode, 404)
  assert.equal((await call(a.session, reveal)).json().phone, receipt.contact)
  const follow = { op: 'follow', id, revision: 2, stage: '已联系', note: '合成反馈' }
  assert.equal((await call(a.session, { ...follow, stage: '已成交' })).statusCode, 400)
  assert.equal((await call(a.session, follow)).statusCode, 200)
  assert(!JSON.stringify(db.all('SELECT * FROM sales_notes')).includes(follow.note))
  assert(!JSON.stringify(db.all('SELECT * FROM audit')).includes(receipt.contact))
  process.env.GEO_LEAD_PREVIOUS_KEY = process.env.GEO_LEAD_KEY
  process.env.GEO_LEAD_KEY = key()
  assert.equal((await call(token, { op: 'rotate', confirmed: true })).statusCode, 200)
  delete process.env.GEO_LEAD_PREVIOUS_KEY
  assert.equal((await call(a.session, { ...reveal, revision: 3 })).json().phone, receipt.contact)
  const pid = createProject(db, admin, { name: receipt.company })
  const other = createProject(db, admin, { name: '其他模拟企业' })
  const order = (project: string) => {
    const oid = randomUUID()
    db.run(
      `INSERT INTO billing_orders(id,pid,tier,months,amount_fen,payment_channel,status,
       contract_ref,created_by,created_at,paid_at) VALUES(?,?,'standard',1,1000,'offline_contract',
       'paid','TEST',?,?,?)`,
      oid,
      project,
      admin.id,
      Date.now(),
      Date.now(),
    )
    return oid
  }
  const link = { op: 'link', id, revision: 3, confirmed: true }
  assert.equal((await call(token, { ...link, order: order(other) })).statusCode, 400)
  const oid = order(pid)
  db.run('INSERT INTO sales_conversions VALUES(?,?,?,?,?)', oid, id, pid, admin.id, Date.now())
  const wrong = { ...link, id: duplicate.id, revision: 1, order: oid }
  assert.equal((await call(token, wrong)).statusCode, 409)
  assert.equal((await call(token, { ...link, order: oid })).statusCode, 200)
  assert.equal((await call(a.session)).json().leads[0].stage, '已成交')
  assert.equal((await call(token, { op: 'disable', owner: a.id, confirmed: true })).statusCode, 200)
  assert.equal((await call(a.session)).statusCode, 401)
  assert.equal((await call(token, { op: 'erase', id, revision: 5, confirmed: true })).statusCode, 200)
  assert.equal(db.count('SELECT count(*) n FROM sales_notes'), 0)
  assert.equal((await call(token, wrong)).statusCode, 409)
  assert.equal(db.count('SELECT count(*) n FROM billing_orders'), 2)
})
