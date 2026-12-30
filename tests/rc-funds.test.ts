import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../server/db'
import { createProject, project } from '../server/services/enterprise'
import { confirmBillingOrder, createBillingOrder, cancelBillingOrder } from '../server/services/membership'
import { access, insertUser } from '../server/auth'
import {
  paidOpen,
  pauseSpending,
  reconcilePublic,
  reservePublic,
  spendingSummary,
} from '../server/spending'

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

test('RC03 异常商业配置仍隐藏旧资料，RC04 正式项目跨企业复用收款凭证被拒', () => {
  const db = new Store('live', ':memory:')
  const env = { ...process.env }
  try {
    const admin = insertUser(db, 'finance', '合成财务', null, true)
    process.env.GEO_REQUIRE_ENTITLEMENTS = 'false'
    const a = access(db, admin, createProject(db, admin, { name: '星河合成甲', contact: '历史联系人' }))
    const b = access(db, admin, createProject(db, admin, { name: '星河合成乙' }))
    process.env.GEO_REQUIRE_ENTITLEMENTS = 'TRUE'
    assert.equal(project(a).contact, '')
    process.env.GEO_REQUIRE_ENTITLEMENTS = 'true'
    const terms = { tier: 'standard', amountFen: 5000 }
    const id = createBillingOrder(a, terms)
    const other = createBillingOrder(b, terms)
    confirmBillingOrder(a, { id, contractRef: 'RC-SYNTH-01' })
    const duplicate = () => confirmBillingOrder(b, { id: other, contractRef: 'rc-synth-01' })
    assert.throws(duplicate, /凭证/)
    cancelBillingOrder(a, { id })
    assert.throws(duplicate, /凭证/)
    confirmBillingOrder(b, { id: other, contractRef: 'RC-SYNTH-02' })
  } finally {
    process.env = env
    db.close()
  }
})

test('预占核算日与入账日按同一时刻，跨北京时间零点不挤占次日额度', () => {
  const db = new Store('live', ':memory:')
  try {
    const before = Date.parse('2026-12-29T23:59:59.999+08:00')
    db.transaction(() => reservePublic(db, 'midnight', 20, before))
    assert.equal(db.count("SELECT created n FROM public_costs WHERE call='midnight'"), before)
  } finally {
    db.close()
  }
})

test('服务端强制暂停期间不能提前解除后台暂停，配置恢复仍需独立确认', () => {
  const db = new Store('live', ':memory:')
  const env = { ...process.env }
  try {
    const admin = insertUser(db, 'guard', '合成复核人', null, true)
    pauseSpending(db, admin, true)
    process.env.PAUSE_PAID = 'true'
    assert.equal(spendingSummary(db).canResume, false)
    assert.throws(() => pauseSpending(db, admin, false), /无法恢复/)
    process.env.PAUSE_PAID = 'false'
    assert.equal(paidOpen(db), false)
    assert.equal(spendingSummary(db).canResume, true)
    pauseSpending(db, admin, false)
    assert.equal(paidOpen(db), true)
  } finally {
    process.env = env
    db.close()
  }
})
