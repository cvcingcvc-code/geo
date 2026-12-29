import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Store } from '../server/db'
import { insertUser, access } from '../server/auth'
import { createWithPlan } from '../server/intake-plan'
import { dispatch } from '../server/commands'

test('丢失建档或订单响应后重交不重复写，复用相同编号更改内容也不返回虚假成功', () => {
  const db = new Store('live', ':memory:')
  try {
    const admin = insertUser(db, 'alpha', '合成甲', null, true)
    const second = insertUser(db, 'beta', '合成乙', null, true)
    const form = { name: '合成自动化工厂', requestId: randomUUID() }
    const pid = createWithPlan(db, admin, form)
    assert.equal(createWithPlan(db, admin, form), pid)
    assert.throws(() => createWithPlan(db, admin, { ...form, name: '另一家合成工厂' }), /变化/)
    assert.equal(db.count('SELECT count(*) n FROM projects'), 1)
    assert.notEqual(createWithPlan(db, second, { ...form, name: '另一家合成工厂' }), pid)
    const ctx = access(db, admin, pid)
    const order = {
      action: '创建会员订单',
      data: { tier: 'standard', amountFen: 25000 },
      request: randomUUID(),
    }
    const response = dispatch(ctx, order)
    assert.deepEqual(dispatch(ctx, order), response)
    assert.throws(() => dispatch(ctx, { ...order, data: { ...order.data, amountFen: 26000 } }), /变化/)
    assert.equal(db.count('SELECT count(*) n FROM billing_orders'), 1)
  } finally {
    db.close()
  }
})
