import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync, readdirSync, mkdirSync, existsSync, statfsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'

if (existsSync('.env')) process.loadEnvFile()
// 兼容未设置商业模式的旧库。显式配置只有精确的 false 才关闭保护。
export const commercialMode = () =>
  process.env.GEO_REQUIRE_ENTITLEMENTS !== undefined && process.env.GEO_REQUIRE_ENTITLEMENTS !== 'false'
export const demoEnabled = () =>
  process.env.ENABLE_DEMO === undefined
    ? process.env.NODE_ENV !== 'production'
    : process.env.ENABLE_DEMO === 'true'
export const secureCookie = () =>
  process.env.SECURE_COOKIE === undefined
    ? process.env.NODE_ENV === 'production'
    : process.env.SECURE_COOKIE !== 'false'
export const dataDir = () => resolve(process.env.DATA_DIR || '.data')
export const uid = (prefix = '') => prefix + randomBytes(12).toString('hex')
export const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
export const json = JSON.stringify
export const day = 86_400_000
export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export function ensure(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new Problem(message, status)
}
export type Realm = 'demo' | 'live'
type Param = SQLInputValue
export class Store {
  sql: DatabaseSync
  constructor(
    public realm: Realm,
    public path = join(dataDir(), realm + '.sqlite'),
  ) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.sql = new DatabaseSync(path, { timeout: 5000 })
    this.sql.function('proof_ok', { deterministic: true }, (raw, digest) =>
      typeof raw === 'string' && sha(raw) === digest ? 1 : 0,
    )
    this.sql.exec(
      'PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; PRAGMA synchronous=NORMAL;',
    )
    try {
      this.transaction(() => {
        this.sql.exec(
          'CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied INTEGER NOT NULL) STRICT',
        )
        const dir = new URL('../db/migrations/', import.meta.url)
        const files = readdirSync(dir)
          .filter((x) => x.endsWith('.sql'))
          .sort()
        const applied = this.all<{ name: string }>('SELECT name FROM migrations ORDER BY name')
        ensure(
          applied.every((row, i) => files[i] === row.name),
          '数据库含未知迁移或迁移历史不完整，请停止升级并核对原版本备份',
        )
        for (const file of files) {
          const script = readFileSync(new URL(file, dir), 'utf8')
          const saved = this.get<{ checksum: string }>('SELECT checksum FROM migrations WHERE name=?', file)
          if (saved) {
            ensure(saved.checksum === sha(script), '迁移文件校验失败 ' + file)
            continue
          }
          this.sql.exec(script)
          this.run('INSERT INTO migrations VALUES (?,?,?)', file, sha(script), Date.now())
        }
        const realmRow = this.get<{ name: string }>('SELECT name FROM realm')
        if (realmRow) ensure(realmRow.name === realm, '禁止混用演示库和正式库')
        else this.run('INSERT INTO realm VALUES (?)', realm)
      })
    } catch (err) {
      this.sql.close()
      throw err
    }
  }
  storage() {
    const value = process.env.GEO_MIN_FREE_MB ?? '256'
    const minimum = /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null
    if (this.path === ':memory:') return { free: null, minimum, ok: true }
    try {
      const { bavail, bsize } = statfsSync(dirname(this.path))
      const free = Math.floor((bavail * bsize) / 1048576)
      return { free, minimum, ok: minimum !== null && free >= minimum }
    } catch {
      return { free: null, minimum, ok: false }
    }
  }
  get<T>(sql: string, ...args: Param[]): T | undefined {
    return this.sql.prepare(sql).get(...args) as T | undefined
  }
  one<T>(sql: string, ...args: Param[]): T {
    const data = this.get<T>(sql, ...args)
    ensure(data, '记录不存在或无权访问', 404)
    return data
  }
  all<T>(sql: string, ...args: Param[]): T[] {
    return this.sql.prepare(sql).all(...args) as T[]
  }
  run(sql: string, ...args: Param[]) {
    return this.sql.prepare(sql).run(...args)
  }
  count(sql: string, ...args: Param[]) {
    return Number(this.one<{ n: number }>(sql, ...args).n)
  }
  transaction<T>(fn: () => T, read = false): T {
    this.sql.exec(read ? 'BEGIN' : 'BEGIN IMMEDIATE')
    try {
      const out = fn()
      ensure(!(out instanceof Promise), '事务中不能等待异步操作')
      this.sql.exec('COMMIT')
      return out
    } catch (e) {
      this.sql.exec('ROLLBACK')
      throw e
    }
  }
  close() {
    this.sql.close()
  }
}
