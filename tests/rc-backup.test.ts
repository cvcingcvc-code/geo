import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Store, sha } from '../server/db'
import { backupDatabase, restoreDatabase } from '../scripts/backup'
import { encryptedBackup } from '../scripts/secure-backup'

function prepare(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-rc-backup-'))
  const source = join(dir, 'synthetic.sqlite')
  const db = new Store('live', source)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.sql.exec(`
    INSERT INTO quick_visits VALUES('visit-synthetic',1,9000000000000);
    INSERT INTO quick_tasks(id,visitorHash,dedup,profile,questions,state,note,notice,policy,model,
      fingerprint,created,expires)
      VALUES('t','visit-synthetic','one','private-synthetic-record','[]','running','','','','','',1,9000000000000);
    INSERT INTO quick_quota VALUES('quota-synthetic',1,9000000000000);
    INSERT INTO quick_salt VALUES(1,'salt-synthetic');
    INSERT INTO quick_attempts VALUES('a','t',1,15,'reserved'),('b','t',2,25,'returned');
    INSERT INTO public_costs(call,cents,created) VALUES('a',15,1),('b',25,2);
  `)
  return { db, dir, source, target: join(dir, 'live.sqlite') }
}

function inspectCopy(path: string) {
  const copy = new DatabaseSync(path, { readOnly: true })
  try {
    for (const table of ['quick_visits', 'quick_tasks', 'quick_quota', 'quick_salt']) {
      assert.equal(copy.prepare('SELECT count(*) n FROM ' + table).get()?.n, 0)
    }
    assert.equal(copy.prepare("SELECT status FROM quick_attempts WHERE id='a'").get()?.status, 'uncertain')
    assert.equal(copy.prepare("SELECT status FROM quick_attempts WHERE id='b'").get()?.status, 'returned')
    assert.equal(copy.prepare('SELECT sum(cents) n FROM public_costs').get()?.n, 40)
  } finally {
    copy.close()
  }
  assert.equal(readFileSync(path).includes('private-synthetic-record'), false)
}

test('普通快照和恢复都不保留访客临时记录，未结预占待核账，源库仍然有效', async (t) => {
  const { dir, db, source, target } = prepare(t)
  const file = join(dir, 'backup.sqlite')
  const result = await backupDatabase(source, file)
  inspectCopy(file)
  assert.deepEqual(await restoreDatabase(file, target), result)
  inspectCopy(target)
  assert.equal(db.count('SELECT count(*) n FROM quick_tasks'), 1)
  assert.equal(db.count("SELECT count(*) n FROM quick_attempts WHERE status='reserved'"), 1)
})

test('含历史访客凭证的旧快照即使摘要一致也不能直接恢复，允许在隔离副本重新备份', async (t) => {
  const { dir, source, target } = prepare(t)
  const old = join(dir, 'legacy.sqlite')
  await backupDatabase(source, old)
  const copy = new DatabaseSync(old)
  copy.exec("INSERT INTO quick_visits VALUES('old-synthetic',1,9000000000000)")
  copy.close()
  const digest = sha(readFileSync(old))
  writeFileSync(old + '.sha256', digest + '\n')
  await assert.rejects(restoreDatabase(old, target), /访客临时记录/)
  assert.equal(existsSync(target), false)
  const clean = join(dir, 'clean.sqlite')
  await backupDatabase(old, clean)
  assert.equal(sha(readFileSync(old)), digest)
  await restoreDatabase(clean, target)
  inspectCopy(target)
})

test('定时备份私有凭据副本保持严格权限，模拟服务环境运行每日命令和加密恢复', async (t) => {
  const { dir, source, target } = prepare(t)
  const delivered = join(dir, 'geo-backup-key')
  const runtime = mkdtempSync(join(dir, 'runtime-'))
  const key = join(runtime, 'backup.key')
  const unit = readFileSync(new URL('../deploy/geo-backup.service', import.meta.url), 'utf8')
  assert.ok(unit.includes('RuntimeDirectory=geo-backup\nRuntimeDirectoryMode=0700'))
  assert.ok(unit.includes('RuntimeDirectoryPreserve=no'))
  const stage = 'ExecStartPre=/usr/bin/install -m 0400 %d/geo-backup-key /run/geo-backup/backup.key'
  assert.ok(unit.includes(stage))
  assert.ok(unit.includes('Environment=GEO_BACKUP_KEY_FILE=/run/geo-backup/backup.key'))
  writeFileSync(delivered, randomBytes(32).toString('hex'), { mode: 0o400 })
  if (process.platform !== 'win32') {
    chmodSync(delivered, 0o440)
    await assert.rejects(encryptedBackup(source, join(dir, 'unsafe.geoenc'), delivered, dir), /权限/)
  }
  if (process.platform === 'linux') execFileSync('/usr/bin/install', ['-m', '0400', delivered, key])
  else {
    copyFileSync(delivered, key)
    chmodSync(key, 0o400)
  }
  if (process.platform !== 'win32') assert.equal(statSync(key).mode & 0o777, 0o400)
  const env = {
    ...process.env,
    GEO_BACKUP_KEY_FILE: key,
    CREDENTIALS_DIRECTORY: dir,
    GEO_BACKUP_SCRATCH: dir,
  }
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, ['--import', 'tsx', 'scripts/secure-backup.ts', ...args], {
      env,
      encoding: 'utf8',
    })
  const out = cli('daily', source, dir)
  assert.ok(!out.includes(readFileSync(key, 'utf8')))
  const archive = join(dir, JSON.parse(out).archive)
  assert.equal(JSON.parse(cli('restore', archive, target)).realm, 'live')
  inspectCopy(target)
})
