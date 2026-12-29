import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../server/db'
import { insertUser } from '../server/auth'
import { paidOpen, reconcilePublic, reservePublic } from '../server/spending'

test('RC01 访客在途预占不能提前核账，恢复待核后只能结算一次', () => {
  const db = new Store('live', ':memory:')
  const admin = insertUser(db, 'finance', '合成核账员', null, true)
  try {
    db.transaction(() => reservePublic(db, 'test-flight', 10))
    db.run("INSERT INTO quick_attempts VALUES('test-flight','sample',?,10,'reserved')", Date.now())
    assert.throws(() => reconcilePublic(db, admin, 'test-flight', 0), /执行中|尚未结束/)
    assert.equal(db.count('SELECT count(*) n FROM public_costs WHERE settled IS NULL'), 1)
    db.run("UPDATE quick_attempts SET status='uncertain' WHERE id='test-flight'")
    reconcilePublic(db, admin, 'test-flight', 11)
    assert.equal(paidOpen(db), false)
    assert.throws(() => reconcilePublic(db, admin, 'test-flight', 0))
  } finally {
    db.close()
  }
})

test('RC02 暂停开关配置错误时不得放开付费', () => {
  const db = new Store('live', ':memory:')
  const env = { ...process.env }
  try {
    for (const value of ['TRUE', '1', 'off', '', 'true ', '错误配置']) {
      process.env.PAUSE_PAID = value
      assert.equal(paidOpen(db), false)
    }
    process.env.PAUSE_PAID = 'false'
    assert.equal(paidOpen(db), true)
  } finally {
    process.env = env
    db.close()
  }
})
