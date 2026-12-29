import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  constants,
  createReadStream,
  createWriteStream,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { DatabaseSync } from 'node:sqlite'
import { backupDatabase, restoreDatabase } from './backup'

// 离线命令，不读 .env，不启动应用、调度或迁移。密钥仅从受控凭据文件读取。
const magic = Buffer.from('JL-GEO-1')
const nonceBytes = 12
const prefixBytes = magic.length + nonceBytes
const tagBytes = 16
const margin = 64n * 1024n * 1024n
class VaultError extends Error {}
function check(value: unknown, message: string): asserts value {
  if (!value) throw new VaultError(message)
}
function ordinary(path: string) {
  const stat = lstatSync(path)
  check(stat.isFile(), '请提供普通文件，不接受符号链接')
  return stat
}
function restricted(path: string) {
  const st = lstatSync(path)
  check(process.platform === 'win32' || !(st.mode & 0o077), '凭据或临时目录权限过宽')
}
function readKey(path: string) {
  check(ordinary(path).size <= 66, '备份凭据长度错误')
  restricted(path)
  const encoded = readFileSync(path, 'ascii')
  check(/^[a-fA-F0-9]{64}(?:\r?\n)?$/.test(encoded), '需提供独立的 32 字节随机密钥文件')
  return Buffer.from(encoded.trim(), 'hex')
}
function sync(path: string) {
  const fd = openSync(path, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}
async function digest(file: string) {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(file)) h.update(chunk)
  return h.digest('hex')
}
function preflight(source: string, target: string, scratch: string, restoring: boolean) {
  const size = BigInt(ordinary(source).size)
  const wal = restoring ? 0n : BigInt(lstatSync(source + '-wal', { throwIfNoEntry: false })?.size ?? 0)
  const estimate = size + wal
  check(!lstatSync(target, { throwIfNoEntry: false }), '目标文件已存在，拒绝覆盖')
  const dir = dirname(target)
  for (const d of [scratch, dir]) check(lstatSync(d).isDirectory(), '请先建立独立的受保护目录')
  restricted(scratch)
  const free = (d: string) => {
    const stat = statfsSync(d, { bigint: true })
    return stat.bavail * stat.bsize
  }
  const shared = lstatSync(scratch).dev === lstatSync(dir).dev
  const scratchBytes = estimate * (restoring ? 1n : 3n)
  check(free(scratch) >= scratchBytes + (shared ? estimate : 0n) + margin, '临时卷剩余空间不足')
  check(free(dir) >= estimate + margin, '目标卷剩余空间不足')
}

// 只修改隔离的快照。访客原文和会话不进入长周期归档，仍保留独立费用记录。
function dropTemporaryAccess(path: string) {
  const copy = new DatabaseSync(path)
  try {
    copy.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON')
    if (!copy.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='quick_visits'").get())
      return
    copy.exec(
      "BEGIN IMMEDIATE; DELETE FROM quick_tasks; DELETE FROM quick_visits; DELETE FROM quick_quota; DELETE FROM quick_salt; UPDATE quick_attempts SET status='uncertain' WHERE status='reserved'; COMMIT; VACUUM;",
    )
    check(
      copy.prepare('PRAGMA integrity_check(1)').get()?.integrity_check === 'ok',
      '隔离快照完整性校验失败',
    )
    check(!copy.prepare('PRAGMA foreign_key_check').get(), '隔离快照外键校验失败')
  } finally {
    copy.close()
  }
}

export async function encryptedBackup(source: string, target: string, keyFile: string, scratch: string) {
  check(target.endsWith('.geoenc'), '备份目标需使用 .geoenc 扩展名')
  preflight(source, target, scratch, false)
  const key = readKey(keyFile)
  const work = mkdtempSync(join(scratch, '.geo-private-'))
  try {
    const snapshot = join(work, 'snapshot.sqlite')
    const { realm } = await backupDatabase(source, snapshot)
    if (['live.sqlite', 'demo.sqlite'].includes(basename(source))) {
      check(basename(source) === realm + '.sqlite', '源文件名与数据库环境不一致')
    }
    dropTemporaryAccess(snapshot)
    const staging = mkdtempSync(join(dirname(target), '.geo-encrypt-'))
    const output = join(staging, 'new.geoenc')
    try {
      const nonce = randomBytes(nonceBytes)
      const prefix = Buffer.concat([magic, nonce])
      const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: tagBytes })
      cipher.setAAD(prefix)
      writeFileSync(output, prefix, { mode: 0o600, flag: 'wx' })
      await pipeline(createReadStream(snapshot), cipher, createWriteStream(output, { flags: 'a' }))
      appendFileSync(output, cipher.getAuthTag())
      sync(output)
      const sha256 = await digest(output)
      const bytes = ordinary(output).size
      linkSync(output, target)
      if (process.platform !== 'win32') sync(dirname(target))
      return { realm, bytes, sha256, archive: basename(target) }
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }
  } finally {
    key.fill(0)
    rmSync(work, { recursive: true, force: true })
  }
}

export async function isolatedRestore(source: string, target: string, keyFile: string, scratch: string) {
  check(source.endsWith('.geoenc'), '请选择加密归档')
  check(
    ['live.sqlite', 'demo.sqlite'].includes(basename(target)),
    '恢复目标须明确指定 live.sqlite 或 demo.sqlite',
  )
  preflight(source, target, scratch, true)
  const size = ordinary(source).size
  check(size > prefixBytes + tagBytes, '归档不完整')
  const key = readKey(keyFile)
  const work = mkdtempSync(join(scratch, '.geo-private-'))
  try {
    const prefix = Buffer.alloc(prefixBytes)
    const tag = Buffer.alloc(tagBytes)
    const fd = openSync(source, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
    try {
      check(readSync(fd, prefix, 0, prefix.length, 0) === prefix.length, '归档头不完整')
      check(prefix.subarray(0, magic.length).equals(magic), '归档版本不受支持')
      check(readSync(fd, tag, 0, tag.length, size - tag.length) === tag.length, '归档尾不完整')
    } finally {
      closeSync(fd)
    }
    const decipher = createDecipheriv('aes-256-gcm', key, prefix.subarray(magic.length), {
      authTagLength: tagBytes,
    })
    decipher.setAAD(prefix)
    decipher.setAuthTag(tag)
    const snapshot = join(work, 'snapshot.sqlite')
    // 认证成功前只写受限临时目录，绝不交给 SQLite 或业务程序。
    await pipeline(
      createReadStream(source, { start: prefix.length, end: size - tagBytes - 1 }),
      decipher,
      createWriteStream(snapshot, { mode: 0o600, flags: 'wx' }),
    )
    writeFileSync(snapshot + '.sha256', (await digest(snapshot)) + '\n', { mode: 0o600, flag: 'wx' })
    return await restoreDatabase(snapshot, target)
  } finally {
    key.fill(0)
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const [action, source, destination, ...extra] = process.argv.slice(2)
  const { GEO_BACKUP_KEY_FILE, CREDENTIALS_DIRECTORY, GEO_BACKUP_SCRATCH } = process.env
  const key =
    GEO_BACKUP_KEY_FILE || (CREDENTIALS_DIRECTORY && join(CREDENTIALS_DIRECTORY, 'geo-backup-key'))
  if (!['backup', 'daily', 'restore'].includes(action) || !source || !destination || extra.length) {
    console.error(
      '用法  node --import tsx scripts/secure-backup.ts <backup|daily|restore> <源> <新文件或每日目录>',
    )
    process.exitCode = 2
  } else if (!key || !GEO_BACKUP_SCRATCH) {
    console.error('请设置备份凭据文件和受限临时目录')
    process.exitCode = 2
  } else {
    try {
      const time = new Date().toISOString().replace(/[-:.]/g, '')
      const target =
        action === 'daily'
          ? join(resolve(destination), 'geo-' + time + '-' + randomBytes(6).toString('hex') + '.geoenc')
          : resolve(destination)
      const transfer = action === 'restore' ? isolatedRestore : encryptedBackup
      const result = await transfer(resolve(source), target, resolve(key), resolve(GEO_BACKUP_SCRATCH))
      console.log(JSON.stringify({ action, ...result }))
    } catch (error) {
      console.error(
        error instanceof VaultError
          ? error.message
          : '备份或恢复失败，请检查密钥版本、归档、权限、空间和数据库版本',
      )
      process.exitCode = 1
    }
  }
}
