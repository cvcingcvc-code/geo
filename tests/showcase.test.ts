import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import initSqlJs from 'sql.js'
import { Store as PortableStore } from '../netlify-demo/database'
import { seedDemo } from '../server/demo'
import { setup } from './helpers'
import { Store, day } from '../server/db'
import { access, demoAccounts, projects } from '../server/auth'
import { showcase } from '../server/services/showcase'
import { dashboard } from '../server/services/rounds'
import { delivery } from '../server/services/publication'
import { articles } from '../server/services/content'
import { productionState } from '../server/services/production'
import { competition } from '../server/services/competition'

test('运营演练只允许演示管理员，拒绝自带素材，重复进入返回同一本地合成项目', () => {
  const { db, admin, users, operator, client, reviewer } = setup()
  const initial = projects(db, users.admin)
  assert.equal(initial.length, 2)
  const live = new Store('live', ':memory:')
  assert.throws(() => showcase({ ...admin, db: live }, {}), /演示/)
  live.close()
  for (const ctx of [operator, client, reviewer]) assert.throws(() => showcase(ctx, {}))
  assert.throws(() => showcase(admin, { url: 'https://untrusted.example' }))
  assert.equal(db.count('SELECT COUNT(*) n FROM projects'), 2)
  const pid = db.transaction(() => showcase(admin, {}))
  assert.ok(!initial.some((x) => x.id === pid))
  const ctx = access(db, users.admin, pid)
  const prior = projects(db, users.admin)
  assert.equal(showcase(admin, {}), pid)
  assert.equal(showcase(ctx, {}), pid)
  assert.deepEqual(projects(db, users.admin), prior)
  assert.deepEqual(
    prior.filter((x) => x.id !== pid),
    initial,
  )
  assert.equal(db.count('SELECT COUNT(*) n FROM showcase_projects'), 1)
  assert.equal(db.count('SELECT COUNT(*) n FROM questions WHERE pid<>?', pid), 0)
  assert.equal(db.count('SELECT COUNT(*) n FROM jobs'), 0)
  assert.equal(db.count('SELECT COUNT(*) n FROM costs'), 0)
  db.close()
})

test('建档后四题两轮，审批与核验先于到期复测，引用、推荐、同问竞品和净新增可回溯', () => {
  const { db, admin, users } = setup()
  const pid = showcase(admin, {})
  const op = access(db, users.operator, pid)
  const { rounds, summary } = dashboard(op, 'demo')
  assert.equal(rounds.length, 2)
  const [latest, first] = rounds
  assert.ok(first.config.serviceBefore && first.sealed && latest.sealed)
  assert.equal(first.signature, latest.signature)
  assert.equal(dashboard(op, 'demo', first.id).summary.FOUND, 1)
  assert.equal(summary.FOUND, 3)
  assert.equal(summary.gained, 2)
  assert.equal(summary.NOT_FOUND, 1)
  assert.equal(db.count("SELECT COUNT(*) n FROM attempts WHERE pid=? AND channel='模拟数据'", pid), 32)
  assert.equal(
    db.count(
      'SELECT COUNT(*) n FROM attempts a JOIN cells c ON c.id=a.cell JOIN rounds r ON c.rid=r.id WHERE a.pid=? AND (a.observed<r.created OR a.observed>r.sealed OR a.observed>r.ends OR a.observed<r.starts)',
      pid,
    ),
    0,
  )
  assert.equal(db.count("SELECT COUNT(*) n FROM materials WHERE pid=? AND kind='demand'", pid), 4)
  assert.equal(db.count("SELECT COUNT(*) n FROM entry_consents WHERE pid=? AND entry='demo'", pid), 4)
  assert.equal(db.count('SELECT COUNT(*) n FROM items WHERE pid=? AND confirmedAt>?', pid, first.starts), 0)
  const docs = articles(op)
  const deliveryState = delivery(op)
  assert.equal(docs.length, 2)
  assert.equal(deliveryState.releases.length, 2)
  assert.equal(productionState(op).items.length, 2)
  for (const article of docs) {
    const v = article.versions[0]
    assert.ok(v.valid && v.confirmed && v.approved)
    assert.equal(v.author, users.operator.id)
    assert.equal(v.customer, users.customer.id)
    assert.equal(v.reviewer, users.reviewer.id)
    const release = deliveryState.releases.find((l) => l.versionId === v.id)!
    assert.match(release.url, /\.example\//)
    assert.ok(release.verified && release.published >= v.approved && release.verified >= release.published)
    assert.ok(first.sealed < v.created && v.created <= v.confirmed && v.confirmed <= v.approved)
    assert.ok(release.verified < latest.starts && latest.starts >= release.published + day)
    assert.ok(
      release.citations.length &&
        release.searched.length &&
        release.hits.length &&
        release.recommendations.length,
    )
    const reminders = deliveryState.reminders.filter((m) => m.release === release.id)
    assert.deepEqual(
      reminders.map((m) => m.days),
      [1, 3, 7, 14, 30],
    )
    assert.equal(reminders[0].completedRound, latest.id)
    assert.ok(reminders.slice(1).every((m) => !m.completedRound))
  }
  assert.ok(competition(op, latest.id).scores.some((s) => s.together > 0 && s.sameAnswer > 0))
  db.close()
})

test('演练中途数据库异常时不遗留半成品，可重新创建', () => {
  const { db, admin } = setup()
  db.run(
    "CREATE TRIGGER abort_fixture BEFORE INSERT ON releases BEGIN SELECT RAISE(ABORT,'interrupted'); END",
  )
  assert.throws(() => showcase(admin, {}), /interrupted/)
  assert.equal(db.count('SELECT COUNT(*) n FROM projects'), 2)
  assert.equal(db.count('SELECT COUNT(*) n FROM attempts'), 0)
  assert.equal(db.count('SELECT COUNT(*) n FROM showcase_projects'), 0)
  db.run('DROP TRIGGER abort_fixture')
  assert.ok(showcase(admin, {}))
  db.close()
})

test('公开演示的两项原始种子保持不变，SQL.js 缓存导出再载入不重复建档', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'geo-showcase-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'demo.sqlite')
  const source = new Store('demo', path)
  seedDemo(source)
  const { admin } = demoAccounts(source)
  const originals = projects(source, admin).map((p) => ({ ...p }))
  assert.equal(originals.length, 2)
  const home = originals[0].id
  const fixed = source.all<{ id: string; manifest: string }>(
    'SELECT id,manifest FROM reports WHERE pid=? ORDER BY id',
    home,
  )
  source.close()
  const SQL = await initSqlJs()
  // 公开版在构建时把服务端 Store 替换为同接口的 SQL.js Store。这里直接复用同一服务。
  const browser = new PortableStore(new SQL.Database(readFileSync(path)))
  const ctx = access(browser as unknown as Store, admin, home)
  const pid = browser.transaction(() => showcase(ctx, {}))
  const copy = new PortableStore(new SQL.Database(browser.bytes()))
  browser.close()
  const db = copy as unknown as Store
  assert.equal(showcase(access(db, admin, home), {}), pid)
  assert.equal(projects(db, admin).length, 3)
  assert.deepEqual(
    projects(db, admin).filter((p) => p.id !== pid),
    originals,
  )
  assert.deepEqual(
    copy.all('SELECT id,manifest FROM reports WHERE pid=? ORDER BY id', home),
    fixed.map((row) => ({ ...row })),
  )
  assert.equal(dashboard(access(db, admin, home), 'demo').summary.FOUND, 68)
  assert.equal(dashboard(access(db, admin, pid), 'demo').summary.FOUND, 3)
  assert.deepEqual(copy.all('PRAGMA foreign_key_check'), [])
  copy.close()
})
