import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { Store, day } from '../server/db'
import { access, demoAccounts } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { seal, startRound } from '../server/services/rounds'
import { saveShare } from '../server/services/reports'
import { q11, demand } from './helpers'
import { backupDatabase, restoreDatabase } from '../scripts/backup'

function temporary(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-backup-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return {
    dir,
    source: join(dir, 'original.sqlite'),
    copy: join(dir, 'backup.sqlite'),
    target: join(dir, 'demo.sqlite'),
  }
}

test('在线一致性备份保留已提交业务数据，清空副本会话并撤销分享，源库事务不受影响', async (t) => {
  const { source, copy, target } = temporary(t)
  const db = new Store('demo', source)
  try {
    const users = demoAccounts(db)
    const pid = createProject(db, users.admin, { name: '备份演练合成企业' })
    const operator = access(db, users.operator, pid)
    addQuestion(operator, q11)
    transition(operator, { qid: q11.qid, action: 'link', demand: material(operator, demand) })
    transition(operator, { qid: q11.qid, action: 'approve', reason: '已核实独立意图与需求来源' })
    transition(access(db, users.customer, pid), { qid: q11.qid, action: 'confirm', entry: 'demo' })
    const rid = startRound(operator, { entry: 'demo' })
    const report = seal(access(db, users.reviewer, pid), { rid })
    saveShare(operator, { report, days: 3 })
    const marker = 'SESSION-TO-REMOVE-FROM-BACKUP'
    db.run('INSERT INTO sessions VALUES(?,?,?)', marker, users.customer.id, Date.now() + day)
    db.sql.exec('BEGIN IMMEDIATE')
    db.run("UPDATE projects SET name='尚未提交的变更'")
    const result = await backupDatabase(source, copy)
    db.sql.exec('COMMIT')
    assert.equal(result.realm, 'demo')
    assert.equal(db.count('SELECT count(*) n FROM sessions'), 1)
    assert.equal(db.count('SELECT count(*) n FROM shares WHERE revoked IS NULL'), 1)
    assert.equal(db.count("SELECT count(*) n FROM projects WHERE name='尚未提交的变更'"), 1)
    assert.equal(readFileSync(copy).includes(marker), false)
    if (process.platform !== 'win32') {
      assert.equal(statSync(copy).mode & 0o777, 0o600)
      assert.equal(statSync(copy + '.sha256').mode & 0o777, 0o600)
    }
    assert.equal(readFileSync(copy + '.sha256', 'utf8').trim(), result.sha256)
    await assert.rejects(restoreDatabase(copy, join(target, '..', 'live.sqlite')), /环境/)
    const restored = await restoreDatabase(copy, target)
    assert.deepEqual(restored, result)
    const out = new Store('demo', target)
    try {
      assert.equal(out.count("SELECT count(*) n FROM projects WHERE name='备份演练合成企业'"), 1)
      assert.equal(out.count('SELECT count(*) n FROM reports'), 1)
      assert.equal(out.count('SELECT count(*) n FROM cells'), 4)
      assert.equal(out.count('SELECT count(*) n FROM shares WHERE revoked IS NOT NULL'), 1)
      assert.equal(out.count('SELECT count(*) n FROM sessions'), 0)
    } finally {
      out.close()
    }
  } finally {
    db.close()
  }
})

test('备份与恢复拒绝覆盖已有文件、符号链接、SQLite 日志和被修改的备份', async (t) => {
  const { source, copy, target, dir } = temporary(t)
  new Store('demo', source).close()
  await backupDatabase(source, copy)
  const original = readFileSync(source)
  await assert.rejects(backupDatabase(source, copy), /已存在/)
  await assert.rejects(restoreDatabase(copy, source), /已存在/)
  assert.deepEqual(readFileSync(source), original)
  writeFileSync(target + '-wal', '已有日志')
  await assert.rejects(restoreDatabase(copy, target), /已存在/)
  assert.equal(readFileSync(target + '-wal', 'utf8'), '已有日志')
  assert.equal(existsSync(target), false)
  if (process.platform !== 'win32') {
    const link = join(dir, 'existing.sqlite')
    symlinkSync(source, link)
    await assert.rejects(restoreDatabase(copy, link), /已存在/)
    await assert.rejects(backupDatabase(link, join(dir, 'bad.sqlite')), /普通文件/)
  }
  appendFileSync(copy, 'transmission error')
  const path = join(dir, 'new.sqlite')
  await assert.rejects(restoreDatabase(copy, path), /校验/)
  assert.equal(existsSync(path), false)
  assert.equal(
    readdirSync(dir).some((s) => s.startsWith('.geo-snapshot-')),
    false,
  )
})

test('CLI 可在隔离库备份与恢复，校验迁移历史，拒绝不匹配的数据库', async (t) => {
  const { source, copy, dir } = temporary(t)
  new Store('live', source).close()
  const target = join(dir, 'live.sqlite')
  function cli(...args: string[]) {
    return execFileSync(process.execPath, ['--import', 'tsx', 'scripts/backup.ts', ...args], {
      encoding: 'utf8',
    })
  }
  assert.match(cli('backup', source, copy), /live/)
  assert.match(cli('restore', copy, target), /live/)
  const db = new Store('live', target)
  db.run("UPDATE migrations SET checksum='modified' WHERE name='001_core.sql'")
  db.close()
  const dest = join(dir, 'bad.sqlite')
  await assert.rejects(backupDatabase(target, dest), /迁移/)
  assert.equal(existsSync(dest), false)
  assert.equal(existsSync(dest + '.sha256'), false)
})
