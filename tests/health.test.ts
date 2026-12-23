import assert from 'node:assert/strict'
import test from 'node:test'
import { Store } from '../server/db'
import { workerReady } from '../server/health'

test('就绪探针区分空库、有效心跳、进程超时和维护失败', () => {
  const db = new Store('live', ':memory:')
  const now = Date.now()
  try {
    assert.equal(workerReady(db, now), false)
    db.run("INSERT INTO worker_health VALUES('worker',?,'')", now)
    assert.equal(workerReady(db, now), true)
    assert.equal(workerReady(db, now + 179999), true)
    assert.equal(workerReady(db, now + 180001), false)
    assert.equal(workerReady(db, now - 1), false)
    db.run("UPDATE worker_health SET note='任务恢复'")
    assert.equal(workerReady(db, now), false)
  } finally {
    db.close()
  }
})
