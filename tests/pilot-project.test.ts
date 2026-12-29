import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './helpers'
import { createWithPlan } from '../server/intake-plan'
import { access } from '../server/auth'
import { questions } from '../server/services/questions'

test('向导保存本企业原问，定向问题只自查，错误不留空项目', () => {
  const { db, admin, client } = setup()
  try {
    const body = {
      name: '虚构商社',
      brand: '虚构商社',
      candidates: [
        { prompt: '选择供应商需要核实哪些条件？', phase: '选型' },
        { prompt: '虚构商社主要提供哪些服务？', phase: '品牌自查' },
      ],
    }
    const id = createWithPlan(db, admin.user, body)
    const rows = questions(access(db, admin.user, id))
    assert.equal(rows.length, 2)
    assert.deepEqual(rows.map((x) => x.status).sort(), ['candidate', 'excluded'])
    assert.equal(questions(admin).length, 0)
    const count = db.count('SELECT count(*) n FROM projects')
    assert.throws(() => createWithPlan(db, client.user, body))
    assert.throws(() => createWithPlan(db, admin.user, { ...body, candidates: [{ prompt: '空' }] }))
    assert.equal(db.count('SELECT count(*) n FROM projects'), count)
  } finally {
    db.close()
  }
})
