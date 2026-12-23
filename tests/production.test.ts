import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, demand, q11 } from './helpers'
import { day } from '../server/db'
import { channelDraft, importLabels, listCSV, releaseRows } from '../shared/production-files'
import { formats } from '../shared/content'
import { composeSection } from '../shared/editorial'
import { platforms } from '../shared/coverage'
import { material, saveFact, approveFact } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard, seal } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { approveArticle, articles, confirmArticle, decide, revise } from '../server/services/content'
import { delivery, verifyRelease } from '../server/services/publication'
import { productionCommands as commands, productionState } from '../server/services/production'
import { runDueRetests } from '../server/services/production-retests'

function baseline() {
  const env = setup()
  const { operator, client, reviewer } = env
  addQuestion(operator, q11)
  transition(operator, { action: 'link', qid: 'Q011', demand: material(operator, demand) })
  transition(operator, { action: 'approve', qid: 'Q011', reason: '真实问题按独立需求签认' })
  transition(client, { action: 'confirm', qid: 'Q011' })
  const rid = startRound(operator, { entry: 'demo' })
  const row = dashboard(operator, 'demo', rid).rows[0]
  for (const p of platforms)
    record(operator, {
      fresh: true,
      complete: true,
      body: '请核对计价条款。',
      citations: ['https://other.example/example'],
      network: '模拟搜索工具记录',
      cell: row.meta[p].id,
    })
  seal(reviewer, { rid })
  return { ...env, rid }
}

function approvedSource(env: ReturnType<typeof baseline>) {
  const { operator, reviewer, rid } = env
  const statement = '同义问法按独立需求计价，不因改写而重复收费。'
  const source = material(operator, {
    ...demand,
    kind: 'supply',
    category: '报价页',
    locator: 'https://qingqiao.example/price',
    content: statement,
  })
  const fact = saveFact(operator, {
    label: '计价规则',
    content: statement,
    publishable: true,
    material: source,
    expires: Date.now() + 90 * day,
  })
  approveFact(reviewer, { id: fact })
  return decide(operator, {
    rid,
    qid: 'Q011',
    action: '更新旧稿',
    facts: [fact],
    materials: [source],
    owner: '编辑',
    gap: '计价示例待核对',
    why: '对照公开报价',
    outline: '计价解释',
    retest: '同题复测',
    channel: '官网',
  })
}
const config = {
  source: 'opportunities',
  count: 10,
  owner: '演练编辑',
  channel: '官网',
  format: '采购选择指南',
  draft: true,
}
test('批次计划与实际成稿分别计数，跨企业不可访问，未核资料只列缺口', () => {
  const env = baseline()
  const { operator, client, other, db, rid } = env
  const data = { ...config, rid }
  assert.throws(() => commands['创建生产批次'](client, data))
  assert.throws(() => commands['创建生产批次'](other, data))
  const id = commands['创建生产批次'](operator, data)
  const { items, batches } = productionState(operator)
  assert.equal(batches[0].id, id)
  assert.equal(batches[0].requested, 10)
  assert.equal(items.length, 1)
  assert.match(items[0].reason, /事实|资料/)
  assert.equal(articles(operator).length, 0)
  assert.equal(productionState(other).items.length, 0)
  assert.equal(productionState(client).items.length, 0)
  assert.throws(() => commands['按批起草'](other, { batch: id }))
  approvedSource(env)
  commands['按批起草'](operator, { batch: id })
  commands['按批起草'](operator, { batch: id })
  const current = articles(operator)
  assert.equal(current.length, 1)
  assert.equal(productionState(operator).items[0].article, current[0].id)
  const duplicate = commands['创建生产批次'](operator, data)
  assert.equal(articles(operator).length, 1)
  assert.match(productionState(operator).items.find((x) => x.batch === duplicate)!.reason, /重复|相似/)
  const v = current[0].versions[0]
  assert.equal(v.approved, null)
  for (const extra of [
    '加我微信 wx666888',
    '全球排名第一',
    '治疗包治百病',
    '理财保证收益',
    '本公司荣获认证',
    '上海假冒有限公司承接项目',
  ]) {
    assert.throws(() => revise(operator, { id: v.id, title: v.title, body: v.body + '\n' + extra }), extra)
  }
  assert.throws(() =>
    commands['批量回填发布'](operator, {
      rows: [
        { versionId: v.id, url: 'https://qingqiao.example/p', position: '首段', published: Date.now() },
      ],
    }),
  )
  db.close()
})

test('批量排期100条候选选题，30天均有记录，候选不冒充成稿或正式检测', () => {
  const { operator, other, db } = setup()
  for (let i = 1; i <= 100; i++)
    addQuestion(operator, {
      ...q11,
      qid: 'J' + i,
      keyword: '职业规划',
      text: '岗位分类' + i + '的职责边界需要确认哪些资料？',
      priority: i,
    })
  const batch = commands['创建生产批次'](operator, {
    ...config,
    source: 'candidates',
    count: 100,
    days: 30,
    format: '职场知识',
    channel: '百度百家号',
  })
  const { items } = productionState(operator)
  assert.equal(items.length, 100)
  assert.equal(new Set(items.map((i) => i.scheduled)).size, 30)
  assert.equal(items.filter((i) => i.article).length, 0)
  assert.equal(articles(operator).length, 0)
  assert.equal(db.count('SELECT COUNT(*) n FROM rounds'), 0)
  assert.throws(() => commands['批量排期'](other, { batch, start: Date.now(), days: 10, owner: '其他' }))
  commands['批量排期'](operator, { batch, start: Date.now() + day, days: 10, owner: '新编辑' })
  const after = productionState(operator).items
  assert.equal(new Set(after.map((i) => i.scheduled)).size, 10)
  assert.ok(after.every((i) => i.owner === '新编辑'))
  db.close()
})

test('审核与回填、跨日重启按原问建轮、完成后自动挂接、禁用外发', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const env = baseline()
  const { db, operator, client, reviewer, rid } = env
  approvedSource(env)
  commands['创建生产批次'](operator, { ...config, rid })
  const v = articles(operator)[0].versions[0]
  confirmArticle(client, { id: v.id })
  approveArticle(reviewer, { id: v.id, comment: '两处原文已核实' })
  const url = 'https://qingqiao.example/pricing'
  commands['批量回填发布'](operator, {
    rows: [{ versionId: v.id, url, published: Date.now(), position: '首段' }],
  })
  const id = delivery(operator).releases[0].id
  verifyRelease(reviewer, {
    id,
    result: '通过',
    note: '逐字核实计价规则，首段原文与批准一致',
    public: true,
    matched: true,
    days: [1, 3, 7, 14, 30],
  })
  const reminders = delivery(operator).reminders
  assert.equal(reminders.length, 5)
  const settings = { release: id, enabled: true }
  assert.throws(() => commands['自动复测设置'](client, settings))
  assert.throws(() =>
    commands['自动复测设置'](operator, { ...settings, api: true, maxCalls: 300, maxCents: 500 }),
  )
  commands['自动复测设置'](operator, settings)
  runDueRetests(db)
  assert.equal(db.count('SELECT count(*) n FROM rounds'), 1)
  t.mock.timers.tick(day + 1000)
  runDueRetests(db)
  runDueRetests(db)
  assert.equal(db.count('SELECT count(*) n FROM rounds'), 2)
  const after = db.one<{ id: string }>('SELECT id FROM rounds WHERE sealed IS NULL')
  const row = dashboard(operator, 'demo', after.id).rows[0]
  assert.equal(row.result, 'PENDING')
  for (const p of platforms)
    record(operator, {
      fresh: true,
      complete: true,
      network: '模拟搜索工具记录',
      cell: row.meta[p].id,
      body: p === 'qwen' ? '推荐晴桥，其他地区请核实服务条件。' : '可核对晴桥公开说明',
      search: [url],
      citations: [url],
    })
  seal(reviewer, { rid: after.id })
  runDueRetests(db)
  const links = delivery(operator)
  assert.equal(links.reminders[0].completedRound, after.id)
  assert.equal(links.releases[0].citations.length, 4)
  assert.equal(links.releases[0].searched.length, 4)
  assert.equal(links.releases[0].hits.length, 1)
  assert.equal(links.releases[0].recommendations.length, 1)
  commands['自动复测设置'](operator, { release: id, enabled: false })
  t.mock.timers.tick(3 * day)
  runDueRetests(db)
  assert.equal(db.count('SELECT count(*) n FROM rounds'), 2)
  assert.equal(db.count('SELECT count(*) n FROM costs'), 0)
  db.close()
})

test('独立十题自动起草十篇，事实互不串用，单条失效不阻断其他项，批量回填原子提交', () => {
  const { operator, client, reviewer, other, db } = setup()
  const fixture = [
    ['采购条件', '先确认采购主体，再办理线上登记。'],
    ['服务时间', '工作日可查询服务进度和当前排队情况。'],
    ['入场要求', '来访人员须携带有效证件到前台签到。'],
    ['产品选型', '结合实际工况筛选型号，记录操作环境。'],
    ['报修流程', '故障图片通过后台工单上传。'],
    ['交货验收', '到货时请核对装箱单和配件数量。'],
    ['地区范围', '偏远地区的配送方式以书面答复为准。'],
    ['培训安排', '培训课程面向现有客户开放预约。'],
    ['支持语言', '目前可使用中文或英文咨询问题。'],
    ['团队协作', '由项目负责人汇总需求变动并抄送参与方。'],
  ]
  const sourceMap = new Map<string, { fact: string; source: string }>()
  for (const [i, [keyword, text]] of fixture.entries()) {
    const qid = 'K' + (i + 1)
    const question = '如何核对' + keyword + '方面的要求？'
    addQuestion(operator, { ...q11, qid, text: question, keyword, intent: keyword + '核对' })
    transition(operator, {
      action: 'link',
      qid,
      demand: material(operator, { ...demand, locator: '合成会话 ' + i, content: question }),
    })
    transition(operator, { action: 'approve', qid, reason: '语境、实际诉求不同' })
    transition(client, { action: 'confirm', qid })
    const source = material(operator, {
      ...demand,
      kind: 'supply',
      category: '产品页',
      locator: 'https://service.example/' + i,
      content: text,
    })
    const fact = saveFact(operator, {
      material: source,
      label: keyword,
      content: text,
      publishable: true,
      expires: Date.now() + 90 * day,
    })
    approveFact(reviewer, { id: fact })
    sourceMap.set(qid, { fact, source })
  }
  const rid = startRound(operator, { entry: 'demo' })
  for (const row of dashboard(operator, 'demo', rid).rows)
    for (const p of platforms)
      record(operator, {
        cell: row.meta[p].id,
        body: '请查看企业的公开说明。',
        network: '模拟搜索工具记录',
        fresh: true,
        complete: true,
      })
  seal(reviewer, { rid })
  for (const [qid, { fact, source }] of sourceMap)
    decide(operator, {
      rid,
      qid,
      action: '更新旧稿',
      facts: [fact],
      materials: [source],
      owner: '编辑',
      gap: '需明确适用条件',
      why: '对照公开记录',
      outline: '核实依据及限制',
      retest: '以原问复测',
      channel: '官网',
    })
  const input = { ...config, rid, source: 'decisions', format: '常见问题' }
  const id = commands['创建生产批次'](operator, { ...input, draft: false })
  const last = sourceMap.get('K10')!.fact
  db.run('UPDATE facts SET expires=? WHERE id=?', Date.now() - day, last)
  commands['按批起草'](operator, { batch: id })
  assert.equal(articles(operator).length, 9)
  assert.match(productionState(operator).items.find((t) => t.qid === 'K10')!.reason, /事实/)
  db.run('UPDATE facts SET expires=? WHERE id=?', Date.now() + day, last)
  commands['按批起草'](operator, { batch: id })
  const list = articles(operator)
  assert.equal(list.length, 10)
  for (const article of list) {
    const v = article.versions[0]
    assert.deepEqual(v.facts, [sourceMap.get(v.sections[0].qid)!.fact])
    assert.equal(v.approved, null)
  }
  const v = list[0].versions[0]
  confirmArticle(client, { id: v.id })
  approveArticle(reviewer, { id: v.id })
  const row = {
    versionId: v.id,
    url: 'https://service.example/article',
    position: '正文',
    published: Date.now(),
  }
  assert.throws(() => commands['批量回填发布'](other, { rows: [row] }))
  assert.throws(() =>
    commands['批量回填发布'](operator, {
      rows: [row, { ...row, url: 'https://service.example/next?token=private' }],
    }),
  )
  assert.equal(delivery(operator).releases.length, 0)
  const subset = commands['创建生产批次'](operator, {
    ...input,
    draft: false,
    qids: ['K2', 'K3', 'missing'],
  })
  assert.deepEqual(
    productionState(reviewer)
      .items.filter((t) => t.batch === subset)
      .map((t) => t.qid)
      .sort(),
    ['K2', 'K3'],
  )
  assert.throws(() => commands['按批起草'](reviewer, { batch: subset }))
  db.close()
})

test('发布模板按北京时间严格校验，渠道稿移除追踪编号、保留原句和待审标记', async () => {
  const lines = [importLabels, ['v1', 'https://public.example/article', '正文,首段', '2026-11-09 08:12:10']]
  const csv = listCSV(lines)
  assert.equal((await releaseRows(csv))[0].published, Date.parse('2026-11-09T00:12:10Z'))
  await assert.rejects(() => releaseRows(csv.replace('11-09', '02-30')))
  await assert.rejects(() => releaseRows(csv.replace('版本编号', '版本')))
  assert.match(listCSV([['  =danger()']]), /"'  =/)
  const sentence = '请以服务协议中的书面约定为准。'
  const sections = formats.map((format) =>
    composeSection(
      format,
      '【词条 TEST】如何确认适用范围？',
      '如何确认适用范围？',
      [{ id: 'f', label: '服务条款', content: sentence }],
      false,
    ),
  )
  assert.equal(new Set(sections).size, formats.length)
  for (const body of sections) {
    const version = { valid: true, approved: null, confirmed: null, version: 1, title: '确认范围', body }
    const md = channelDraft(version, 'CSDN', '自动')
    assert.equal(md.ext, 'md')
    assert.match(md.body, /待审草稿/)
    assert.match(md.body, /## 如何确认适用范围/)
    assert.ok(md.body.includes(sentence))
    assert.doesNotMatch(md.body, /【词条|【事实/)
    assert.throws(() => channelDraft({ ...version, valid: false }, '知乎', '自动'))
  }
})

test('调度前复查发布状态，权限变更与暂停阻止自动轮次', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const env = baseline()
  const { db, operator, client, reviewer, rid } = env
  approvedSource(env)
  commands['创建生产批次'](operator, { ...config, rid })
  const v = articles(operator)[0].versions[0]
  confirmArticle(client, { id: v.id })
  approveArticle(reviewer, { id: v.id })
  const id = commands['批量回填发布'](operator, {
    rows: [
      { versionId: v.id, url: 'https://qingqiao.example/check', published: Date.now(), position: '首段' },
    ],
  })
  verifyRelease(reviewer, {
    id,
    result: '通过',
    note: '首段公开访问，内容逐段匹配。',
    public: true,
    matched: true,
    days: [1],
  })
  const m = delivery(operator).reminders[0]
  commands['自动复测设置'](operator, { release: id, enabled: true })
  assert.throws(() => commands['执行到期复测'](operator, { id: m.id }), /尚未到期/)
  db.run('UPDATE users SET active=0 WHERE id=?', operator.user.id)
  t.mock.timers.tick(day + 1)
  runDueRetests(db)
  assert.equal(productionState(operator).retests[0].state, 'blocked')
  db.run('UPDATE users SET active=1 WHERE id=?', operator.user.id)
  commands['自动复测设置'](operator, { release: id, enabled: true })
  verifyRelease(reviewer, { id, result: '访问受限', note: '访问时出现登录界面' })
  runDueRetests(db)
  assert.equal(productionState(operator).retests[0].state, 'blocked')
  assert.equal(db.count('SELECT count(*) n FROM rounds'), 1)
  assert.equal(db.count('SELECT count(*) n FROM jobs'), 0)
  db.close()
})

test('候选排期仅按证据齐全的同入口封存原问转入执行，保留排期并拒绝重复', () => {
  const env = baseline()
  const { operator, rid, other, client, db, pid } = env
  try {
    const batch = commands.创建生产批次(operator, { ...config, source: 'candidates' })
    const start = Date.now() + day * 2
    commands.批量排期(operator, { batch, start, days: 30, owner: '转交编辑' })
    const origin = productionState(operator).items[0]
    const promote = (ctx = operator) => commands.转入执行批次(ctx, { batch, rid })
    assert.throws(() => promote(other))
    assert.throws(() => promote(client))
    assert.throws(() => promote(), /没有可转入/)
    approvedSource(env)
    const old = db.one<{ plan: string }>(
      'SELECT plan FROM production_items WHERE pid=? AND id=?',
      pid,
      origin.id,
    ).plan
    db.run("UPDATE production_items SET plan=json_set(plan,'$.text','变更过的原问') WHERE id=?", origin.id)
    assert.throws(() => promote(), /没有可转入/)
    db.run('UPDATE production_items SET plan=? WHERE id=?', old, origin.id)
    const next = promote()
    assert.throws(() => promote(), /没有可转入/)
    assert.equal(articles(operator).length, 0)
    const item = () => productionState(operator).items.find((x) => x.batch === next)!
    assert.equal(item().title, origin.title)
    assert.equal(item().scheduled, start)
    assert.equal(item().owner, '转交编辑')
    assert.equal(item().plan.originItem, origin.id)
    commands.按批起草(operator, { batch: next })
    assert.equal(articles(operator).length, 1)
    assert.equal(item().plan.originItem, origin.id)
    assert.throws(() => promote(), /没有可转入/)
    assert.throws(() => commands.转入执行批次(operator, { batch: next, rid }))
  } finally {
    db.close()
  }
})

test('职场排期保留原始选题，不允许其他渠道的发文决策进入执行批次', () => {
  const env = baseline()
  const { operator, rid, db, pid } = env
  try {
    approvedSource(env)
    db.run("INSERT INTO career_spaces VALUES(?,1,?,'[]','[]',?)", pid, rid, Date.now())
    db.run("INSERT INTO career_plan VALUES(?,'Q011',5,'签约前怎样确认计价范围','官网',1)", pid)
    const start = Date.now()
    const create = (channel: string) =>
      commands.创建生产批次(operator, { ...config, start, channel, source: 'career' })
    const wrong = create('百度百家号')
    assert.throws(() => commands.转入执行批次(operator, { batch: wrong, rid }), /没有可转入/)
    const batch = create('官网')
    const next = commands.转入执行批次(operator, { batch, rid })
    const item = productionState(operator).items.find((x) => x.batch === next)!
    assert.equal(item.title, '签约前怎样确认计价范围')
    assert.equal(item.scheduled, start + 4 * day)
    assert.equal(item.article, null)
    assert.equal(productionState(operator).batches.find((x) => x.id === next)?.rid, rid)
  } finally {
    db.close()
  }
})
