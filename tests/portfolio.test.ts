import { saveRule } from '../server/services/rules'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, day } from '../server/db'
import { access, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { seedDemo } from '../server/demo'
import { demoAccounts } from '../server/auth'
import { parse } from 'csv-parse/sync'
import { flags } from '../shared/portfolio'
import { portfolio, exportPortfolio } from '../server/services/portfolio'
import { localJob, settle } from '../server/agents/queue'
import { beijingDay } from '../shared/cockpit'
import { addQuestion, transition } from '../server/services/questions'
import { record } from '../server/services/evidence'
import { material } from '../server/services/research'
import { readRows, startRound, round, seal } from '../server/services/rounds'
import { platforms } from '../shared/coverage'
import { demand, q11, setup } from './helpers'

test('多客户运营视图仅返回当前获授权运营的项目，拒绝失效角色、停用账号及其他入口', () => {
  const db = new Store('live', ':memory:')
  try {
    const admin = insertUser(db, 'boss', '管理员', null, true)
    const staff = insertUser(db, 'mixed', '跨项目成员', null)
    const make = (name: string) => createProject(db, admin, { name, contact: '不可输出的联系人' })
    const first = make('可运营'),
      second = make('辅助项目'),
      client = make('仅客户权限'),
      reviewer = make('仅审核权限'),
      hidden = make('从未授权')
    for (const [pid, role] of [
      [first, 'operator'],
      [second, 'operator'],
      [client, 'customer'],
      [reviewer, 'reviewer'],
    ]) {
      db.run('INSERT INTO members VALUES(?,?,?)', pid, staff.id, role)
    }
    const ctx = access(db, staff, first)
    const self = portfolio(ctx, 'app')
    assert.deepEqual(self.items.map((x) => x.id).sort(), [first, second].sort())
    assert(!JSON.stringify(self).includes(hidden))
    assert(!JSON.stringify(self).includes('不可输出'))
    assert.equal(portfolio(access(db, admin, hidden), 'api').items.length, 5)
    assert.throws(() => portfolio(access(db, staff, client), 'app'))
    assert.throws(() => portfolio(access(db, staff, reviewer), 'app'))
    assert.throws(() => portfolio(ctx, 'demo'))
    assert.throws(() => portfolio(ctx, 'whatever'))
    const req = { filter: 'all', term: '', ids: [first, second] }
    assert.throws(() => exportPortfolio(ctx, 'app', { ...req, ids: [first, hidden] }))
    assert.throws(() => exportPortfolio(ctx, 'app', { ...req, ids: [first, first] }))
    assert.throws(() => exportPortfolio(ctx, 'app', { ...req, filter: 'loss' }))
    assert.throws(() => exportPortfolio(access(db, staff, client), 'app', req))
    assert.equal(db.count("SELECT count(*) n FROM audit WHERE action='导出运营跟进清单'"), 0)
    db.run('UPDATE projects SET name=? WHERE id=?', '＝可运营,"样本"', first)
    const sheet = exportPortfolio(ctx, 'app', req)
    assert.equal(sheet.count, 2)
    const list = parse(sheet.csv, { columns: true, bom: true }) as Record<string, string>[]
    assert.equal(list[0]['企业'], '\'＝可运营,"样本"')
    assert.equal(list[0]['已覆盖'], '')
    assert.equal(list[1]['累计净新增'], '')
    assert(!sheet.csv.includes('不可输出'))
    assert(!sheet.csv.includes('仅客户'))
    assert.equal(db.count("SELECT count(*) n FROM audit WHERE action='导出运营跟进清单'"), 2)
    assert.equal(exportPortfolio(ctx, 'app', { ...req, ids: [second], term: '辅助' }).count, 1)
    db.run('DELETE FROM members WHERE pid=?', second)
    assert.throws(() => exportPortfolio(ctx, 'app', req), /范围或权限已变化/)
    assert.equal(portfolio(ctx, 'web').items.length, 1)
    db.run("UPDATE members SET role='customer' WHERE pid=?", first)
    assert.throws(() => portfolio(ctx, 'web'))
    db.run("UPDATE members SET role='operator' WHERE pid=?", first)
    db.run('UPDATE users SET active=0 WHERE id=?', staff.id)
    assert.throws(() => portfolio(ctx, 'app'))
  } finally {
    db.close()
  }
})

test('合同按入口签认，比较仅取正式基线和最新轮。部分回答、配置变化、改题及跨入口不计增长', () => {
  const { db, operator, client, reviewer, pid } = setup()
  try {
    const row = () => portfolio(operator, 'demo').items.find((x) => x.id === pid)!
    assert.equal(row().coverage, null)
    assert.equal(row().missing, 150)
    assert.throws(() => portfolio(operator, 'web'))
    addQuestion(operator, q11)
    transition(operator, { qid: q11.qid, action: 'link', demand: material(operator, demand) })
    transition(operator, { qid: q11.qid, action: 'approve', reason: '核验合成意图和需求记录' })
    transition(client, { qid: q11.qid, action: 'confirm', entry: 'demo' })
    const run = (hit: boolean, region = '上海', count = 4) => {
      const rid = startRound(operator, { entry: 'demo', serviceBefore: !row().coverage, region })
      const r = readRows(operator, round(operator, rid))[0]
      for (const p of platforms.slice(0, count))
        record(operator, {
          fresh: true,
          complete: true,
          network: '已核实模拟检索过程及结果位置',
          cell: r.meta[p].id,
          body: hit && p === 'doubao' ? '正文提到了晴桥。' : '其他服务。',
        })
      seal(reviewer, { rid })
      return rid
    }
    run(false)
    assert.equal(row().coverage?.net, null)
    run(true)
    let view = row()
    assert.equal(view.confirmed, 1)
    assert.equal(view.missing, 149)
    assert.equal(view.coverage?.baseline, 0)
    assert.equal(view.coverage?.FOUND, 1)
    assert.equal(view.coverage?.gained, 1)
    assert.equal(view.coverage?.net, 1)
    assert(!JSON.stringify(view).includes('正文提到'))
    const incomplete = run(true, '上海', 1)
    view = row()
    assert.equal(view.coverage?.id, incomplete)
    assert.equal(view.coverage?.valid, 1)
    assert.equal(view.coverage?.net, null)
    run(true, '深圳')
    assert.equal(row().coverage?.comparable, 0)
    db.run("UPDATE questions SET text='修改后的采购清单要怎么确认？' WHERE pid=?", pid)
    run(true)
    assert.equal(row().coverage?.net, null)
    const active = startRound(operator, { entry: 'demo' })
    assert.equal(row().coverage?.id, active)
    assert.equal(row().coverage?.sealed, null)
    assert.equal(row().coverage?.PENDING, 1)
    assert.equal(row().coverage?.net, null)
    const now = Date.now()
    db.run("INSERT INTO articles VALUES('a',?,'站点',1,?,?)", pid, now, now)
    db.run(
      "INSERT INTO versions VALUES('v',?,'a',1,'演练','合成文章','[]','local',?,?,NULL,NULL,NULL,NULL,NULL)",
      pid,
      operator.user.id,
      now,
    )
    db.run(
      "INSERT INTO releases VALUES('l',?,'v','https://example.invalid/','站点','记录',?,?,?,?,NULL,NULL)",
      pid,
      now,
      now,
      operator.user.id,
      now,
    )
    db.run("INSERT INTO reminders VALUES('m',?,'l',?,7,?,NULL,'')", pid, incomplete, now - 1)
    db.run(
      "INSERT INTO retest_dispatches VALUES('m',?,?,0,0,0,'blocked',NULL,'',?)",
      pid,
      operator.user.id,
      now,
    )
    assert.equal(row().retests.due, 1)
    assert.equal(row().retests.blocked, 1)
    db.run("UPDATE reminders SET completedRound=? WHERE id='m'", incomplete)
    assert.equal(row().retests.due, 0)
    assert.equal(row().retests.blocked, 0)
  } finally {
    db.close()
  }
})

test('区分今天的预占、已核实账款和跨日待核账，并按北京时间自然日识别到期项目', () => {
  const { db, operator, admin, pid } = setup()
  try {
    const dayString = (days: number) =>
      new Date(beijingDay(Date.now()) + day * days + 8 * 3600000).toISOString().slice(0, 10)
    const row = () => portfolio(operator, 'demo').items.find((x) => x.id === pid)!
    const date = (days: number) =>
      db.run("UPDATE projects SET profile=json_set(profile,'$.end',?) WHERE id=?", dayString(days), pid)
    assert.equal(row().daysLeft, null)
    date(-1)
    assert.equal(row().daysLeft, -1)
    date(0)
    assert.equal(row().daysLeft, 0)
    date(30)
    assert.equal(row().daysLeft, 30)
    const create = (agent: string, status: string, cents: number, when: number) => {
      const id = localJob(operator, { agent })
      db.run('UPDATE jobs SET status=? WHERE id=?', status, id)
      db.run(
        "INSERT INTO costs VALUES(?,?,?,?,?,?,'attempted')",
        id,
        pid,
        operator.user.id,
        id,
        cents,
        when,
      )
      return id
    }
    const current = create('A', 'done', 150, Date.now())
    const old = create('B', 'uncertain', 90, Date.now() - day)
    create('D', 'failed', 100, Date.now())
    settle(admin, { id: current, cents: 120, reference: '合成流水-1' })
    const view = row()
    assert.equal(view.cost.todayReserved, 250)
    assert.equal(view.cost.todayActual, 120)
    assert.equal(view.cost.unchecked, 2)
    assert.equal(view.cost.outstanding, 190)
    assert.equal(view.jobs.failed, 1)
    assert.equal(view.jobs.uncertain, 1)
    assert(!JSON.stringify(view).includes('合成流水'))
    settle(admin, { id: old, cents: 0, reference: '合成流水-2' })
    assert.equal(row().cost.unchecked, 1)
    assert.equal(row().jobs.uncertain, 0)
    assert.equal(row().cost.todayActual, 120)
  } finally {
    db.close()
  }
})

test('同一企业的 App 与网页入口隔离，撤销展示权限后总览立即回退待核实', () => {
  const db = new Store('live', ':memory:')
  try {
    const admin = insertUser(db, 'portfolio-owner', '管理', null, true)
    const user = insertUser(db, 'portfolio-reader', '客户', null)
    const pid = createProject(db, admin, { name: '晴桥', target: 1 })
    db.run("INSERT INTO members VALUES(?,?,'customer')", pid, user.id)
    const op = access(db, admin, pid)
    const customer = access(db, user, pid)
    const configure = (display: boolean) =>
      saveRule(op, {
        entry: 'app',
        platform: 'doubao',
        config: {
          capture: true,
          retain: true,
          stats: true,
          display,
          basis: '隔离验收合成资料',
        },
      })
    configure(true)
    addQuestion(op, q11)
    transition(op, { qid: q11.qid, action: 'link', demand: material(op, demand) })
    transition(op, { qid: q11.qid, action: 'approve', reason: '已核验需求来源记录' })
    transition(customer, { qid: q11.qid, action: 'confirm', entry: 'app' })
    const rid = startRound(op, { entry: 'app' })
    const cell = readRows(op, round(op, rid))[0].meta.doubao.id
    record(op, {
      cell,
      fresh: true,
      complete: true,
      network: '已核实模拟检索过程及结果位置',
      body: '正文提到晴桥。',
    })
    seal(op, { rid })
    const app = portfolio(op, 'app').items[0]
    assert.equal(app.coverage?.FOUND, 1)
    assert.equal(app.confirmed, 1)
    assert.equal(app.missing, 0)
    const web = portfolio(op, 'web').items[0]
    assert.equal(web.confirmed, 0)
    assert.equal(web.missing, 1)
    assert.equal(web.coverage, null)
    configure(false)
    const hidden = portfolio(op, 'app').items[0]
    assert.equal(hidden.coverage?.PENDING, 1)
    assert.equal(hidden.coverage?.FOUND, 0)
    assert.equal(hidden.coverage?.valid, 0)
  } finally {
    db.close()
  }
})

test('多客户交付提醒以北京时间八点为界，失败与逾期可重合，跨日不冲抵今日就绪数', (t) => {
  const db = new Store('demo', ':memory:')
  try {
    seedDemo(db)
    const { pid, id } = db.one<{ pid: string; id: string }>('SELECT pid,id FROM rounds WHERE no=2')
    const operator = access(db, demoAccounts(db).admin, pid)
    const today = beijingDay(Date.now())
    const deadline = today + 8 * 3600_000
    t.mock.timers.enable({ apis: ['Date'], now: deadline - 1 })
    const current = () => portfolio(operator, 'demo').items.find((x) => x.id === pid)!
    const add = (run: string, cutoff: number, status: string, period: string) =>
      db.run(
        `INSERT INTO delivery_runs(id,pid,rid,entry,period,cutoff,due,created,updated,status,owner,summary) VALUES(?,?,?,'demo',?,?,?,?,?,?,?,'{}')`,
        run,
        pid,
        id,
        period,
        cutoff,
        cutoff + 450 * 60000,
        deadline - 3600000,
        deadline - 3600000,
        status,
        operator.user.id,
      )
    assert.deepEqual(
      { ...current().delivery },
      { total: 0, ready: 0, failed: 0, reissue: 0, late: 0, earliest: null },
    )
    add('r1', today, 'building', 'day')
    add('r2', today, 'ready', 'week')
    add('r3', today - day, 'ready', 'day')
    assert(!flags(current()).includes('delivery'))
    t.mock.timers.tick(1)
    assert(flags(current()).includes('delivery'))
    add('r4', today - 2 * day, 'failed', 'day')
    assert.deepEqual(
      { ...current().delivery },
      { total: 2, ready: 1, failed: 1, reissue: 0, late: 2, earliest: today - 2 * day },
    )
    const { csv } = exportPortfolio(operator, 'demo', { ids: [pid], filter: 'delivery', term: '' })
    const [item] = parse(csv, { columns: true, bom: true }) as Record<string, string>[]
    assert.equal(item['已覆盖'], '68')
    assert.equal(item['首次准备逾期'], '2')
    assert.equal(item['累计净新增'], '8')
    assert.match(item['建议行动'], /^交付中心/)
    db.run("UPDATE delivery_runs SET digest='old' WHERE id='r4'")
    assert.equal(current().delivery.late, 1)
    assert.equal(current().delivery.reissue, 1)
  } finally {
    db.close()
  }
})
