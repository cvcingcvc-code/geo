import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import initSqlJs from 'sql.js'
import { Store, sha } from '../netlify-demo/database'

test('旧浏览器已有的练习企业可原地迁移、重复加载，脚本异常时事务回滚', async () => {
  const dir = new URL('../db/migrations/', import.meta.url)
  const files = readdirSync(dir)
    .filter((s) => s.endsWith('.sql'))
    .sort()
    .map((name) => {
      const sql = readFileSync(new URL(name, dir), 'utf8')
      return { name, sql, checksum: sha(sql) }
    })
  const SQL = await initSqlJs()
  const conn = new SQL.Database()
  conn.exec(
    'CREATE TABLE migrations(name TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied INTEGER NOT NULL)',
  )
  for (const item of files.filter((x) => parseInt(x.name, 10) <= 7)) {
    conn.exec(item.sql)
    conn.run('INSERT INTO migrations VALUES(?,?,0)', [item.name, item.checksum])
  }
  conn.exec(
    "INSERT INTO realm VALUES('demo');INSERT INTO projects VALUES('existing','旧演示档案',150,'{}',1,1)",
  )
  const upgrades = files.filter((x) => parseInt(x.name, 10) >= 8)
  const store = new Store(conn)
  assert.throws(
    () => store.migrate([...upgrades, { name: 'broken', sql: '', checksum: 'bad' }]),
    /校验失败/,
  )
  assert.equal(store.count('SELECT count(*) n FROM migrations'), 7)
  store.migrate(upgrades)
  assert.equal(store.dirty, true)
  const reloaded = new Store(new SQL.Database(store.bytes()))
  store.close()
  reloaded.migrate(upgrades)
  assert.equal(reloaded.count('SELECT count(*) n FROM migrations'), files.length)
  assert.equal(
    reloaded.one<{ name: string }>('SELECT name FROM projects WHERE id=?', 'existing').name,
    '旧演示档案',
  )
  assert.equal(reloaded.count('SELECT count(*) n FROM delivery_runs'), 0)
  assert.equal(reloaded.count('SELECT count(*) n FROM wordbank_batches'), 0)
  assert.deepEqual(reloaded.all('PRAGMA foreign_key_check'), [])
  assert.equal(reloaded.dirty, false)
  reloaded.close()
})
