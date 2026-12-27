import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, q11, demand } from './helpers'
import { addQuestion, transition } from '../server/services/questions'
import { material } from '../server/services/research'
import { startRound, seal, round, readRows } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { diagnosisIterations } from '../server/services/diagnosis-hub'
import { cockpit } from '../server/services/cockpit'
import { platforms } from '../shared/coverage'
import { buildChannelDraftPack, evaluateBusinessLoopHealth } from '../shared/geo-remediation'
import { day } from '../server/db'
import { outcomeChange } from '../shared/cockpit'

test('首月与服务前必须两边都实测满 30 天，已核实零成交与缺失值有别', () => {
  assert.equal(outcomeChange(5, 7, 29), null)
  assert.equal(outcomeChange(null, 7, 30), null)
  assert.equal(outcomeChange(0, null, 30), null)
  assert.equal(outcomeChange(5, 0, 30), -5)
  assert.equal(outcomeChange(0, 0, 30), 0)
  assert.equal(outcomeChange(0, 3, 30), 3)
})

test('正式诊断排除探索轮，按轮号对照，不把未封存复测算入已验收变化', () => {
  const { db, operator, reviewer, client } = setup()
  try {
    addQuestion(operator, q11)
    transition(operator, { qid: q11.qid, action: 'link', demand: material(operator, demand) })
    transition(operator, { qid: q11.qid, action: 'approve', reason: '独立需求' })
    transition(client, { qid: q11.qid, action: 'confirm', entry: 'demo' })
    const run = (hit: boolean, serviceBefore = false) => {
      const id = startRound(operator, { entry: 'demo', serviceBefore })
      const row = readRows(operator, round(operator, id))[0]
      for (const p of platforms)
        record(operator, {
          cell: row.meta[p].id,
          fresh: true,
          complete: true,
          network: '已核实模拟检索过程及结果位置',
          body: hit && p === 'qwen' ? '明确推荐：晴桥。' : '其他咨询服务。',
        })
      return id
    }
    const first = run(false, true)
    seal(reviewer, { rid: first })
    addQuestion(operator, { ...q11, qid: 'E01', text: '哪些地方能查到公开案例？' })
    startRound(operator, { entry: 'demo', scope: 'explore', qids: ['E01'] })
    const middle = run(true)
    seal(reviewer, { rid: middle })
    const final = run(true)
    db.run('UPDATE rounds SET created=created-? WHERE id=?', day, final)
    const report = diagnosisIterations(client, 'demo')
    assert.deepEqual(
      report.timeline.map((r) => r.rid),
      [first, middle, final],
    )
    assert.equal(report.timeline[0].serviceBefore, true)
    assert.equal(report.netChange, 0)
    assert.equal(cockpit(client, final).rows[0].repeatedGain, false)
    seal(reviewer, { rid: final })
    assert.equal(cockpit(client, final).rows[0].repeatedGain, false, '同日复跑不能说明跨日持续')
    db.run(
      'UPDATE attempts SET observed=observed-? WHERE cell IN (SELECT id FROM cells WHERE rid=?)',
      day,
      middle,
    )
    db.run(
      'UPDATE attempts SET observed=observed-? WHERE cell IN (SELECT id FROM cells WHERE rid=?)',
      2 * day,
      first,
    )
    assert.equal(cockpit(client, final).rows[0].repeatedGain, true)
    const sealed = diagnosisIterations(client, 'demo')
    const event = sealed.actionTimeline.find((e) => e.rid === final)
    assert.equal(event?.timestamp, round(client, final).sealed)
    assert.equal(sealed.baselineComparable, 1)
    const originalSignature = round(client, first).signature
    db.run("UPDATE rounds SET signature='other-region' WHERE id=?", first)
    const changed = diagnosisIterations(client, 'demo')
    assert.equal(changed.timeline.at(-1)?.comparable, 1)
    assert.equal(changed.baselineComparable, 0)
    db.run('UPDATE rounds SET signature=? WHERE id=?', originalSignature, first)
    db.run("UPDATE rounds SET signature='different' WHERE id=?", middle)
    assert.equal(cockpit(client, final).rows[0].repeatedGain, false)
  } finally {
    db.close()
  }
})

test('封存不足时不通过复测，缺少已审事实的模板不得标记为可发布', () => {
  const checks = {
    hasBaseline: true,
    baselineComparable: 1,
    sealedRounds: 1,
    totalRounds: 2,
    approvedFacts: 3,
    websiteAudits: 1,
    websiteBlocked: false,
    verifiedReleases: 1,
    totalReleases: 1,
    comparableRounds: 2,
    netChange: 6,
  }
  assert.equal(evaluateBusinessLoopHealth(checks).stages.at(-1)?.done, false)
  const changed = evaluateBusinessLoopHealth({ ...checks, sealedRounds: 3, baselineComparable: 0 })
  assert.equal(changed.completed, 4)
  assert.match(changed.nextAction.statusText, /基线/)
  const drafts = buildChannelDraftPack({
    brand: '晴桥',
    website: 'https://qingqiao.example',
    items: [{ qid: 'Q01', text: '需要几天交付？', priority: 'P0' }],
  })
  for (const draft of drafts) assert.equal(draft.quality.grade, '待补事实')
})
