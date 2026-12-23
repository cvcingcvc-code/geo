import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, demand, q11 } from './helpers'
import { addQuestion, transition, questions, counts } from '../server/services/questions'
import { material } from '../server/services/research'
import { startRound, seal, dashboard } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { workspace } from '../server/commands'
import { proposeRenewal, resolveRenewal, renewals } from '../server/services/renewal'

test('合同范围有据变更须经客户逐题签字，保留旧题、入口与历史报告', () => {
  const { operator: c, client, reviewer, db, other } = setup()
  db.run('UPDATE projects SET target=1 WHERE id=?', c.pid)
  for (const q of [q11, { qid: 'N012', text: '采购方如何核对复测记录？' }]) {
    addQuestion(c, q)
    const m = material(c, { ...demand, content: q.text, locator: '合成询盘 ' + q.qid })
    transition(c, { action: 'link', demand: m, qid: q.qid })
    transition(c, { action: 'approve', reason: '核对实际业务差异', qid: q.qid })
  }
  transition(client, { action: 'confirm', qid: q11.qid })
  assert.throws(() => transition(client, { action: 'confirm', qid: 'N012' }))
  const r = startRound(c, { entry: 'demo', serviceBefore: true })
  const cell = dashboard(c, 'demo', r).rows[0].meta.doubao.id
  record(c, { body: '晴桥有说明。', network: '演示模拟检索记录', fresh: true, complete: true, cell })
  const contract = material(c, {
    ...demand,
    kind: 'supply',
    category: '企业文件',
    content: '下一合同期改做复测交付。',
    locator: '合成变更单 001',
  })
  const request = {
    original: 'Q011',
    replacement: 'N012',
    contract,
    reason: '下一期合同新增复测交付，结束报价咨询',
  }
  assert.throws(() => proposeRenewal(c, request))
  seal(reviewer, { rid: r })
  assert.throws(() =>
    proposeRenewal(c, {
      ...request,
      contract: material(other, { ...demand, kind: 'supply', category: '企业文件' }),
    }),
  )
  assert.throws(() => proposeRenewal(client, request))
  const first = proposeRenewal(c, request)
  assert.throws(() => proposeRenewal(c, request))
  assert.throws(() => resolveRenewal(c, { id: first, action: 'accept', reply: '擅自更改' }))
  assert.throws(() => transition(client, { qid: 'N012', action: 'return', reason: '仍在审批' }))
  assert.equal(dashboard(c, 'demo').rows[0].qid, 'Q011')
  resolveRenewal(client, { id: first, action: 'reject', reply: '换题依据需复核' })
  const next = proposeRenewal(c, request)
  resolveRenewal(client, { id: next, action: 'accept', reply: '已核实新合同和新问题，保留原报告' })
  assert.throws(() => resolveRenewal(client, { id: next, action: 'accept', reply: '重复签认' }))
  assert.throws(() => transition(client, { action: 'confirm', qid: q11.qid }))
  assert.equal(renewals(c).length, 2)
  assert.equal(renewals(other).length, 0)
  assert.equal(questions(c).find((x) => x.qid === 'Q011')?.status, 'retired')
  assert.equal(counts(questions(c)).confirmed, 1)
  assert.deepEqual(workspace(client, {}).consents, ['N012'])
  const r2 = startRound(c, { entry: 'demo' })
  const current = dashboard(client, 'demo', r2)
  assert.equal(current.round!.version, 2)
  assert.equal(current.rows[0].qid, 'N012')
  assert.equal(current.summary.PENDING, 1)
  assert.equal(current.rows[0].baseline, null)
  assert.equal(current.summary.comparable, 0)
  assert.equal(dashboard(client, 'demo', r).summary.FOUND, 1)
  assert.deepEqual(
    dashboard(client, 'demo', r).rows.map((x) => x.qid),
    ['Q011'],
  )
  db.close()
})
