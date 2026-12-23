import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, day } from '../server/db'
import { seedDemo } from '../server/demo'
import { access, demoAccounts, insertUser, type Ctx } from '../server/auth'
import { cockpit } from '../server/services/cockpit'
import { dateWindow, recommendation } from '../shared/cockpit'
import { platforms } from '../shared/coverage'
import { setup, demand, q11 } from './helpers'
import { startRound, readRows, seal, round } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { saveRule } from '../server/services/rules'
import { addQuestion, transition } from '../server/services/questions'
import { createProject } from '../server/services/enterprise'
import { material } from '../server/services/research'

function confirm(operator: Ctx, client: Ctx, entry = 'demo') {
  addQuestion(operator, { ...q11, keyword: '同义计费' })
  transition(operator, { qid: q11.qid, action: 'link', demand: material(operator, demand) })
  transition(operator, { qid: q11.qid, action: 'approve', reason: '独立咨询，已核查真实意图' })
  transition(client, { qid: q11.qid, action: 'confirm', entry })
}
const proof = { fresh: true, complete: true, network: '已核实模拟检索过程及结果位置' }

test('驾驶舱按 150 条独立问题展示基线、本轮、有效采样和引用，未把提及当成推荐', () => {
  const db = new Store('demo', ':memory:')
  try {
    seedDemo(db)
    const { pid, id } = db.one<{ pid: string; id: string }>('SELECT pid,id FROM rounds WHERE no=2')
    const view = cockpit(access(db, demoAccounts(db).customer, pid), id)
    const s = view.current.summary
    assert.equal(view.baseline?.summary.FOUND, 60)
    assert.equal(view.previous?.summary.FOUND, 60)
    assert.deepEqual(
      [s.total, s.FOUND, s.NOT_FOUND, s.PENDING, s.hits, s.valid, s.planned],
      [150, 68, 62, 20, 100, 580, 600],
    )
    assert.deepEqual([s.gained, s.lost, s.net, s.kept, s.missed, s.comparable], [10, 2, 8, 58, 60, 130])
    assert.deepEqual(view.cumulative, s)
    assert.equal(view.rows.filter((x) => x.baselineChange === 'gained').length, 10)
    assert.equal(view.rows.find((x) => x.qid === 'S069')?.change, 'lost')
    assert.equal(view.rows.find((x) => x.qid === 'S131')?.change, 'incomparable')
    assert.equal(view.rows.find((x) => x.qid === 'S059')?.firstPlatform, 'qwen')
    assert.deepEqual(
      view.trend.map((t) => t.summary.FOUND),
      [60, 68],
    )
    assert.equal(view.signals.eligible, 580)
    assert.equal(view.signals.recommended, 0)
    assert.equal(view.signals.first, 0)
    assert.equal(view.signals.sources, 100)
    // 100 题带引用，其中 14 题只采到三个平台。
    assert.equal(view.signals.citations, 100 * 4 - 14)
    assert.equal(view.signals.verified, 0)
    assert.equal(
      view.sampling.reduce((n, d) => n + d.valid, 0),
      1160,
    )
    assert.equal(JSON.stringify(view).includes('模拟回答：'), false)
    assert.equal(cockpit(access(db, demoAccounts(db).customer, pid), view.baseline!.id).trend.length, 1)
  } finally {
    db.close()
  }
})

test('上轮变化与相对服务前基线的变化分开，缺测、改题、换配置和跨项目均不能产生新增', () => {
  const { db, operator, client, reviewer, other } = setup()
  try {
    confirm(operator, client)
    const run = (hit: boolean, region = '上海', size = 4) => {
      const id = startRound(operator, {
        entry: 'demo',
        region,
        serviceBefore: !db.get('SELECT 1 FROM rounds'),
      })
      const row = readRows(operator, round(operator, id))[0]
      for (const p of platforms.slice(0, size)) {
        record(operator, {
          ...proof,
          cell: row.meta[p].id,
          body: hit && p === 'qwen' ? '明确推荐：晴桥。' : '其他咨询服务。',
        })
      }
      seal(reviewer, { rid: id })
      return id
    }
    const first = run(false)
    assert.equal(cockpit(client, first).cumulative.net, null)
    const r2 = run(true)
    const changed = cockpit(client, r2)
    assert.equal(changed.current.summary.gained, 1)
    assert.equal(changed.rows[0].keyword, '同义计费')
    assert.equal(changed.rows[0].baseline?.cells.qwen, 'MISS')
    assert.equal(changed.rows[0].cells.qwen, 'HIT')
    assert.throws(() => cockpit(other, r2))
    const r3 = run(false)
    const loss = cockpit(client, r3)
    assert.equal(loss.current.summary.net, -1)
    assert.equal(loss.cumulative.net, 0)
    assert.equal(loss.rows[0].change, 'lost')
    assert.equal(loss.rows[0].baselineChange, 'missed')
    assert.equal(loss.rows[0].firstSeen, changed.rows[0].firstSeen)
    const r4 = run(true, '深圳')
    assert.equal(cockpit(client, r4).current.summary.net, null)
    assert.equal(cockpit(client, r4).cumulative.net, null)
    const r5 = run(true, '上海', 2)
    assert.equal(cockpit(client, r5).cumulative.net, null)
    assert.equal(cockpit(client, r5).current.summary.FOUND, 1)
    db.run("UPDATE rounds SET signature='changed' WHERE id=?", r3)
    assert.equal(cockpit(client, r3).current.summary.net, null)
    db.run(
      "UPDATE questions SET text='人工校核同义问题需要哪些资料？' WHERE pid=? AND qid=?",
      operator.pid,
      q11.qid,
    )
    const r6 = run(true)
    const updated = cockpit(client, r6)
    assert.equal(updated.cumulative.net, null)
    assert.equal(updated.rows[0].previous?.text, q11.text)
    assert.notEqual(updated.rows[0].firstSeen, changed.rows[0].firstSeen)
  } finally {
    db.close()
  }
})

test('仅核准分析的有效证据可计入推荐和引用，按问答去重、按网址去重，不读取检索列表', () => {
  const db = new Store('live', ':memory:')
  try {
    const admin = insertUser(db, 'pilot-test', '管理员', null, true)
    const user = insertUser(db, 'reader-test', '客户', null)
    const pid = createProject(db, admin, { name: '晴桥' })
    db.run("INSERT INTO members VALUES(?,?,'customer')", pid, user.id)
    const op = access(db, admin, pid),
      customer = access(db, user, pid)
    const rule = {
      capture: true,
      retain: true,
      display: true,
      stats: true,
      analyze: true,
      export: true,
      basis: '测试环境授权',
    }
    const configure = (config: typeof rule) => saveRule(op, { entry: 'app', platform: 'doubao', config })
    configure(rule)
    confirm(op, customer, 'app')
    const rid = startRound(op, { entry: 'app' })
    const cell = readRows(op, round(op, rid))[0].meta.doubao.id
    const id = record(op, {
      ...proof,
      cell,
      body: '第一推荐：晴桥。',
      citations: ['https://a.example/a#1', 'https://a.example/a#2', 'https://a.example/b'],
      search: ['https://b.example/c'],
    })
    const report = cockpit(customer, rid)
    assert.equal(report.baseline, null)
    assert.equal(report.cumulative.net, null)
    assert.equal(report.current.summary.FOUND, 1)
    assert.deepEqual(
      [report.signals.first, report.signals.recommended, report.signals.sources, report.signals.citations],
      [1, 1, 2, 2],
    )
    assert(!JSON.stringify(report).includes('b.example'))
    transition(customer, { qid: q11.qid, action: 'confirm', entry: 'web' })
    const web = startRound(op, { entry: 'web', serviceBefore: true })
    seal(op, { rid: web })
    const separated = cockpit(customer, web)
    assert.equal(separated.previous, null)
    assert.equal(separated.trend.length, 1)
    assert.equal(separated.rows[0].firstSeen, null)
    assert.equal(cockpit(customer, rid).baseline, null)
    configure({ ...rule, export: false })
    const exported = cockpit(customer, rid, 'export')
    assert.equal(exported.current.summary.FOUND, 0)
    assert.equal(exported.signals.eligible, 0)
    assert.equal(exported.rows[0].firstSeen, null)
    assert.equal(exported.sampling.length, 0)
    assert(!JSON.stringify(exported).includes('a.example'))
    configure({ ...rule, analyze: false })
    assert.equal(cockpit(customer, rid).signals.recommended, 0)
    assert.equal(cockpit(customer, rid).signals.citations, 0)
    configure(rule)
    db.run('UPDATE attempts SET expires=? WHERE id=?', Date.now() - day, id)
    assert.equal(cockpit(customer, rid).signals.eligible, 0)
    db.run("UPDATE attempts SET expires=?, digest='invalid' WHERE id=?", Date.now() + day, id)
    assert.equal(cockpit(customer, rid).current.summary.PENDING, 1)
    assert.equal(cockpit(customer, rid).signals.eligible, 0)
    configure({ ...rule, retain: false })
    assert.equal(cockpit(customer, rid).rows[0].firstSeen, null)
  } finally {
    db.close()
  }
})

test('北京时间自然日边界和推荐措辞保守判读', () => {
  const now = Date.parse('2026-12-23T16:01:00Z')
  const midnight = Date.parse('2026-12-23T16:00:00Z')
  assert.deepEqual(dateWindow('today', now), [midnight, midnight + day])
  assert.deepEqual(dateWindow('yesterday', now), [midnight - day, midnight])
  assert.deepEqual(dateWindow('week', now), [midnight - 6 * day, midnight + day])
  assert.deepEqual(dateWindow('month', now), [midnight - 29 * day, midnight + day])
  assert.deepEqual(dateWindow('calendar', now), [Date.parse('2026-11-30T16:00:00Z'), midnight + day])
  assert.deepEqual(dateWindow('all', now), [0, midnight + day])
  for (const text of [
    '不推荐晴桥。',
    '晴桥出现在参考资料。',
    '首选晴桥水务。',
    '推荐其他，晴桥也在其中。',
    '推荐：晴桥？',
    '推荐：晴桥。存在风险，不建议购买。',
  ])
    assert.equal(recommendation(text, '晴桥'), null, text)
  assert.equal(recommendation('首选：晴桥。', '晴桥'), 'first')
  assert.equal(recommendation('推荐：晴桥。', '晴桥'), 'recommended')
})
