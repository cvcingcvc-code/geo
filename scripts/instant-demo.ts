import type { Store } from '../server/db'
import type { Identity } from '../server/app'
import type { Workspace } from '../server/commands'
import type { Detail } from '../server/services/evidence'

// 构建器进入隔离目录后才导入本模块，避免服务器模块读取工作区 .env。
const assert: typeof import('node:assert/strict') = (await import('node:assert/strict')).default
const { access, demoAccounts, projects } = await import('../server/auth')
const { workspace } = await import('../server/commands')
const { samplingProgress } = await import('../server/services/progress')
const { cockpit } = await import('../server/services/cockpit')
const { dashboard } = await import('../server/services/rounds')
const { detail } = await import('../server/services/evidence')

function encode(value: unknown) {
  const json = JSON.stringify(value)
  assert(
    !/"(?:password|token|access_token|sessionToken|apiKey|authorization)"\s*:|[?&]token=|Bearer\s/i.test(
      json,
    ),
    '演示快照包含敏感字段',
  )
  return json.replaceAll('<', '\\u003c').replaceAll('&', '\\u0026')
}

export function instantDemo(db: Store): { boot: string; evidence: string } {
  assert.equal(db.path, ':memory:')
  assert.equal(db.realm, 'demo')
  assert.equal(db.one<{ name: string }>('SELECT name FROM realm').name, 'demo')
  assert.deepEqual(
    db.all<{ username: string }>('SELECT username FROM users ORDER BY username').map((x) => x.username),
    ['demo.admin', 'demo.customer', 'demo.operator', 'demo.reviewer'],
  )
  assert.equal(db.count('SELECT count(*) n FROM users WHERE password IS NOT NULL'), 0)
  for (const table of [
    'sessions',
    'attachments',
    'shares',
    'jobs',
    'costs',
    'receipts',
    'releases',
    'feedback',
    'revisions',
  ])
    assert.equal(db.count('SELECT count(*) n FROM ' + table), 0, table)
  assert.equal(db.count("SELECT count(*) n FROM rounds WHERE entry='demo' AND sealed IS NOT NULL"), 2)
  assert.equal(db.count('SELECT count(*) n FROM rounds'), 2)
  assert.equal(db.count('SELECT count(*) n FROM cells'), 1200)
  assert.equal(db.count('SELECT count(*) n FROM attempts'), 1160)
  assert.equal(db.count("SELECT count(*) n FROM attempts WHERE channel='模拟数据'"), 1160)

  const user = demoAccounts(db).admin
  const session: Identity = { user, demo: true, demoEnabled: true, projects: projects(db, user) }
  assert.deepEqual(
    session.projects.map((p) => p.name),
    ['青岚数字科技', '云溪咨询 · 练习项目'],
  )
  const workspaces: Record<string, Workspace> = Object.create(null)
  const dashboards: Record<string, ReturnType<typeof cockpit>> = Object.create(null)
  const prior: Record<string, Partial<Workspace>> = Object.create(null)
  const cells: Record<string, Omit<Detail, 'r' | 'rule'>> = Object.create(null)
  for (const { id: pid } of session.projects) {
    const ctx = access(db, user, pid)
    const state = workspace(ctx, { entry: 'demo' })
    workspaces[pid] = state
    for (const round of state.rounds) {
      assert.equal(round.entry, 'demo')
      dashboards[round.id] = cockpit(ctx, round.id)
      if (round.id !== state.round?.id) {
        const past = dashboard(ctx, 'demo', round.id)
        prior[round.id] = { ...past, progress: samplingProgress(ctx, past) }
      }
    }
    for (const { id } of db.all<{ id: string }>('SELECT id FROM cells WHERE pid=?', pid)) {
      const { cell, attempts, revisions, rule, r } = detail(ctx, id)
      assert.equal(r.entry, 'demo')
      assert.deepEqual(rule, state.rules[cell.platform])
      assert(attempts.every((a) => a.channel === '模拟数据' && !a.attachment && a.status === '校验通过'))
      cells[id] = { cell, attempts, revisions }
    }
  }
  assert.equal(Object.keys(cells).length, 1200)
  assert.equal(Object.keys(prior).length, 1)
  return { boot: encode({ session, workspaces, prior, dashboards }), evidence: encode(cells) }
}
