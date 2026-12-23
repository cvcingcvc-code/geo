import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../server/db'
import { createAccount, login, sessionUser, logout, demoAccounts, access, projects } from '../server/auth'
import { createProject, saveProject, project } from '../server/services/enterprise'

test('正式客户仅访问被分配的企业；演示登录不能跨库', async () => {
  const db = new Store('live', ':memory:'),
    demo = new Store('demo', ':memory:')
  const admin = await createAccount(db, 'root.example', '管理员', 'a-long-test-only-secret', true)
  const client = await createAccount(db, 'buyer', '买方', 'a-long-test-only-secret', false)
  const a = createProject(db, admin, { name: '测试甲', target: 127 }),
    b = createProject(db, admin, { name: '测试乙' })
  db.run('INSERT INTO members VALUES (?,?,?)', a, client.id, 'customer')
  assert.deepEqual(
    projects(db, client).map((x) => x.id),
    [a],
  )
  assert.equal(project(access(db, client, a)).target, 127)
  assert.throws(() => access(db, client, b))
  assert.throws(() => saveProject(access(db, client, a), { name: '不允许更名' }))
  assert.throws(() => createProject(db, client, { name: '虚构公司' }))
  assert.throws(() => demoAccounts(db))
  demoAccounts(demo)
  const session = await login(db, { username: 'buyer', password: 'a-long-test-only-secret' })
  assert.equal(sessionUser(db, session)?.id, client.id)
  assert.equal(sessionUser(demo, session), undefined)
  logout(db, session)
  assert.equal(sessionUser(db, session), undefined)
  await assert.rejects(login(db, { username: 'buyer', password: 'bad' }))
  await assert.rejects(login(db, { role: 'admin' }))
  db.close()
  demo.close()
})

test('管理员按明确账号授权第二企业，客户自行改密会终止所有旧会话', async () => {
  const { changePassword, enroll, revoke } = await import('../server/auth')
  const db = new Store('live', ':memory:')
  const first = 'temp-password-for-first-login',
    next = 'next-synthetic-password'
  const admin = await createAccount(db, 'office', '企业管理员', first, true)
  const one = createProject(db, admin, { name: '合成企业一' }),
    two = createProject(db, admin, { name: '合成企业二' })
  const customer = await createAccount(db, 'buyer', '合成采购人', first)
  db.run('INSERT INTO members VALUES(?,?,?)', one, customer.id, 'customer')
  const a = access(db, admin, two)
  const grant = { mode: 'existing', username: 'buyer', role: 'customer' }
  await assert.rejects(enroll(access(db, customer, one), grant))
  await assert.rejects(enroll(a, { ...grant, username: 'office' }))
  await assert.rejects(enroll(a, { ...grant, username: 'missing' }))
  const id = await enroll(a, grant)
  assert.equal(id, customer.id)
  assert.equal(projects(db, customer).length, 2)
  await assert.rejects(enroll(a, { ...grant, role: 'reviewer' }))
  const tokenA = await login(db, { username: 'buyer', password: first })
  const tokenB = await login(db, { username: 'buyer', password: first })
  await assert.rejects(changePassword(db, customer, { current: 'incorrect', password: next }))
  await assert.rejects(changePassword(db, customer, { current: first, password: first }))
  assert.equal(sessionUser(db, tokenA)?.id, id)
  await changePassword(db, customer, { current: first, password: next })
  assert.equal(sessionUser(db, tokenA), undefined)
  assert.equal(sessionUser(db, tokenB), undefined)
  await assert.rejects(login(db, { username: 'buyer', password: first }))
  const active = await login(db, { username: 'buyer', password: next })
  revoke(a, { id })
  assert.equal(sessionUser(db, active), undefined)
  assert.throws(() => access(db, customer, two))
  assert.equal(access(db, customer, one).role, 'customer')
  assert.ok(!JSON.stringify(db.all('SELECT * FROM audit')).includes(next))
  db.close()
})

test('企业合同日期可留空，填写时必须是有效日期且先后有序', () => {
  const db = new Store('demo', ':memory:')
  const admin = demoAccounts(db).admin
  const pid = createProject(db, admin, { name: '企业时间校验示例' })
  const ctx = access(db, admin, pid)
  for (const pair of [
    { start: '2027-02-29' },
    { end: '2027-04-31' },
    { start: '2027-02-15T00:00:00Z' },
    { start: '2027-02-15', end: '2027-02-01' },
  ])
    assert.throws(() => saveProject(ctx, { name: '企业时间校验示例', ...pair }))
  saveProject(ctx, { name: '企业时间校验示例', start: '2028-02-29', end: '2028-03-31' })
  assert.equal(project(ctx).start, '2028-02-29')
  db.close()
})
