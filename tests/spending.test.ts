import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, day } from '../server/db'
import { assistantSlot, paidOpen, reservePublic, checkCeiling, pauseSpending } from '../server/spending'
import { prune } from '../server/services/evidence'
import { insertUser } from '../server/auth'

test('全站上限、生成分账、重复预占、跨日重置、紧急暂停和恢复', () => {
  const db = new Store('live', ':memory:')
  const root = insertUser(db, 'global', '合成管理员', null, true)
  const staff = insertUser(db, 'reader', '合成员工', null)
  const old = { ...process.env }
  try {
    Object.assign(process.env, {
      SITE_DAILY_CENTS: '12',
      DETECTION_DAILY_CENTS: '10',
      GENERATION_DAILY_CENTS: '4',
    })
    db.transaction(() => reservePublic(db, 'test-a', 9))
    assert.throws(() => db.transaction(() => reservePublic(db, 'test-a', 1)))
    assert.throws(() => db.transaction(() => reservePublic(db, 'test-b', 2)))
    assert.throws(() => checkCeiling(db, 'generation', 4))
    checkCeiling(db, 'generation', 3)
    checkCeiling(db, 'detection', 10, Date.now() + day)
    assert.throws(() => checkCeiling(db, 'generation', 5, Date.now() + day))
    assert.throws(() => pauseSpending(db, staff, true))
    pauseSpending(db, root, true)
    assert.equal(paidOpen(db), false)
    assert.throws(() => db.transaction(() => reservePublic(db, 'test-c', 1)))
    pauseSpending(db, root, false)
    assert.equal(paidOpen(db), true)
    const now = Date.now()
    db.run(
      'INSERT INTO public_costs(call,cents,created) VALUES(?,?,?),(?,?,?)',
      'one',
      1,
      now,
      'two',
      1,
      now,
    )
    assert.equal(assistantSlot(db, now), false)
    assert.equal(assistantSlot(db, now + 1001), true)
    process.env.SITE_DAILY_CENTS = 'invalid'
    assert.throws(() => checkCeiling(db, 'detection', 1))
    assert.throws(() => reservePublic(db, 'outside-tx', 1))
  } finally {
    process.env = old
    db.close()
  }
})

test('关闭平台或遗失留存变量不提前擦除已授权的历史记录，到期仍会清理', () => {
  const db = new Store('live', ':memory:')
  const old = process.env.ALLOW_YUANBAO_RETENTION
  try {
    // 使用等价的最小隔离表，专测清理条件，无须平台凭据。
    db.sql.exec(`
      CREATE TEMP TABLE attempts(id TEXT, cell TEXT, expires INTEGER, purged INTEGER, proof TEXT, digest TEXT);
      CREATE TEMP TABLE cells(id TEXT, rid TEXT, platform TEXT);
      CREATE TEMP TABLE rounds(id TEXT, entry TEXT);
      INSERT INTO rounds VALUES('r','api');
      INSERT INTO cells VALUES('c','r','yuanbao');
      INSERT INTO attempts VALUES('a','c',500,NULL,'合成回答','digest');
    `)
    delete process.env.ALLOW_YUANBAO_RETENTION
    assert.equal(prune(db, 100), 0)
    process.env.ALLOW_YUANBAO_RETENTION = 'false'
    assert.equal(prune(db, 200), 0)
    assert.equal(db.count('SELECT count(*) n FROM attempts WHERE proof IS NOT NULL'), 1)
    assert.equal(prune(db, 500), 1)
    assert.equal(db.count('SELECT count(*) n FROM attempts WHERE proof IS NOT NULL'), 0)
  } finally {
    if (old === undefined) delete process.env.ALLOW_YUANBAO_RETENTION
    else process.env.ALLOW_YUANBAO_RETENTION = old
    db.close()
  }
})
