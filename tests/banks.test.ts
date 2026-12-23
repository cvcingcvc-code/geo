import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, demand, q11 } from './helpers'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard, seal } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { platforms } from '../shared/coverage'
import { exportData } from '../server/services/reports'
const good = { body: '晴桥提供相应内容。', network: '演示检索有过程和记录', fresh: true, complete: true }
function sample(n = 1) {
  const s = setup()
  const op = s.operator
  for (let i = 1; i <= n; i++) {
    const qid = 'T' + i
    addQuestion(op, { qid, text: '第' + i + '种采购场景如何核对交付？' })
    transition(op, {
      qid,
      action: 'link',
      demand: material(op, { ...demand, content: '采购场景 ' + i + ' 的咨询', locator: '合成样本 ' + i }),
    })
    transition(op, { qid, action: 'approve', reason: '独立授权的采购需求' })
    transition(s.client, { qid, action: 'confirm' })
  }
  return { ...s, view: (id?: string) => dashboard(op, 'demo', id) }
}
test('合同 150 只签 127，冻结完整词单，补题后旧题库与旧报告仍可回看', () => {
  const { db, operator, reviewer, client, view } = sample(127)
  assert.throws(() => startRound(operator, { entry: 'demo', qids: ['T1'] }))
  const rid = startRound(operator, { entry: 'demo', serviceBefore: true })
  const report = view(rid)
  assert.deepEqual(
    [report.summary.total, report.summary.gap, report.summary.PENDING, report.summary.planned],
    [127, 23, 127, 508],
  )
  assert.equal(report.rows.length, 127)
  const r = report.rows[0]
  record(operator, { ...good, cell: r.meta.doubao.id })
  assert.equal(view(rid).rows[0].baseline, 'FOUND')
  seal(reviewer, { rid })
  assert.throws(() => seal(reviewer, { rid }))
  assert.throws(() => startRound(operator, { entry: 'demo', serviceBefore: true }))
  addQuestion(operator, q11)
  transition(operator, { qid: q11.qid, action: 'link', demand: material(operator, demand) })
  transition(operator, { qid: q11.qid, action: 'approve', reason: '与先前采购场景独立' })
  transition(client, { qid: q11.qid, action: 'confirm' })
  const next = startRound(operator, { entry: 'demo' })
  const current = view(next)
  assert.equal(current.summary.total, 128)
  assert.equal(current.round?.version, 2)
  assert.equal(current.rows.at(-1)!.baseline, null)
  assert.equal(current.rows[0].baseline, 'FOUND')
  assert.equal(view().round?.id, rid)
  assert.equal(view().summary.total, 127)
  assert.equal(exportData(client, rid, {}).rows.length, 127)
  assert.equal(exportData(client, next, { baseline: 'yes' }).rows.length, 1)
  db.close()
})
test('已在服务期内的首轮不冒充服务前基线，探索不进入正式报告，三次记录不择优', () => {
  const { operator, reviewer, db, view } = sample()
  addQuestion(operator, q11)
  const explore = startRound(operator, { entry: 'demo', scope: 'explore', qids: ['Q011'] })
  record(operator, { ...good, cell: view(explore).rows[0].meta.doubao.id })
  seal(reviewer, { rid: explore })
  assert.equal(view().round, null)
  assert.equal(view(explore).summary.FOUND, 1)
  const ids: string[] = []
  for (let i = 0; i < 3; i++) {
    const rid = startRound(operator, { entry: 'demo', serviceBefore: false })
    ids.push(rid)
    const row = view(rid).rows[0]
    for (const p of platforms)
      if (i !== 1 || p !== 'yuanbao')
        record(operator, { ...good, cell: row.meta[p].id, body: i === 0 ? good.body : '未提及相关资料。' })
    seal(reviewer, { rid })
  }
  const final = view()
  assert.equal(final.summary.FOUND, 0)
  assert.equal(final.summary.NOT_FOUND, 1)
  assert.equal(final.summary.net, null)
  const row = final.rows[0]
  assert.equal(row.baseline, null)
  assert.deepEqual(
    row.history.map((x) => x.id),
    [ids[1], ids[0]],
  )
  assert.equal(row.history[0].cells!.yuanbao, 'UNKNOWN')
  assert.equal(row.history[1].cells!.yuanbao, 'HIT')
  db.close()
})
