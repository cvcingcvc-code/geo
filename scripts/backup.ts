import { createHash } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  createReadStream,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

// 独立运维命令。不加载 .env，不调用 Store 构造函数，不会在原库上运行迁移。
class SnapshotError extends Error {}
function check(value: unknown, message: string): asserts value {
  if (!value) throw new SnapshotError(message)
}
function requireFile(file: string) {
  const info = lstatSync(file, { throwIfNoEntry: false })
  check(info && info.isFile(), '源文件或校验文件不存在，或不是普通文件')
  return info
}
function requireAbsent(file: string) {
  check(!lstatSync(file, { throwIfNoEntry: false }), '目标文件或关联文件已存在，拒绝覆盖')
}
function noSidecars(file: string) {
  for (const suffix of ['-wal', '-shm', '-journal']) requireAbsent(file + suffix)
}
function emptyTarget(file: string) {
  check(file.endsWith('.sqlite'), '目标文件名须以 .sqlite 结尾')
  requireAbsent(file)
  noSidecars(file)
  requireAbsent(file + '.sha256')
}
function checkRealm(realm: string, dest: string) {
  const filename = basename(dest).toLowerCase()
  if (filename === 'live.sqlite' || filename === 'demo.sqlite')
    check(filename === realm + '.sqlite', '目标环境与源库不一致')
}
function sync(file: string) {
  const fd = openSync(file, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}
async function digest(path: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function schema(db: DatabaseSync) {
  return JSON.stringify(
    db
      .prepare(
        "SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name<>'migrations' ORDER BY type,name",
      )
      .all(),
  )
}
function validate(db: DatabaseSync) {
  db.exec('PRAGMA trusted_schema=OFF')
  const dir = new URL('../db/migrations/', import.meta.url)
  const names = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
  const saved = db.prepare('SELECT name,checksum FROM migrations ORDER BY name').all()
  check(saved.length > 0 && saved.length <= names.length, '迁移历史缺失或版本高于当前程序')
  const expected = new DatabaseSync(':memory:')
  try {
    for (const [i, row] of saved.entries()) {
      const sql = readFileSync(new URL(names[i], dir), 'utf8')
      check(
        row.name === names[i] && row.checksum === createHash('sha256').update(sql).digest('hex'),
        '数据库迁移顺序或校验值不符',
      )
      expected.exec(sql)
    }
    check(schema(db) === schema(expected), '数据库结构与迁移历史不符')
  } finally {
    expected.close()
  }
  const realms = db.prepare('SELECT name FROM realm').all()
  const realm = realms[0]?.name
  check(realms.length === 1 && (realm === 'demo' || realm === 'live'), '数据库环境标识不合法')
  check(db.prepare('PRAGMA integrity_check(1)').get()?.integrity_check === 'ok', 'SQLite 完整性校验未通过')
  check(!db.prepare('PRAGMA foreign_key_check').get(), '外键校验未通过')
  return realm
}

// 017 之前的快照没有访客表。普通和加密备份统一在私有副本上移除短期访问。
function hasVisitorTables(db: DatabaseSync) {
  return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='quick_visits'").get()
}

function verifyCopy(file: string, dest: string) {
  noSidecars(file)
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const realm = validate(db)
    checkRealm(realm, dest)
    check(!db.prepare('SELECT 1 FROM sessions LIMIT 1').get(), '备份含有登录会话，拒绝使用')
    check(
      !db.prepare('SELECT 1 FROM shares WHERE revoked IS NULL LIMIT 1').get(),
      '备份含有未撤销分享，拒绝使用',
    )
    if (hasVisitorTables(db)) {
      const pending = db.prepare(
        `SELECT EXISTS(SELECT 1 FROM quick_visits) OR EXISTS(SELECT 1 FROM quick_tasks)
         OR EXISTS(SELECT 1 FROM quick_quota) OR EXISTS(SELECT 1 FROM quick_salt)
         OR EXISTS(SELECT 1 FROM quick_attempts WHERE status='reserved') AS found`,
      )
      check(!pending.get()?.found, '快照含访客临时记录或未转待核账的预占，需在隔离副本重新备份')
    }
    return realm
  } finally {
    db.close()
  }
}

async function snapshot(source: string, file: string) {
  // 只读连接通过 SQLite 在线备份接口读取最后已提交的快照，包括仍留在 WAL 中的数据。
  const input = new DatabaseSync(source, { readOnly: true, timeout: 5000 })
  try {
    await backup(input, file, { rate: 128 })
  } finally {
    input.close()
  }
  chmodSync(file, 0o600)
  const db = new DatabaseSync(file)
  try {
    validate(db)
    db.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; BEGIN IMMEDIATE; DELETE FROM sessions;')
    db.prepare('UPDATE shares SET revoked=? WHERE revoked IS NULL').run(Date.now())
    if (hasVisitorTables(db)) {
      db.exec(`DELETE FROM quick_tasks;
        DELETE FROM quick_visits;
        DELETE FROM quick_quota;
        DELETE FROM quick_salt;
        UPDATE quick_attempts SET status='uncertain' WHERE status='reserved';`)
    }
    db.exec('COMMIT; VACUUM;')
  } finally {
    db.close()
  }
}

async function transfer(action: 'backup' | 'restore', input: string, output: string) {
  const source = resolve(input)
  const dest = resolve(output)
  requireFile(source)
  emptyTarget(dest)
  const restoring = action === 'restore'
  const dir = mkdtempSync(join(dirname(dest), '.geo-snapshot-'))
  const file = join(dir, 'snapshot.sqlite')
  const manifest = file + '.sha256'
  try {
    if (restoring) {
      noSidecars(source)
      const hashFile = source + '.sha256'
      check(requireFile(hashFile).size === 65, '备份校验文件格式不符')
      const expected = readFileSync(hashFile, 'utf8').trim()
      copyFileSync(source, file, constants.COPYFILE_EXCL)
      chmodSync(file, 0o600)
      check((await digest(file)) === expected, '备份文件校验失败，拒绝恢复')
    } else {
      await snapshot(source, file)
    }
    const realm = verifyCopy(file, dest)
    const sha256 = await digest(file)
    const bytes = requireFile(file).size
    sync(file)
    emptyTarget(dest)
    // 暂存目录与目标同卷，硬链接原子创建，目标若被并发创建则失败，不覆盖。
    if (!restoring) {
      writeFileSync(manifest, sha256 + '\n', { mode: 0o600, flag: 'wx' })
      sync(manifest)
      linkSync(manifest, dest + '.sha256')
    }
    try {
      linkSync(file, dest)
    } catch (error) {
      if (!restoring) {
        const ours = lstatSync(manifest),
          linked = lstatSync(dest + '.sha256', { throwIfNoEntry: false })
        if (linked && ours.dev === linked.dev && ours.ino === linked.ino) unlinkSync(dest + '.sha256')
      }
      throw error
    }
    if (process.platform !== 'win32') sync(dirname(dest))
    return { realm, bytes, sha256 }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export const backupDatabase = (source: string, destination: string) =>
  transfer('backup', source, destination)
export const restoreDatabase = (source: string, destination: string) =>
  transfer('restore', source, destination)

if (import.meta.main) {
  const [action, source, target, ...extra] = process.argv.slice(2)
  if ((action !== 'backup' && action !== 'restore') || !source || !target || extra.length) {
    console.error('用法  node --import tsx scripts/backup.ts <backup|restore> <源文件> <新目标.sqlite>')
    process.exitCode = 2
  } else {
    try {
      const result = await transfer(action, source, target)
      console.log(JSON.stringify({ action, ...result }))
    } catch (error) {
      console.error(
        error instanceof SnapshotError
          ? error.message
          : '操作失败，请核对数据库格式、目录权限、文件占用和剩余空间',
      )
      process.exitCode = 1
    }
  }
}
