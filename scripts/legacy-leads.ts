import { createHash, createHmac, randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  closeSync,
  constants,
  copyFileSync,
  createReadStream,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readSync,
  realpathSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { restoreDatabase } from './backup'

type Mode = 'inspect' | 'migrate' | 'verify'
type Vault = typeof import('../server/lead-crypto')
type Counts = {
  legacy: number
  sales: number
  notes: number
  protected: number
  previous: number
  plaintext: number
  outdatedLookup: number
}
class OfflineError extends Error {}
function requireSafe(value: unknown, reason: string): asserts value {
  if (!value) throw new OfflineError(reason)
}
function privateDirectory(input: string) {
  requireSafe(
    process.env.GEO_LEADS_OFFLINE === 'true' &&
      process.env.NODE_ENV !== 'production' &&
      !process.env.DATA_DIR &&
      !process.env.PUBLIC_ORIGIN &&
      !existsSync('.env'),
    '仅可在独立运维环境运行，禁止加载应用目录或生产配置',
  )
  const dir = resolve(input)
  requireSafe(
    /^geo-leads-offline-[A-Za-z0-9_-]{6,64}$/.test(basename(dir)) &&
      realpathSync(dir) === dir &&
      !/(?:^|[\\/])(?:\.?data|geo-data|geo-live|prod|production|正式库|线上)(?:[\\/]|$)/i.test(dir),
    '仅接受专用隔离恢复目录',
  )
  const stat = lstatSync(dir)
  requireSafe(stat.isDirectory() && (stat.mode & 0o077) === 0, '隔离目录须为权限 0700 的专用目录')
  if (process.getuid) requireSafe(stat.uid === process.getuid(), '请使用隔离目录的所有者执行')
  return dir
}
function absent(file: string) {
  requireSafe(!lstatSync(file, { throwIfNoEntry: false }), '拒绝覆盖文件、链接或数据库日志')
}
function noLogs(file: string) {
  for (const suffix of ['-wal', '-shm', '-journal']) absent(file + suffix)
}
function fresh(file: string) {
  absent(file)
  absent(file + '.sha256')
  noLogs(file)
}
function sync(file: string) {
  const fd = openSync(file, 'r')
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
function checkFile(file: string) {
  const info = lstatSync(file)
  requireSafe(
    info.isFile() && info.nlink === 1 && (info.mode & 0o077) === 0 && realpathSync(file) === file,
    '仅接受受限的独立数据库副本，不接受硬链接或符号链接',
  )
  noLogs(file)
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
  try {
    const h = Buffer.alloc(20)
    requireSafe(
      readSync(fd, h, 0, h.length, 0) === h.length && h[18] === 1 && h[19] === 1,
      '请使用关闭 WAL 的已恢复副本，禁止直接处理业务库',
    )
  } finally {
    closeSync(fd)
  }
  return BigInt(info.size)
}

const prefix = 'enc:v1:'
const wrapped = /^[a-f0-9]{24}\.[A-Za-z0-9_-]{38,}$/
function table(db: DatabaseSync, name: string) {
  return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name)
}
function batches<T>(db: DatabaseSync, query: string, visit: (row: T) => void) {
  const stmt = db.prepare(query + ' LIMIT 200 OFFSET ?')
  for (let offset = 0; ; offset += 200) {
    const rows = stmt.all(offset)
    for (const row of rows) visit(row as T)
    if (rows.length < 200) return
  }
}

function scan(db: DatabaseSync, crypto: Vault, compareKey: Buffer, change: boolean) {
  const counts: Counts = {
    legacy: 0,
    sales: 0,
    notes: 0,
    protected: 0,
    previous: 0,
    plaintext: 0,
    outdatedLookup: 0,
  }
  const tag = crypto.keyTag(crypto.leadKey()) + '.'
  // 仅在同一进程内比较迁移前后内容。禁止输出手机号、明文摘要、记录标识或密钥版本。
  const check = createHmac('sha256', compareKey)
  function visit(value: string, scope: string, legacy = false) {
    if (legacy && value === '') {
      check.update(JSON.stringify([scope, '']))
      return { plain: '', next: '' }
    }
    const encrypted = !legacy || value.startsWith(prefix)
    const payload = legacy ? value.slice(prefix.length) : value
    if (encrypted) {
      requireSafe(wrapped.test(payload), '已有保护字段格式不符，停止处理')
      counts.protected++
      if (!payload.startsWith(tag)) counts.previous++
    } else {
      requireSafe(!/^\s*enc:/i.test(value) && !wrapped.test(value), '发现未知版本的受保护字段')
      counts.plaintext++
    }
    const plain = encrypted ? crypto.open(payload, scope) : value
    check.update(JSON.stringify([scope, plain]))
    if (!change || (encrypted && payload.startsWith(tag))) return { plain, next: value }
    const sealed = crypto.seal(plain, scope)
    requireSafe(crypto.open(sealed, scope) === plain, '新密钥回读失败')
    return { plain, next: (legacy ? prefix : '') + sealed }
  }

  if (table(db, 'consultation_leads')) {
    const follow = db
      .prepare("SELECT 1 FROM pragma_table_info('consultation_leads') WHERE name='follow_note'")
      .get()
    const columns = follow ? 'follow_note' : "'' AS follow_note"
    const write = change
      ? db.prepare(
          'UPDATE consultation_leads SET contact=?,phone=?,note=?' +
            (follow ? ',follow_note=?' : '') +
            ' WHERE pid=? AND id=?',
        )
      : null
    type Legacy = {
      id: string
      pid: string
      contact: string
      phone: string
      note: string
      follow_note: string
    }
    batches<Legacy>(
      db,
      'SELECT id,pid,contact,phone,note,' + columns + ' FROM consultation_leads ORDER BY id',
      (r) => {
        counts.legacy++
        const base = 'legacy/' + r.pid + '/' + r.id + '/'
        const contact = visit(r.contact, base + 'contact', true).next
        const phone = visit(r.phone, base + 'phone', true).next
        const note = visit(r.note, base + 'note', true).next
        const after = visit(r.follow_note, base + 'follow', true).next
        if (r.contact !== contact || r.phone !== phone || r.note !== note || r.follow_note !== after) {
          write?.run(contact, phone, note, ...(follow ? [after] : []), r.pid, r.id)
        }
      },
    )
  }
  if (table(db, 'sales_leads')) {
    type Lead = { id: string; contact: string; company: string; match_key: string; masked: string }
    const update = change ? db.prepare('UPDATE sales_leads SET contact=?,match_key=? WHERE id=?') : null
    batches<Lead>(db, 'SELECT id,contact,company,match_key,masked FROM sales_leads ORDER BY id', (r) => {
      counts.sales++
      const { plain, next } = visit(r.contact, 'phone/' + r.id)
      requireSafe(
        /^1[3-9]\d{9}$/.test(plain) && r.masked === plain.slice(0, 3) + '****' + plain.slice(-4),
        '销售联系方式与掩码不一致',
      )
      const match = crypto.match(plain, r.company)
      if (match !== r.match_key) counts.outdatedLookup++
      if (r.contact !== next || match !== r.match_key) update?.run(next, match, r.id)
    })
    const updateNote = change ? db.prepare('UPDATE sales_notes SET body=? WHERE seq=? AND lead=?') : null
    type Note = { lead: string; seq: number; body: string }
    batches<Note>(db, 'SELECT lead,seq,body FROM sales_notes ORDER BY seq', (r) => {
      counts.notes++
      const { next } = visit(r.body, 'note/' + r.lead)
      if (next !== r.body) updateNote?.run(next, r.seq, r.lead)
    })
  }
  return { counts, signature: check.digest('hex') }
}

export async function convertLeads(mode: Mode, directory: string, sha256: string) {
  requireSafe(['inspect', 'migrate', 'verify'].includes(mode), '无效的离线操作')
  requireSafe(/^[a-f0-9]{64}$/.test(sha256), '请提供独立记录的完整 SHA-256 摘要')
  const dir = privateDirectory(directory)
  const output = join(dir, 'candidate.sqlite')
  const input = mode === 'verify' ? output : join(dir, 'live.sqlite')
  const change = mode === 'migrate'
  if (change) fresh(output)
  const bytes = checkFile(input)
  const stat = statfsSync(dir, { bigint: true })
  requireSafe(stat.bavail * stat.bsize > bytes * 4n + 64n * 1024n * 1024n, '隔离卷空间不足')
  requireSafe((await digest(input)) === sha256, '来源摘要不一致')
  // 共享模块间接依赖 server/db.ts，因此先排除应用 .env，再按需加载。
  const crypto = await import('../server/lead-crypto')
  crypto.leadKey()
  if (process.env.GEO_LEAD_PREVIOUS_KEY) {
    requireSafe(
      !crypto.leadKey().equals(crypto.leadKey(process.env.GEO_LEAD_PREVIOUS_KEY)),
      '新旧密钥不得相同',
    )
  }
  const work = mkdtempSync(join(dir, '.geo-lead-job-'))
  const compareKey = randomBytes(32)
  try {
    const checked = join(work, 'source.sqlite')
    const candidate = join(work, 'live.sqlite')
    copyFileSync(input, checked, constants.COPYFILE_EXCL)
    writeFileSync(checked + '.sha256', sha256 + '\n', { flag: 'wx', mode: 0o600 })
    // 恢复工具验证迁移版本、表结构、会话、分享、环境与完整性，不在源上启用迁移。
    await restoreDatabase(checked, candidate)
    const db = new DatabaseSync(candidate, { readOnly: !change })
    let counts: Counts
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY')
      for (const name of ['quick_visits', 'quick_tasks']) {
        if (table(db, name))
          requireSafe(
            !db.prepare('SELECT 1 FROM ' + name + ' LIMIT 1').get(),
            '请先使用隔离快照排除访客会话与记录',
          )
      }
      if (change) db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE')
      const before = scan(db, crypto, compareKey, change)
      counts = before.counts
      if (change) {
        db.exec('COMMIT; VACUUM')
        const after = scan(db, crypto, compareKey, false)
        requireSafe(after.signature === before.signature, '处理前后线索内容不一致')
        counts = after.counts
      }
      if (mode !== 'inspect') {
        requireSafe(
          !counts.plaintext && !counts.previous && !counts.outdatedLookup,
          '候选库仍存在未迁移记录',
        )
      }
      requireSafe(
        db.prepare('PRAGMA integrity_check(1)').get()?.integrity_check === 'ok' &&
          !db.prepare('PRAGMA foreign_key_check').get(),
        '候选库一致性检查未通过',
      )
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK')
      db.close()
    }
    checkFile(input)
    requireSafe((await digest(input)) === sha256, '操作期间输入发生变化，禁止切换')
    if (!change) return { mode, counts, sha256 }
    checkFile(candidate)
    sync(candidate)
    const result = await digest(candidate)
    fresh(output)
    linkSync(candidate, output)
    sync(dir)
    return { mode, counts, sha256: result }
  } finally {
    compareKey.fill(0)
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const [action, directory, hash, ...extra] = process.argv.slice(2)
  if (!['inspect', 'migrate', 'verify'].includes(action) || !directory || !hash || extra.length) {
    console.error(
      '用法  node --import tsx scripts/legacy-leads.ts <inspect|migrate|verify> <独立目录> <来源摘要>',
    )
    process.exitCode = 2
  } else {
    try {
      console.log(JSON.stringify(await convertLeads(action as Mode, directory, hash)))
    } catch (error) {
      console.error(
        error instanceof OfflineError
          ? error.message
          : '处理失败，请核对隔离副本、权限、版本、授权密钥与校验记录',
      )
      process.exitCode = 1
    }
  }
}
