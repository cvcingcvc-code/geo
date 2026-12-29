import test from 'node:test'
import assert from 'node:assert/strict'
import { access, delegate, insertUser, memberList, revoke, enroll } from '../server/auth'
import { Store } from '../server/db'
import { createProject } from '../server/services/enterprise'
import { settle, saveLimits } from '../server/agents/queue'
import { saveRule } from '../server/services/rules'
import { pauseSpending } from '../server/spending'

test('企业管理员仅本项目有效，不能再授权或接管其他企业与全站预算', async () => {
  const db = new Store('live', ':memory:')
  try {
    const owner = insertUser(db, 'owner1', '平台管理员', null, true)
    const staff = insertUser(db, 'staff1', '运营一', null)
    const a = createProject(db, owner, { name: '演练甲' })
    const b = createProject(db, owner, { name: '演练乙' })
    const ctx = access(db, owner, a)
    db.run("INSERT INTO members VALUES(?,?,'operator')", a, staff.id)
    assert.throws(() => delegate(access(db, owner, b), { id: staff.id, enabled: true }))
    delegate(ctx, { id: staff.id, enabled: true })
    const manager = access(db, staff, a)
    assert.equal(manager.role, 'admin')
    assert.equal(memberList(manager)[0].role, 'admin')
    assert.throws(() => access(db, staff, b))
    assert.throws(() => delegate(manager, { id: staff.id, enabled: false }))
    assert.throws(() => pauseSpending(db, staff, true))
    assert.throws(() => settle(manager, {}), /平台管理员/)
    assert.throws(() => saveLimits(manager, {}), /平台管理员/)
    assert.throws(() => saveRule(manager, {}), /平台管理员/)
    assert.throws(() => revoke(manager, { id: staff.id }))
    await assert.rejects(enroll(manager, { mode: 'existing', username: 'staff1', role: 'customer' }))
    delegate(ctx, { id: staff.id, enabled: false })
    assert.equal(access(db, staff, a).role, 'operator')
    delegate(ctx, { id: staff.id, enabled: true })
    revoke(ctx, { id: staff.id })
    assert.equal(db.count('SELECT count(*) n FROM project_admins'), 0)
    assert.throws(() => access(db, staff, a))
  } finally {
    db.close()
  }
})
