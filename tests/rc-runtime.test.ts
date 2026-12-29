import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import { Store } from '../server/db'
import { buildApp } from '../server/app'

test('回退或迁移中断时拒绝未知迁移和缺失的中间版本，允许正常前缀升级', () => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-rc-history-'))
  try {
    for (const kind of ['future', 'gap', 'earlier']) {
      const path = join(dir, kind + '.sqlite')
      const original = new Store('live', path)
      const total = original.count('SELECT count(*) n FROM migrations')
      if (kind === 'future') original.run("INSERT INTO migrations VALUES('999_future.sql','synthetic',1)")
      if (kind === 'gap')
        original.run('DELETE FROM migrations WHERE name=(SELECT min(name) FROM migrations)')
      if (kind === 'earlier') {
        original.sql.exec('DROP TABLE supplier_receipts')
        original.run("DELETE FROM migrations WHERE name='025_supplier_receipts.sql'")
      }
      original.close()
      if (kind !== 'earlier') {
        assert.throws(() => new Store('live', path).close(), /未知迁移|历史不完整/)
      } else {
        const upgraded = new Store('live', path)
        assert.equal(upgraded.count('SELECT count(*) n FROM migrations'), total)
        assert.equal(upgraded.count('SELECT count(*) n FROM supplier_receipts'), 0)
        upgraded.close()
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('WAL 竞争写入可识别，回滚后可重试，旧进程心跳不能宣告就绪', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-rc-lock-'))
  const path = join(dir, 'test.sqlite')
  const db = new Store('live', path)
  const writer = new Store('live', path)
  const started = Date.now()
  const app = await buildApp(db, undefined, started)
  try {
    db.sql.exec('PRAGMA busy_timeout=30')
    db.run("INSERT INTO worker_health VALUES('worker',?,'')", started - 1)
    assert.equal((await app.inject({ url: '/api/ready' })).statusCode, 503)
    writer.sql.exec('BEGIN IMMEDIATE')
    writer.run('UPDATE worker_health SET heartbeat=?', started)
    assert.equal((await app.inject({ url: '/api/ready' })).statusCode, 503)
    const failed = await app.inject({ url: '/api/quick' })
    assert.equal(failed.statusCode, 503)
    assert.match(failed.json().message, /刷新核对/)
    writer.sql.exec('ROLLBACK')
    assert.equal(db.count('SELECT count(*) n FROM quick_visits'), 0)
    assert.equal((await app.inject({ url: '/api/quick' })).statusCode, 200)
    db.run('UPDATE worker_health SET heartbeat=?', started)
    assert.equal((await app.inject({ url: '/api/ready' })).statusCode, 200)
    assert.equal(db.count('SELECT count(*) n FROM quick_visits'), 1)
  } finally {
    await app.close()
    writer.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
