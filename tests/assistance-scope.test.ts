import test from 'node:test'
import assert from 'node:assert/strict'
import { modelInput } from '../server/agents/assist'
import { material, saveFact, approveFact } from '../server/services/research'
import { dashboard, startRound, seal } from '../server/services/rounds'
import { transition, addQuestion } from '../server/services/questions'
import { record } from '../server/services/evidence'
import { demand, q11, setup } from './helpers'
import { day } from '../server/db'

test('企业分析与竞品对比仅能使用同项目、最新且审核可公开的事实', () => {
  const { db, operator, reviewer, client, other } = setup()
  try {
    const id = material(operator, { ...demand, kind: 'supply', category: '企业文件' })
    const fact = {
      material: id,
      label: '公开范围',
      content: '提供商用设备保养',
      expires: Date.now() + day,
      publishable: true,
    }
    const ref = saveFact(operator, fact)
    const data = { agent: 'A', ref }
    assert.throws(() => modelInput(operator, data))
    approveFact(reviewer, { id: ref })
    for (const agent of ['A', 'B']) {
      const request = { agent, ref }
      assert.deepEqual(modelInput(operator, request).source, { text: fact.content, label: fact.label })
      assert.throws(() => modelInput(client, request))
      assert.throws(() => modelInput(other, request))
    }
    saveFact(operator, { ...fact, publishable: false })
    assert.throws(() => modelInput(operator, data))
  } finally {
    db.close()
  }
})

test('报告辅助只传可分析汇总，首轮不可比，过期证据不得再次外发', () => {
  const { db, operator, reviewer, client, other } = setup()
  try {
    const qid = q11.qid
    addQuestion(operator, q11)
    transition(operator, { action: 'link', qid, demand: material(operator, demand) })
    transition(operator, { action: 'approve', qid, reason: '合成核实' })
    transition(client, { action: 'confirm', qid })
    const rid = startRound(operator, { entry: 'demo' })
    const request = { agent: 'H', ref: rid }
    const row = dashboard(operator, 'demo', rid).rows[0]
    const cell = row.meta.doubao.id
    const body = '晴桥提供相关服务。'
    record(operator, { cell, body, fresh: true, complete: true, network: '模拟已检索，返回页面 2 个' })
    assert.throws(() => modelInput(operator, request))
    seal(reviewer, { rid })
    const data = modelInput(operator, request)
    assert.equal(data.source.valid, 1)
    assert.equal(data.source.gained, null)
    assert.equal(data.source.lost, null)
    assert.ok(!JSON.stringify(data).includes('晴桥'))
    assert.throws(() => modelInput(other, request))
    db.run('UPDATE attempts SET expires=? WHERE cell=?', Date.now() - 1, cell)
    assert.throws(() => modelInput(operator, request))
  } finally {
    db.close()
  }
})
