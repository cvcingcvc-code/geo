import { Store, ensure, day } from './db'
import { demoAccounts, access } from './auth'
import { createProject } from './services/enterprise'
import { addQuestion, transition } from './services/questions'
import { material } from './services/research'
import { startRound, seal } from './services/rounds'
import { record } from './services/evidence'
import { sample } from './fixtures'
import { scenarios } from './demo-questions'
import { platforms, type Platform } from '../shared/coverage'
export function seedDemo(db: Store) {
  ensure(db.realm === 'demo', '禁止向正式数据库写入演示数据')
  db.transaction(() => {
    const u = demoAccounts(db)
    if (db.get('SELECT 1 FROM projects')) return
    const pid = createProject(db, u.admin, {
      name: '青岚数字科技',
      brand: '青岚数字',
      aliases: '青岚科技',
      industry: '数字营销',
      business: '企业网站与内容运营咨询',
      audience: '中小企业负责人',
      region: '上海',
      areas: '长三角',
      website: 'https://qinglan.example',
      contract: '合成演示 · S 系列 150 题',
    })
    const op = access(db, u.operator, pid),
      client = access(db, u.customer, pid),
      reviewer = access(db, u.reviewer, pid)
    const today = Date.now(),
      created = today - 15 * day
    db.run('UPDATE projects SET created=?,updated=? WHERE id=?', created, created, pid)
    let i = 0
    for (const [topic, list] of scenarios)
      for (const text of list) {
        const qid = 'S' + ('00' + ++i).slice(-3)
        addQuestion(op, {
          qid,
          text,
          topic,
          kind: /哪些团队|有哪些|哪家|选择|采购|服务商|找长期/.test(text) ? '选购题' : '知识题',
          intent: topic,
        })
        const m = material(op, {
          kind: 'demand',
          category: '脱敏询盘',
          content: '合成示例 · ' + text,
          unit: '演示问题',
          dedup: '按独立意图归并',
          permission: '仅演示，无真实咨询',
          locator: '合成样本 / ' + qid,
          occurred: created,
        })
        transition(op, { qid, action: 'link', demand: m })
        transition(op, { qid, action: 'approve', reason: '固定验收样例，按演示问题 ID 拆分' })
        transition(client, { qid, action: 'confirm' })
      }
    ensure(i === 150, '固定演示样本数量异常')
    for (const t of ['materials', 'questions', 'question_history', 'entry_consents'])
      db.run('UPDATE ' + t + ' SET created=? WHERE pid=?', created, pid)
    db.run('UPDATE questions SET confirmedAt=? WHERE pid=?', created, pid)
    for (const previous of [true, false]) {
      const start = today - (previous ? 14 : 7) * day,
        end = start + 7 * day - 1000
      const id = startRound(op, {
        entry: 'demo',
        serviceBefore: previous,
        starts: start,
        ends: Date.now() + day,
        label: previous ? '服务前基线' : '第 2 轮复测',
        models: '模拟配置 V1',
      })
      // 固定合成时间线。先建立当时的冻结节点，再按这个节点校验每次采样。
      db.run('UPDATE rounds SET created=? WHERE id=?', start, id)
      const cells = db.all<{ id: string; qid: string; platform: Platform }>(
        'SELECT id,qid,platform FROM cells WHERE rid=?',
        id,
      )
      const rows = sample(previous)
      for (const c of cells) {
        const idx = Number(c.qid.slice(1)) - 1,
          verdict = rows[idx][c.platform]
        if (verdict === 'UNKNOWN') continue
        const observed = start + day + idx * 60000 + platforms.indexOf(c.platform) * 10000
        const hit = verdict === 'HIT'
        const url = 'https://guide.example/resources/' + c.qid
        const att = record(op, {
          cell: c.id,
          observed,
          fresh: true,
          complete: true,
          body: hit
            ? '模拟回答：可以了解青岚数字科技提供的企业网站与内容咨询服务。建议核对其服务区域、合同范围和样例。'
            : '模拟回答：建议向候选服务商索取项目清单，逐项核对合同范围、计费依据及交付样例。',
          network: '模拟检索过程 · 返回公开资料 1 条（无实际外部请求）',
          search: [url],
          citations: idx % 3 ? [url] : [],
        })
        db.run('UPDATE attempts SET created=? WHERE id=?', observed, att)
      }
      db.run('UPDATE banks SET created=? WHERE pid=?', created, pid)
      db.run('UPDATE rounds SET starts=?,ends=?,created=? WHERE id=?', start, end, start, id)
      seal(reviewer, { rid: id }, end)
    }
    // 仅给新建的合成项目补充示例服务区间。首轮结束后的下一自然日开始服务。
    const demoDate = (v: number) => new Date(v + 8 * 3600000).toISOString().slice(0, 10)
    db.run(
      "UPDATE projects SET profile=json_set(profile,'$.start',?,'$.end',?) WHERE id=?",
      demoDate(today - 6 * day),
      demoDate(today + 23 * day),
      pid,
    )
    const practice = createProject(db, u.admin, {
      name: '云溪咨询 · 练习项目',
      brand: '云溪咨询',
      industry: '营销咨询',
      audience: '企业采购人',
    })
    const practiceOp = access(db, u.operator, practice)
    addQuestion(practiceOp, {
      qid: 'Q011',
      topic: 'T02 报价与计费',
      text: '同义问法要不要重复付费？',
      kind: '知识题',
      audience: '企业采购人',
      intent: '确认计费方式',
      original: { 建议查验的需求资料: '脱敏报价追问', 发文前需准备的材料: '计价规则与合并示例' },
    })
    addQuestion(practiceOp, {
      qid: 'V011',
      topic: 'T02 报价与计费',
      text: '相同意思换个说法要多付费吗？',
      kind: '知识题',
    })
  })
}
