import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Store, day, sha } from '../server/db'
import { insertUser, access } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { buildApp } from '../server/app'
import { submitLead, pruneSales } from '../server/sales'
import { backupDatabase, restoreDatabase } from '../scripts/backup'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { addQuestion } from '../server/services/questions'
import { saveShare } from '../server/services/reports'
import { startRound } from '../server/services/rounds'
import { q11 } from './helpers'
import {
  assertEntitlement,
  cancelBillingOrder,
  confirmBillingOrder,
  createBillingOrder,
  getMembershipState,
} from '../server/services/membership'

test('核销引用不可重复，退款缩短续费周期且不会提升权益，款项须有依据', () => {
  const db = new Store('live', ':memory:')
  try {
    const admin = insertUser(db, 'manager', '管理', null, true)
    const pid = createProject(db, admin, { name: '锁云（合成）' })
    const ctx = access(db, admin, pid)
    const order = () => createBillingOrder(ctx, { tier: 'standard', amountFen: 30000, months: 1 })
    const id = order()
    const second = order()
    assert.throws(() => confirmBillingOrder(ctx, { id, contractRef: 'TEST-A', amountFen: 0 }))
    confirmBillingOrder(ctx, { id, contractRef: 'TEST-A' })
    const first = getMembershipState(ctx).membership
    assert.throws(() => confirmBillingOrder(ctx, { id: second, contractRef: 'TEST-A' }), /凭证/)
    confirmBillingOrder(ctx, { id: second, contractRef: 'TEST-B' })
    assert.equal(getMembershipState(ctx).membership.expiresAt, first.expiresAt! + 30 * day)
    cancelBillingOrder(ctx, { id: second, reason: '合成退款测试' })
    assert.equal(getMembershipState(ctx).membership.expiresAt, first.expiresAt)
    cancelBillingOrder(ctx, { id, reason: '合成退款测试' })
    assert.equal(getMembershipState(ctx).membership.status, 'suspended')
  } finally {
    db.close()
  }
})

test('访客咨询转建档、开单去重、核销、合同权益与跨企业隔离', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'geo-entitlements-'))
  const source = join(folder, 'original.sqlite')
  const copy = join(folder, 'snapshot.sqlite')
  const target = join(folder, 'live.sqlite')
  const db = new Store('live', source)
  const app = await buildApp(db)
  const prior = process.env.GEO_LEAD_KEY
  process.env.GEO_LEAD_KEY = sha(randomUUID())
  t.after(async () => {
    await app.close()
    db.close()
    rmSync(folder, { recursive: true, force: true })
    if (prior === undefined) delete process.env.GEO_LEAD_KEY
    else process.env.GEO_LEAD_KEY = prior
  })
  const admin = insertUser(db, 'trial.manager', '合成管理员', null, true)
  const guest = insertUser(db, 'trial.client', '合成客户', null)
  const token = (user: string) => {
    const session = 'live.' + randomUUID()
    db.run('INSERT INTO sessions VALUES(?,?,?)', sha(session), user, Date.now() + day)
    return session
  }
  const adminToken = token(admin.id)
  const clientToken = token(guest.id)
  const call = (session: string, pid: string, data?: Record<string, unknown>) =>
    app.inject({
      method: data ? 'POST' : 'GET',
      url: '/api/entitlements?pid=' + pid,
      cookies: { geo_session: session },
      headers: { 'x-geo-request': '1', 'content-type': 'application/json' },
      payload: data,
    })
  const lead = submitLead(db, {
    company: '木棉科技（合成）',
    contact: '13900000001',
    taskId: randomUUID(),
    visitorHash: sha(randomUUID()),
    consent: true,
  })
  const data = {
    op: 'convert',
    lead: lead.id,
    tier: 'standard',
    months: 1,
    amountFen: 50000,
    confirmed: true,
  }
  assert.equal((await call(clientToken, '', data)).statusCode, 403)
  const response = await call(adminToken, '', data)
  assert.equal(response.statusCode, 200)
  const { pid, order } = response.json()
  assert.equal((await call(adminToken, '', data)).json().order, order)
  for (const other of [{ tier: 'flagship' }, { months: 3 }, { amountFen: 50100 }]) {
    assert.equal((await call(adminToken, '', { ...data, ...other })).statusCode, 409)
  }
  assert.equal(db.count('SELECT count(*) n FROM billing_orders'), 1)
  assert.equal((await call(clientToken, pid)).statusCode, 404)
  db.run("INSERT INTO members VALUES(?,?,'customer')", pid, guest.id)
  const ctx = access(db, admin, pid)
  assert.throws(() => assertEntitlement(ctx, 'questions', 1), /未核准/)
  const grant = {
    op: 'grant',
    confirmed: true,
    revision: 0,
    detections: 2,
    generations: 1,
    downloads: false,
    models: ['doubao'],
  }
  assert.equal((await call(adminToken, pid, grant)).statusCode, 409)
  const operator = insertUser(db, 'operator', '合成运营', null)
  db.run("INSERT INTO members VALUES(?,?,'operator')", pid, operator.id)
  const ops = access(db, operator, pid)
  assert.throws(() => confirmBillingOrder(ops, { id: order, contractRef: 'TEST-DENIED' }), /仅平台管理员/)
  assert.throws(() => cancelBillingOrder(ops, { id: order }), /仅平台管理员/)
  confirmBillingOrder(ctx, { id: order, contractRef: 'TEST-COMMERCIAL' })
  assert.equal((await call(clientToken, pid, grant)).statusCode, 403)
  assert.equal((await call(adminToken, pid, grant)).statusCode, 200)
  assert.equal((await call(adminToken, pid, grant)).statusCode, 409)
  assert.equal((await call(clientToken, pid)).json().policy.detections, 2)
  assert.throws(() => assertEntitlement(ctx, 'download'))
  assert.throws(() => saveShare(ctx, { report: 'restricted', days: 2 }), /下载/)
  assert.throws(() => assertEntitlement(ctx, 'questions', 51))
  assertEntitlement(ctx, 'questions', 50)
  assertEntitlement(ctx, 'generation')
  addQuestion(ctx, q11)
  const rid = startRound(ctx, { entry: 'api', scope: 'explore', qids: [q11.qid] })
  const cell = (platform: string) =>
    db.one<{ id: string }>('SELECT id FROM cells WHERE rid=? AND pid=? AND platform=?', rid, pid, platform)
      .id
  assertEntitlement(ctx, 'detection', cell('doubao'))
  assert.throws(() => assertEntitlement(ctx, 'detection', cell('qwen')), /检测平台/)
  const now = Date.now()
  db.run(
    `INSERT INTO jobs(id,pid,agent,kind,jobKey,uid,payload,status,due,created,updated)
      VALUES('j1',?,'C','generation','request-1',?,'{}','uncertain',?,?,?)`,
    pid,
    admin.id,
    now,
    now,
    now,
  )
  db.run("INSERT INTO costs VALUES('k1',?,?,'j1',1,?,'reserved')", pid, admin.id, now)
  assert.throws(() => assertEntitlement(ctx, 'generation'), /额度/)
  db.run('UPDATE sales_leads SET expires=? WHERE id=?', now - 1, lead.id)
  pruneSales(db)
  assert.equal(db.count('SELECT count(*) n FROM sales_leads'), 0)
  assert.equal(
    db.count('SELECT count(*) n FROM sales_conversions WHERE lead IS NULL AND order_id=?', order),
    1,
  )
  await backupDatabase(source, copy)
  await restoreDatabase(copy, target)
  const restored = new Store('live', target)
  try {
    assert.equal(restored.count('SELECT count(*) n FROM sales_leads'), 0)
    assert.equal(
      restored.count("SELECT count(*) n FROM billing_orders WHERE status='paid' AND id=?", order),
      1,
    )
    assert.equal(restored.count('SELECT count(*) n FROM service_grants WHERE pid=?', pid), 1)
    assert.equal(restored.count('SELECT count(*) n FROM sessions'), 0)
    const restoredContext = access(restored, admin, pid)
    assert.throws(() => assertEntitlement(restoredContext, 'generation'), /额度/)
    cancelBillingOrder(restoredContext, { id: order, reason: '恢复演练' })
    assert.throws(() => assertEntitlement(restoredContext, 'questions', 1), /暂停/)
  } finally {
    restored.close()
  }
  const renewal = createBillingOrder(ctx, { tier: 'standard', months: 1, amountFen: 50000 })
  confirmBillingOrder(ctx, { id: renewal, contractRef: 'TEST-ROLLBACK' })
  cancelBillingOrder(ctx, { id: renewal, reason: '恢复原服务周期' })
  assert.equal((await call(clientToken, pid)).json().selected.current, false)
  assert.throws(() => assertEntitlement(ctx, 'questions', 1), /重新核准/)
  assert.equal((await call(adminToken, pid, { ...grant, revision: 1 })).statusCode, 200)
  assert.equal((await call(clientToken, pid)).json().selected.current, true)
  assertEntitlement(ctx, 'questions', 1)
  db.run('UPDATE project_memberships SET expires_at=? WHERE pid=?', now - 1, pid)
  assert.throws(() => assertEntitlement(ctx, 'questions', 1), /到期/)
})

test('正式合同模式限制对公操作，兼容项目和独立演示仍沿用原运营流程', () => {
  const previous = process.env.GEO_REQUIRE_ENTITLEMENTS
  try {
    for (const realm of ['live', 'demo'] as const) {
      const db = new Store(realm, ':memory:')
      try {
        const director = insertUser(db, 'director', '合成管理员', null, true)
        const agent = insertUser(db, 'agent', '合成运营', null)
        const pid = createProject(db, director, { name: '合成服务企业' })
        db.run("INSERT INTO members VALUES(?,?,'operator')", pid, agent.id)
        const ops = access(db, agent, pid)
        const admin = access(db, director, pid)
        const id = createBillingOrder(ops, { tier: 'standard', amountFen: 100 })
        const receipt = { id, contractRef: 'TEST-SCOPE' }
        process.env.GEO_REQUIRE_ENTITLEMENTS = 'true'
        if (realm === 'live') {
          assert.throws(() => confirmBillingOrder(ops, receipt), /仅平台管理员/)
          assert.throws(() => cancelBillingOrder(ops, { id }), /仅平台管理员/)
          assert.equal(getMembershipState(admin).orders[0].status, 'pending_payment')
          confirmBillingOrder(admin, receipt)
          assert.throws(() => cancelBillingOrder(ops, { id }), /仅平台管理员/)
          assert.equal(getMembershipState(admin).orders[0].status, 'paid')
          cancelBillingOrder(admin, { id })
          assert.equal(getMembershipState(admin).orders[0].status, 'refunded')
          process.env.GEO_REQUIRE_ENTITLEMENTS = 'false'
        }
        const legacy = createBillingOrder(ops, { tier: 'standard', amountFen: 100 })
        assert.equal(confirmBillingOrder(ops, { id: legacy, contractRef: 'TEST-LEGACY' }), legacy)
        assert.equal(cancelBillingOrder(ops, { id: legacy }), legacy)
      } finally {
        db.close()
      }
    }
  } finally {
    if (previous === undefined) delete process.env.GEO_REQUIRE_ENTITLEMENTS
    else process.env.GEO_REQUIRE_ENTITLEMENTS = previous
  }
})
