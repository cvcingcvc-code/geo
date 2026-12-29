import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../server/db'
import { access, insertUser } from '../server/auth'
import { createProject, project, saveProject } from '../server/services/enterprise'
import { submitLead, updateLeadStatus } from '../server/services/diagnosis-hub'
import { createBillingOrder, getMembershipState } from '../server/services/membership'

test('正式权益模式禁止旧咨询写入，更新公开资料不覆盖存量联系人，普通运营看不到合同备注', () => {
  const db = new Store('live', ':memory:')
  const env = { ...process.env }
  try {
    process.env.GEO_REQUIRE_ENTITLEMENTS = 'false'
    const owner = insertUser(db, 'finance1', '合成管理员', null, true)
    const staff = insertUser(db, 'operator1', '合成运营', null)
    const pid = createProject(db, owner, { name: '合成企业', contact: '历史联系人', contract: '历史合同' })
    db.run("INSERT INTO members VALUES(?,?,'operator')", pid, staff.id)
    const ctx = access(db, staff, pid)
    process.env.GEO_REQUIRE_ENTITLEMENTS = 'true'
    assert.equal(project(ctx).contact, '')
    assert.equal(project(ctx).contract, '')
    assert.throws(() => submitLead(ctx, {}), /旧咨询/)
    assert.throws(() => updateLeadStatus(ctx, {}), /旧咨询/)
    assert.throws(() => saveProject(ctx, { name: '合成企业', contact: '新联系人' }), /咨询与合同/)
    saveProject(ctx, { name: '合成企业', brand: '合成企业' })
    const stored = db.one<{ profile: string }>('SELECT profile FROM projects WHERE id=?', pid)
    assert.equal(JSON.parse(stored.profile).contact, '历史联系人')
    assert.equal(JSON.parse(stored.profile).contract, '历史合同')
    const manager = access(db, owner, pid)
    createBillingOrder(manager, { tier: 'standard', note: '仅限核账' })
    assert.equal(getMembershipState(ctx).orders[0].note, '')
    assert.equal(getMembershipState(manager).orders[0].note, '仅限核账')
  } finally {
    process.env = env
    db.close()
  }
})
