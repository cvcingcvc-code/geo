import test from 'node:test'
import { parse } from 'csv-parse/sync'
import assert from 'node:assert/strict'
import { setup, demand } from './helpers'
import { material } from '../server/services/research'
import { Store } from '../server/db'
import { access, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { questions, importCSV, transition } from '../server/services/questions'
import { wordbankCommands as commands, wordbank } from '../server/services/wordbank'
import { questionRank, careerThemes, questionSheet } from '../shared/wordbank'
import { readWordbook, makeWordbook } from '../shared/wordbank-files'
import { matrix, round } from '../server/services/rounds'

test('博百家职场专项仅演示，幂等建档，规划未冒充验收、稿件、采样或付费任务', () => {
  const { db, operator, users, client, reviewer } = setup()
  const start = () => db.transaction(() => commands.建立博百家职场演示(operator, {}))
  assert.throws(() => commands.建立博百家职场演示(client, {}), /无权/)
  assert.throws(() => commands.建立博百家职场演示(reviewer, {}), /无权/)
  const pid = start()
  assert.equal(start(), pid)
  assert.notEqual(pid, operator.pid)
  const ctx = access(db, users.operator, pid)
  const list = questions(ctx)
  assert.equal(list.length, 1000)
  assert.equal(new Set(list.map((x) => x.text)).size, 1000)
  const bank = wordbank(ctx, list)
  assert.equal(bank.high.length, 300)
  assert.equal(bank.focus.length, 150)
  assert.ok(bank.focus.every((id) => bank.high.includes(id)))
  assert.equal(list.filter((x) => x.confirmedAt).length, 0)
  assert.equal(list.filter((x) => x.status === 'candidate').length, 1000)
  assert.equal(new Set(list.map((x) => x.topic)).size, 16)
  assert.equal(careerThemes.length, 16)
  assert.equal(bank.plans.length, 100)
  assert.equal(new Set(bank.plans.map((t) => t.title)).size, 100)
  assert.equal(new Set(bank.plans.map((t) => t.day)).size, 30)
  assert.ok(bank.plans.every((t) => bank.focus.includes(t.qid)))
  assert.equal(bank.sampling.length, 600)
  assert.equal(bank.sampling.filter((t) => t.selected).length, 0)
  assert.equal(new Set(bank.sampling.map((x) => x.qid)).size, 150)
  assert.equal(new Set(bank.sampling.map((x) => x.platform)).size, 4)
  const r = round(ctx, bank.rid)
  assert.equal(r.scope, 'explore')
  assert.equal(r.entry, 'demo')
  assert.equal(matrix(ctx, r).filter((x) => x.result === 'PENDING').length, 150)
  for (const table of ['attempts', 'costs', 'jobs', 'articles', 'releases'])
    assert.equal(db.count('SELECT count(*) n FROM ' + table + ' WHERE pid=?', pid), 0)
  assert.equal(questions(operator).length, 0)
  assert.equal(db.all('PRAGMA foreign_key_check').length, 0)
  db.close()
  const live = new Store('live', ':memory:')
  const admin = insertUser(live, 'internal-admin', '内部测试', null, true)
  const id = createProject(live, admin, { name: '隔离测试' })
  assert.throws(() => commands.建立博百家职场演示(access(live, admin, id), {}), /演示/)
  assert.equal(live.count('SELECT count(*) n FROM projects'), 1)
  live.close()
})

test('批量导入 1000 条，按意图归并相似问法，品牌自查隔离，版本和批量编辑不跨项目', () => {
  const { db, operator: c, client, other } = setup()
  const csv = [
    '问题ID,标准问句,核心关键词',
    'G1,如何写简历？,简历',
    'G2,简历怎么写？,简历',
    'G3,请介绍晴桥的资质是什么？,企业资质',
    ...Array.from({ length: 997 }, (_, i) => 'A' + i + ',如何选择第' + (i + 1) + '类检测设备？,设备'),
  ].join('\r\n')
  const run = () => db.transaction(() => commands.批量导入词库(c, { csv }))
  const id = run()
  let list = questions(c)
  assert.equal(list.length, 1000)
  assert.equal(list.find((q) => q.qid === 'G2')?.parent, 'G1')
  assert.equal(list.find((q) => q.qid === 'G3')?.status, 'excluded')
  assert.equal(list.find((q) => q.qid === 'G1')?.topic, '简历')
  assert.ok(wordbank(c, list).batches.some((x) => x.id === id && x.merged === 1 && x.added === 1000))
  run()
  assert.equal(questions(c).length, 1000)
  assert.equal(wordbank(c, list).batches[0].skipped, 1000)
  const edit = { qids: ['G1', 'A1'], topic: '职业咨询', keyword: '项目审校', reason: '客户项目已核对' }
  assert.throws(() => commands.批量整理词库(client, edit), /无权/)
  assert.throws(() => commands.批量整理词库(other, edit))
  assert.throws(() => db.transaction(() => commands.批量整理词库(c, { ...edit, qids: ['G1', 'G2'] })))
  assert.equal(questions(c).find((q) => q.qid === 'G1')?.topic, '简历')
  db.transaction(() => commands.批量整理词库(c, edit))
  list = questions(c)
  assert.equal(list.find((q) => q.qid === 'G1')?.topic, edit.topic)
  assert.equal(wordbank(c, list).batches[0].qids.length, 2)
  assert.equal(wordbank(other, []).batches.length, 0)
  assert.throws(() => transition(c, { qid: 'G2', action: 'approve', reason: '不可纳入' }))
  assert.throws(
    () =>
      db.transaction(() =>
        commands.批量导入词库(c, {
          csv: '问题ID,标准问句\nD01,如何筛选合适的服务范围？\nG1,今天天气怎样？',
        }),
      ),
    /编号/,
  )
  assert.ok(!questions(c).some((q) => q.qid === 'D01'))
  db.close()
})

test('通用拓词支持三千条与自定义数量，分值可解释，重复和品牌词不计成效', () => {
  const { db, operator: c, client } = setup()
  const input = {
    count: 3000,
    product: '数据检索',
    industry: '制造业',
    city: '上海',
    role: '采购',
    years: '五年',
    audience: '团队负责人',
  }
  assert.throws(() => commands.批量拓词(client, input))
  assert.throws(() => commands.批量拓词(c, { ...input, count: 3001 }))
  db.transaction(() => commands.批量拓词(c, input))
  const all = questions(c)
  assert.equal(all.length, 3000)
  assert.ok(all.every((q) => q.confirmedAt === null && !q.demand))
  assert.ok(new Set(all.map((q) => q.original['关键词类型'])).size >= 14)
  assert.ok(all.some((q) => q.status === 'excluded'))
  assert.ok(all.some((q) => q.text.includes('上海') && q.text.includes('采购')))
  assert.ok(
    all.every((q) => {
      const { value, intent } = questionRank(q)
      return value >= 0 && value <= 100 && intent >= 0 && intent <= 100
    }),
  )
  db.transaction(() => commands.批量拓词(c, { ...input, count: 13 }))
  assert.equal(questions(c).length, 3013)
  assert.ok(wordbank(c, questions(c)).batches[0].merged > 0)
  db.close()
})

test('导入导出同一问句，支持 Excel 与 CSV、表头及数据安全检查', async () => {
  const { db, operator: c } = setup()
  const rows = [
    ['问题ID', '标准问句', '主题'],
    ['TX01', '报价中含哪些费用？', '报价'],
  ]
  const raw = await makeWordbook(rows)
  const csv = await readWordbook(raw)
  assert.deepEqual(parse(csv, { bom: true }), rows)
  importCSV(c, { csv })
  const all = questions(c)
  const table = questionSheet(all)
  assert.ok(table[1].includes(rows[1][1]))
  const bad = [
    ['问题ID', '标准问句'],
    ['X1', '=A1+1'],
  ]
  assert.throws(() => importCSV(c, { csv: bad.map((r) => r.join(',')).join('\n') }), /公式/)
  await assert.rejects(() => readWordbook(new ArrayBuffer(42)))
  db.close()
})

test('批量提取只认本企业的真实询盘，逐条复核后由客户签认，超额全批回滚', () => {
  const { db, operator: c, client, other } = setup()
  const materials = Array.from({ length: 150 }, (_, i) =>
    material(c, {
      ...demand,
      content: '面试第' + (i + 1) + '类岗位如何准备简历？',
      locator: '合成询盘 ' + i,
    }),
  )
  const otherId = material(other, demand)
  const supply = material(c, { ...demand, kind: 'supply', category: '产品页' })
  const extract = (ids: string[]) => db.transaction(() => commands.批量提取咨询(c, { ids, checked: true }))
  assert.throws(() => commands.批量提取咨询(client, { ids: materials, checked: true }))
  assert.throws(() => extract([supply]))
  assert.throws(() => extract([otherId]))
  assert.throws(() => commands.批量提取咨询(c, { ids: materials, checked: false }))
  commands.批量导入词库(c, {
    csv: '问题ID,标准问句\nA1,面试第1类岗位如何准备简历？\nX2,我能申请异地调岗吗？',
  })
  assert.throws(() =>
    commands.批量确认词条(c, {
      qids: ['X2'],
      action: 'approve',
      checked: true,
      entry: 'demo',
      reason: '缺乏对应需求',
    }),
  )
  extract(materials)
  extract(materials)
  const all = questions(c)
  assert.equal(all.length, 151)
  assert.equal(all.find((q) => q.qid === 'A1')!.demand, materials[0])
  const pending = all.filter((q) => q.status === 'pending')
  assert.equal(pending.length, 150)
  assert.ok(pending.every((q) => materials.includes(q.demand!)))
  const qids = pending.map((q) => q.qid)
  const approve = {
    qids,
    action: 'approve',
    checked: true,
    entry: 'demo',
    reason: '逐条对照原询盘，已复核岗位差异',
  }
  const confirm = { qids, action: 'confirm', entry: 'demo', checked: true }
  assert.throws(() => commands.批量确认词条(client, confirm))
  assert.throws(() => commands.批量确认词条(client, approve))
  db.transaction(() => commands.批量确认词条(c, approve))
  assert.equal(questions(c).filter((q) => q.status === 'ready').length, 150)
  assert.throws(() => commands.批量确认词条(c, confirm))
  assert.throws(() => commands.批量确认词条(client, { ...confirm, checked: false }))
  assert.throws(() => commands.批量确认词条(client, { ...confirm, entry: 'app' }))
  db.run('UPDATE projects SET target=149 WHERE id=?', c.pid)
  assert.throws(() => db.transaction(() => commands.批量确认词条(client, confirm)), /合同/)
  assert.equal(questions(c).filter((q) => q.confirmedAt).length, 0)
  db.run('UPDATE projects SET target=150 WHERE id=?', c.pid)
  db.transaction(() => commands.批量确认词条(client, confirm))
  assert.equal(questions(c).filter((q) => q.confirmedBy === client.user.id).length, 150)
  assert.equal(db.count("SELECT count(*) n FROM active_consents WHERE pid=? AND entry='demo'", c.pid), 150)
  assert.equal(questions(other).length, 0)
  db.close()
})

test('同一处置问题仅更换岗位、城市、工作年限或人群，不再记为新意图', () => {
  const { db, operator: c } = setup()
  const a = { mode: 'career', count: 100, role: '专员', city: '珠海', years: '3 年', audience: '跨行者' }
  const b = { ...a, role: '经理', city: '珠海', years: '5 年', audience: '初入职场' }
  db.transaction(() => commands.批量拓词(c, a))
  db.transaction(() => commands.批量拓词(c, b))
  const all = questions(c)
  assert.equal(all.filter((q) => q.status === 'variant').length, 100)
  assert.equal(all.filter((q) => q.status === 'candidate').length, 100)
  assert.equal(all.filter((q) => q.confirmedAt).length, 0)
  db.close()
})

test('职场样本的行业、岗位、城市、年限与人群为模拟情境，千条问句各有具体追问', () => {
  const { db, operator, users } = setup()
  const id = db.transaction(() => commands.建立博百家职场演示(operator, {}))
  const ctx = access(db, users.operator, id)
  const all = questions(ctx)
  const bank = wordbank(ctx, all)
  const byID = new Map(all.map((q) => [q.qid, q]))
  const focus = bank.focus.map((qid) => byID.get(qid)!)
  for (const items of [all, focus]) {
    for (const [k, n] of Object.entries({ 行业: 8, 城市: 8, 工作年限: 4, 岗位: 15, 目标人群: 10 })) {
      assert.ok(
        items.every((q) => !!q.original[k] && q.original[k] !== '中国大陆'),
        k,
      )
      assert.ok(new Set(items.map((q) => q.original[k])).size >= n, k)
    }
    assert.ok(
      items.every(
        (q) =>
          !/付费咨询|评估外部支持|怎样比较报价|如何比较不同处理方案的风险|准备沟通时有哪些表达示例/.test(
            q.text,
          ),
      ),
    )
    assert.ok(items.every((q) => q.original['情境说明']?.includes('模拟')))
    assert.ok(items.every((q) => !q.demand && !q.confirmedAt))
  }
  assert.equal(new Set(all.map((q) => q.original['工作场景'])).size, 128)
  const followups = all.map((q) => q.text.split(q.original['工作场景'] + '，').at(-1))
  assert.equal(new Set(followups).size, 1000)
  assert.ok(bank.plans.every((t) => byID.get(t.qid)!.original['拓展层级'] === '场景主问'))
  assert.equal(new Set(bank.plans.map((t) => byID.get(t.qid)!.topic)).size, 16)
  assert.ok(all.filter((q) => q.topic === '应届毕业生').every((q) => q.original['工作年限'] === '应届'))
  db.close()
})

test('通用模式分散关键词与场景，支持档案变量且保留品牌自查，职场手动输入覆盖默认条件', () => {
  const { db, operator: c } = setup()
  const input = {
    count: 150,
    product: '信息检索工具',
    industry: '电商',
    city: '杭州',
    role: '销售经理',
    years: '5 年',
    audience: '区域主管',
    pain: '交付延期',
    advantage: '支持自定义字段',
    competitor: '对照服务',
  }
  db.transaction(() => commands.批量拓词(c, input))
  const list = questions(c)
  for (const key of ['客户痛点', '产品优势', '竞争对手']) {
    assert.ok(
      list.some((q) =>
        q.text.includes(
          key === '客户痛点' ? input.pain : key === '产品优势' ? input.advantage : input.competitor,
        ),
      ),
    )
  }
  for (const label of new Set(list.map((q) => q.original['关键词类型']))) {
    const matches = list.filter((q) => q.original['关键词类型'] === label)
    assert.ok(new Set(matches.map((q) => q.topic)).size >= 8, label)
    if (label === '品牌词') assert.ok(matches.every((q) => q.status === 'excluded'))
  }
  db.transaction(() => commands.批量拓词(c, { ...input, mode: 'career', count: 3000 }))
  const job = questions(c).slice(150)
  assert.equal(job.length, 3000)
  assert.equal(new Set(job.map((q) => q.text)).size, 3000)
  assert.ok(
    job.every(
      (q) =>
        q.original['行业'] === input.industry &&
        q.original['岗位'] === input.role &&
        q.original['城市'] === input.city &&
        q.original['工作年限'] === input.years &&
        q.audience.includes(input.audience),
    ),
  )
  assert.ok(job.every((q) => q.status === 'candidate' && !q.demand))
  db.close()
})
