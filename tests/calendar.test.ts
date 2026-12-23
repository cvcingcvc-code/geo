import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './helpers'
import { access } from '../server/auth'
import { showcase } from '../server/services/showcase'
import { dashboard, seal, startRound } from '../server/services/rounds'
import { delivery, linkRetest, verifyRelease } from '../server/services/publication'
import { configureRetest, runDueRetests, retestDispatches } from '../server/services/production-retests'
import { exportData } from '../server/services/reports'
import { day } from '../server/db'

function demo() {
  const { db, admin, users } = setup()
  const pid = showcase(admin, {})
  const op = access(db, users.operator, pid),
    reviewer = access(db, users.reviewer, pid)
  const after = dashboard(op, 'demo').round!
  const { releases, reminders } = delivery(op)
  const release = releases[0].id
  const next = reminders.find((x) => x.release === release && x.days === 3)!
  return { db, op, reviewer, after, release, next, pid }
}
test('同一文章的多个复测时间点不可重复引用同一轮，两篇文章仍能共用一轮', () => {
  const { db, op, after, next } = demo()
  try {
    assert.equal(delivery(op).reminders.filter((x) => x.completedRound === after.id).length, 2)
    db.run('UPDATE reminders SET due=? WHERE id=?', after.starts - 1, next.id)
    assert.throws(
      () => linkRetest(op, { id: next.id, rid: after.id, note: '迟到的第 3 天采样' }),
      /同一.*时间点/,
    )
    assert.equal(delivery(op).reminders.find((x) => x.id === next.id)?.completedRound, null)
  } finally {
    db.close()
  }
})
test('其他同入口检测正在进行时，到期任务保持等待，封存后继续且没有多余任务', () => {
  const { db, op, reviewer, after, release, next } = demo()
  try {
    const active = startRound(op, {
      ...after.config,
      reminder: undefined,
      entry: 'demo',
      serviceBefore: false,
    })
    db.run('UPDATE reminders SET due=? WHERE id=?', Date.now() - 120000, next.id)
    configureRetest(op, { release, enabled: true })
    const job = () => retestDispatches(op).find((x) => x.reminder === next.id)!
    runDueRetests(db)
    assert.equal(job().state, 'scheduled')
    assert.match(job().note, /等待.*封存/)
    assert.equal(job().rid, null)
    seal(reviewer, { rid: active })
    runDueRetests(db)
    runDueRetests(db)
    assert.equal(job().state, 'started')
    assert.notEqual(job().rid, active)
    assert.equal(db.count('SELECT count(*) n FROM rounds WHERE sealed IS NULL'), 1)
    assert.equal(db.count('SELECT count(*) n FROM jobs'), 0)
  } finally {
    db.close()
  }
})
test('核验异常按截止日核算，保留历史已核验状态，事实失效之后不能重新标记通过', () => {
  const { db, op, reviewer, after, release, pid } = demo()
  try {
    const report = (until?: number) => exportData(op, after.id, { period: 'service' }, until).brief
    assert.equal(report().posts.filter((x) => x.verified).length, 2)
    const now = Date.now() + 3000
    verifyRelease(reviewer, { id: release, result: '访问受限', note: '页面当前只能登录阅读' })
    db.run("UPDATE release_checks SET created=? WHERE release=? AND result='访问受限'", now, release)
    assert.equal(report().posts.filter((x) => x.verified).length, 2)
    assert.equal(report(now + day).posts.filter((x) => x.verified).length, 1)
    assert.ok(report(now + day).posts.some((x) => x.status === '访问受限' && !x.url))
    db.run('UPDATE facts SET expires=? WHERE pid=?', Date.now() - 1, pid)
    assert.throws(
      () =>
        verifyRelease(reviewer, {
          id: release,
          result: '通过',
          note: '审核已经失效的内容不应直接通过',
          public: true,
          matched: true,
        }),
      /事实失效/,
    )
  } finally {
    db.close()
  }
})
