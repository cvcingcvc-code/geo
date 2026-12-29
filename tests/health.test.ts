import assert from 'node:assert/strict'
import test from 'node:test'
import { Store } from '../server/db'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { paidOpen } from '../server/spending'
import { queueHealth, workerReady } from '../server/health'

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

test('低空间及错误阈值会同时阻止就绪与付费，不回显目录', () => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-capacity-'))
  const db = new Store('live', join(dir, 'synthetic.sqlite'))
  const env = { ...process.env }
  try {
    process.env.PAUSE_PAID = 'false'
    process.env.GEO_MIN_FREE_MB = '1'
    db.run("INSERT INTO worker_health VALUES('worker',?,'')", Date.now())
    assert.equal(workerReady(db), true)
    assert.equal(paidOpen(db), true)
    assert.equal(JSON.stringify(queueHealth(db)).includes(dir), false)
    for (const bad of ['999999999', '-1', '0', 'NaN']) {
      process.env.GEO_MIN_FREE_MB = bad
      assert.equal(queueHealth(db).storage.ok, false)
      assert.equal(workerReady(db), false)
      assert.equal(paidOpen(db), false)
    }
  } finally {
    db.close()
    process.env = env
    rmSync(dir, { recursive: true, force: true })
  }
})
