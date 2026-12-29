import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store, day } from '../server/db'
import { insertUser } from '../server/auth'
import { encryptedBackup, isolatedRestore } from '../scripts/secure-backup'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-encrypted-test-'))
  const source = join(dir, 'source.sqlite')
  const key = join(dir, 'backup.key')
  const archive = join(dir, 'snapshot.geoenc')
  const restored = join(dir, 'live.sqlite')
  const scratch = mkdtempSync(join(dir, 'scratch-'))
  writeFileSync(key, randomBytes(32).toString('hex') + '\n', { mode: 0o600 })
  const db = new Store('live', source)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { db, source, archive, restored, key, dir, scratch }
}

test('加密在线快照可隔离恢复，原库不变，旧会话和访客任务均无法重放', async (t) => {
  const { db, source, archive, restored, key, scratch } = fixture(t)
  const user = insertUser(db, 'test-operator', '合成运维人员', null)
  db.run('INSERT INTO sessions VALUES(?,?,?)', 'synthetic-session', user.id, Date.now() + day)
  const hasVisitor = db.get("SELECT 1 FROM sqlite_schema WHERE name='quick_visits'")
  if (hasVisitor) {
    db.run('INSERT INTO quick_visits VALUES(?,?,?)', 'synthetic-visitor', Date.now(), Date.now() + day)
  }
  const copy = await encryptedBackup(source, archive, key, scratch)
  assert.equal(copy.realm, 'live')
  assert.match(copy.sha256, /^[a-f0-9]{64}$/)
  assert.equal(copy.bytes, statSync(archive).size)
  assert.equal(db.count('SELECT count(*) n FROM sessions'), 1)
  if (hasVisitor) assert.equal(db.count('SELECT count(*) n FROM quick_visits'), 1)
  const protectedFile = readFileSync(archive)
  assert.ok(!protectedFile.includes('SQLite format 3'))
  assert.ok(!protectedFile.includes('test-operator'))
  if (process.platform !== 'win32') assert.equal(statSync(archive).mode & 0o777, 0o600)
  const result = await isolatedRestore(archive, restored, key, scratch)
  assert.equal(result.realm, 'live')
  const reopened = new Store('live', restored)
  try {
    assert.equal(reopened.count("SELECT count(*) n FROM users WHERE username='test-operator'"), 1)
    assert.equal(reopened.count('SELECT count(*) n FROM sessions'), 0)
    if (hasVisitor) assert.equal(reopened.count('SELECT count(*) n FROM quick_visits'), 0)
  } finally {
    reopened.close()
  }
  await assert.rejects(encryptedBackup(source, archive, key, scratch))
  await assert.rejects(isolatedRestore(archive, restored, key, scratch))
  assert.deepEqual(readFileSync(archive), protectedFile)
  assert.deepEqual(readdirSync(scratch), [])
})

test('错误密钥、传输损坏、跨环境恢复及不安全的文件权限均拒绝，不生成可用库', async (t) => {
  const { source, archive, restored, dir, key, scratch } = fixture(t)
  const other = join(dir, 'other.key')
  writeFileSync(other, randomBytes(32).toString('hex'), { mode: 0o600 })
  await encryptedBackup(source, archive, key, scratch)
  await assert.rejects(isolatedRestore(archive, restored, other, scratch))
  await assert.rejects(isolatedRestore(archive, join(dir, 'demo.sqlite'), key, scratch))
  const bytes = readFileSync(archive)
  bytes[Math.floor(bytes.length / 2)] ^= 1
  writeFileSync(archive, bytes)
  await assert.rejects(isolatedRestore(archive, restored, key, scratch))
  if (process.platform !== 'win32') {
    chmodSync(other, 0o644)
    await assert.rejects(encryptedBackup(source, join(dir, 'bad.geoenc'), other, scratch))
  }
  assert.ok(!existsSync(restored))
  assert.ok(!existsSync(join(dir, 'demo.sqlite')))
  assert.deepEqual(readdirSync(scratch), [])
})

test('定时命令生成独立快照，输出不含凭据或客户信息', (t) => {
  const { source, key, dir, scratch } = fixture(t)
  const env = { ...process.env, GEO_BACKUP_KEY_FILE: key, GEO_BACKUP_SCRATCH: scratch }
  const output = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/secure-backup.ts', 'daily', source, dir],
    { env, encoding: 'utf8' },
  )
  const result = JSON.parse(output)
  assert.equal(result.realm, 'live')
  assert.ok(existsSync(join(dir, result.archive)))
  assert.ok(!output.includes(readFileSync(key, 'utf8').trim()))
  assert.ok(!output.includes(source))
  assert.deepEqual(readdirSync(scratch), [])
})
