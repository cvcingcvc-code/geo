import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Store, day, sha } from '../server/db'
import { access, insertUser } from '../server/auth'
import { buildApp } from '../server/app'
import { createProject } from '../server/services/enterprise'
import { cancelBillingOrder, confirmBillingOrder, createBillingOrder } from '../server/services/membership'

test('多次收款、到期均须单独核实，退款或新服务期不继承过期结论', async (t) => {
  const db = new Store('live', ':memory:')
  const app = await buildApp(db)
  t.after(async () => {
    await app.close()
    db.close()
  })
  const admin = insertUser(db, 'office', '合成管理员', null, true)
  const seller = insertUser(db, 'agent', '合成销售', null)
  db.run('INSERT INTO sales_seats(uid,created) VALUES(?,?)', seller.id, Date.now())
  const pid = createProject(db, admin, { name: '山泉企业（合成）' })
  const ctx = access(db, admin, pid)
  const call = (payload?: Record<string, unknown>, uid = admin.id) => {
    const token = 'live.' + randomUUID()
    db.run('INSERT INTO sessions VALUES(?,?,?)', sha(token), uid, Date.now() + day)
    return app.inject({
      method: payload ? 'POST' : 'GET',
      url: '/api/sales',
      payload,
      headers: { 'content-type': 'application/json', 'x-geo-request': '1' },
      cookies: { geo_session: token },
    })
  }
  const read = async () => (await call()).json().overview.outcomes
  const pay = (contractRef: string) => {
    const id = createBillingOrder(ctx, { tier: 'standard', months: 1, amountFen: 1000 })
    confirmBillingOrder(ctx, { id, contractRef })
    return id
  }
  assert.equal((await read()).lost, null)
  const first = pay('TEST-1')
  assert.equal((await read()).total, 0)
  const second = pay('TEST-2')
  const pending = await read()
  assert.equal(pending.renewed, null)
  assert.equal(pending.orderCheck, 1)
  const review = { ...pending.rows[0], op: 'decide', decision: '续费', confirmed: true }
  assert.equal(review.item, second)
  assert.equal(review.basis, first)
  assert.equal((await call(undefined, seller.id)).json().overview, null)
  assert.equal((await call(review, seller.id)).statusCode, 403)
  assert.equal((await call({ ...review, confirmed: false })).statusCode, 400)
  assert.equal((await call({ ...review, pid: 'unrelated' })).statusCode, 409)
  assert.equal((await call({ ...review, decision: '流失' })).statusCode, 400)
  assert.equal((await call(review)).statusCode, 200)
  assert.equal((await call(review)).statusCode, 409)
  assert.equal((await read()).renewed, 1)
  cancelBillingOrder(ctx, { id: second })
  assert.equal((await read()).renewed, null)
  assert.equal((await call({ ...review, revision: 1 })).statusCode, 409)
  const now = Date.now()
  db.run('UPDATE billing_orders SET paid_at=? WHERE id=?', now - 31 * day, first)
  db.run(
    'UPDATE project_memberships SET started_at=?,expires_at=? WHERE pid=?',
    now - 31 * day,
    now - day,
    pid,
  )
  const ended = await read()
  assert.equal(ended.lost, null)
  assert.equal(ended.expiryCheck, 1)
  const expired = { ...ended.rows[0], op: 'decide', decision: '流失', confirmed: true }
  assert.equal((await call(expired)).statusCode, 200)
  assert.equal((await read()).lost, 1)
  const again = { ...expired, revision: 1, decision: '重新联系' }
  assert.equal((await call(again)).statusCode, 200)
  const recalled = await read()
  assert.equal(recalled.lost, 0)
  assert.equal(recalled.recontact, 1)
  pay('TEST-3')
  const active = await read()
  assert.equal(active.recontact, null)
  assert.equal(active.expiryCheck, 0)
  assert.equal((await call({ ...expired, revision: 2 })).statusCode, 409)
  const additional = { ...active.rows[0], op: 'decide', decision: '其他付款', confirmed: true }
  assert.equal((await call(additional)).statusCode, 200)
  assert.equal((await read()).renewed, 0)
  assert.equal(db.count('SELECT count(*) n FROM sales_reviews'), 4)
})
