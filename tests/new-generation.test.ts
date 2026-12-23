import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access } from '../server/auth'
import { questions } from '../server/services/questions'
import { wordbankCommands as commands } from '../server/services/wordbank'
import { setup } from './helpers'
test('专项续拓优先新场景，保留原来 1000 个候选并避免默认批次全部变成同义改写', () => {
  const { db, operator, users } = setup()
  try {
    const pid = db.transaction(() => commands.建立博百家职场演示(operator, {}))
    const ctx = access(db, users.operator, pid)
    const original = questions(ctx)
    const before = new Set(original.map((q) => q.qid))
    const settings = { mode: 'career', count: 150, preferNew: true }
    db.transaction(() => commands.批量拓词(ctx, settings))
    const now = questions(ctx)
    const fresh = now.filter((q) => !before.has(q.qid))
    assert.equal(fresh.length, 150)
    assert.equal(fresh.filter((q) => q.status === 'variant').length, 0)
    assert.ok(fresh.every((q) => !q.confirmedAt))
    assert.equal(now.length, 1150)
    assert.deepEqual(
      now.filter((q) => before.has(q.qid)),
      original,
    )
  } finally {
    db.close()
  }
})
