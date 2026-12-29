import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Database, SqlValue } from 'sql.js'
import { randomBytes } from './crypto'

// 静态演示库始终是合成数据，不读取服务器的商业配置。
export const commercialMode = () => false
export const uid = (prefix = '') => prefix + randomBytes(12).toString('hex')
const encoder = new TextEncoder()
export const sha = (s: string | Uint8Array) =>
  bytesToHex(sha256(typeof s === 'string' ? encoder.encode(s) : s))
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
export function ensure(b: unknown, message: string, status = 400): asserts b {
  if (!b) throw new Problem(message, status)
}

declare const GEO_MIGRATIONS: { name: string; checksum: string; sql: string }[]

// 使用与服务器相同的迁移、参数化查询和业务服务。只允许由构建脚本创建的演示库。
export class Store {
  readonly realm = 'demo' as const
  readonly path = 'browser:demo'
  readonly sql = {
    prepare: (s: string) => ({
      get: (...args: SqlValue[]) => this.get(s, ...args),
      all: (...args: SqlValue[]) => this.all(s, ...args),
    }),
  }
  dirty = false
  constructor(private conn: Database) {
    this.activate()
    ensure(this.get<{ name: string }>('SELECT name FROM realm')?.name === 'demo', '演示数据格式错误')
    ensure(!this.get('SELECT id FROM users WHERE password IS NOT NULL'), '公开演示禁止使用密码账号')
    if (typeof GEO_MIGRATIONS !== 'undefined') this.migrate(GEO_MIGRATIONS)
  }
  // 只升级旧浏览器中已经保存的合成练习库，失败回滚，绝不用新样本覆盖。
  migrate(scripts: { name: string; checksum: string; sql: string }[]) {
    this.transaction(() => {
      for (const { name, checksum, sql } of scripts) {
        const applied = this.get<{ checksum: string }>('SELECT checksum FROM migrations WHERE name=?', name)
        if (applied) {
          ensure(applied.checksum === checksum, '演示库迁移版本不一致，请保留当前记录')
          continue
        }
        ensure(sha(sql) === checksum, '演示库升级校验失败')
        this.conn.exec(sql)
        this.run('INSERT INTO migrations VALUES(?,?,?)', name, checksum, Date.now())
      }
    })
  }
  private activate() {
    this.conn.exec('PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON')
    this.conn.create_function('proof_ok', (raw: SqlValue, hash: SqlValue) =>
      Number(typeof raw === 'string' && sha(raw) === hash),
    )
  }
  get<T>(s: string, ...params: SqlValue[]) {
    const st = this.conn.prepare(s)
    try {
      st.bind(params)
      return st.step() ? (st.getAsObject() as T) : undefined
    } finally {
      st.free()
    }
  }
  one<T>(s: string, ...params: SqlValue[]) {
    const result = this.get<T>(s, ...params)
    ensure(result, '记录不存在或无权访问', 404)
    return result
  }
  all<T>(s: string, ...params: SqlValue[]) {
    const st = this.conn.prepare(s)
    try {
      const out: T[] = []
      st.bind(params)
      while (st.step()) out.push(st.getAsObject() as T)
      return out
    } finally {
      st.free()
    }
  }
  count(s: string, ...params: SqlValue[]) {
    return Number(this.one<{ n: number }>(s, ...params).n)
  }
  run(s: string, ...params: SqlValue[]) {
    this.conn.run(s, params)
    const changes = this.conn.getRowsModified()
    if (changes > 0) this.dirty = true
    return { changes }
  }
  transaction<T>(fn: () => T, read = false) {
    const state = this.dirty
    this.conn.exec(read ? 'BEGIN' : 'BEGIN IMMEDIATE')
    try {
      const v = fn()
      ensure(!(v instanceof Promise), '事务中不能等待异步操作')
      this.conn.exec('COMMIT')
      return v
    } catch (err) {
      this.conn.exec('ROLLBACK')
      this.dirty = state
      throw err
    }
  }
  bytes() {
    const bytes = this.conn.export()
    // sql.js 导出后重新打开文件，自定义校验函数和连接选项需要重新注册。
    this.activate()
    return bytes
  }
  close() {
    this.conn.close()
  }
}
