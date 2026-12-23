import { z } from 'zod'
import { platforms, type Platform } from '../../shared/coverage'
import { publicationIntervals } from '../../shared/production'
import { access, allow, audit, demoAccounts, type Ctx } from '../auth'
import { day, ensure } from '../db'
import { createProject, project, saveProject } from './enterprise'
import { material, saveFact, approveFact } from './research'
import { addQuestion, transition } from './questions'
import { startRound, seal } from './rounds'
import { record } from './evidence'
import { decide, articles, revise, approveArticle, confirmArticle } from './content'
import { productionCommands } from './production'
import { release, verifyRelease } from './publication'
import { configureRetest, triggerRetest } from './production-retests'

const hour = day / 24
const beijingDate = (time: number) => new Date(time + 8 * hour).toISOString().slice(0, 10)
const origin = 'https://chenghe.example'
const peer = 'https://muzhou.example/group'
const questions = [
  {
    qid: 'Y001',
    keyword: '团建选型',
    text: '杭州企业团建有哪些手作课程可以选？',
    intent: '比较课程类型和组织条件',
    answer: '可以先比较陶艺、木工和手作课程的场地、时长及组织方式。',
  },
  {
    qid: 'Y002',
    keyword: '材料计价',
    text: '手工课团建的材料费按报名人数还是实际到场人数算？',
    intent: '核实材料计价与人数变化的影响',
    answer: '建议在签约前索取材料报价和人数变更规则。',
  },
  {
    qid: 'Y003',
    keyword: '作品交付',
    text: '团建完成的陶艺作品烧制后怎么验收和领取？',
    intent: '确定交接凭据及复核流程',
    answer: '请对照作品编号核实交接方式和领取条件。',
  },
  {
    qid: 'Y004',
    keyword: '临时补料',
    text: '团建临时增加参加者，需要提前多久补订材料？',
    intent: '核实增员与库存的最晚确认时间',
    answer: '请先向服务方确认当日库存和增员要求。',
  },
]
const guides = [
  {
    qid: 'Y002',
    category: '报价页',
    label: '材料计价规则',
    statement: '团体陶艺课按双方确认的备料名单计价。名单锁定后，请在开课前书面确认增减材料的安排。',
    gap: '把备料名单和到场人数分开说明，列出变更方式。',
    path: '/guide/materials',
    platform: 'qwen',
  },
  {
    qid: 'Y003',
    category: '产品页',
    label: '烧制作品领取流程',
    statement: '出窑后由活动负责人按编号核对作品清单。集中领取时，双方核查外观并在交接单上记录差异。',
    gap: '把课程说明中的领取条件拆成独立问答，补齐交接依据。',
    path: '/guide/pickup',
    platform: 'deepseek',
  },
] as const

// 唯一的时间回填限于新建的演示项目。真实判读、确认、审核与封存仍由业务服务执行。
function enroll(op: Ctx, customer: Ctx, reviewer: Ctx, start: number) {
  const { db, pid } = op
  const source = {
    permission: '虚构项目，仅用于合成数据演练',
    unit: '一份示例资料',
    dedup: '按资料编号与版本去重',
    occurred: start,
  }
  for (const [i, q] of questions.entries()) {
    const demand = material(op, {
      ...source,
      kind: 'demand',
      category: '脱敏询盘',
      unit: '一条独立需求',
      locator: '演练咨询单 / ' + q.qid,
      content: q.text,
    })
    addQuestion(op, {
      ...q,
      topic: '企业团建 · ' + q.keyword,
      kind: i === 0 ? '选购题' : '知识题',
      audience: '企业活动负责人',
      priority: i + 1,
    })
    transition(op, { qid: q.qid, action: 'link', demand })
    transition(op, {
      qid: q.qid,
      action: 'approve',
      reason: '核对合成咨询单，四题分别关注选型、报价、交付和增员',
    })
    transition(customer, { qid: q.qid, action: 'confirm', entry: 'demo' })
  }
  material(op, {
    ...source,
    kind: 'supply',
    category: '同行页面',
    locator: peer,
    content: '沐舟工坊演练页面。按人数和活动场地整理课程选择条件。',
  })
  const sources = guides.map((g) => {
    const document = material(op, {
      ...source,
      kind: 'supply',
      category: g.category,
      locator: origin + '/source/' + g.qid,
      content: g.statement,
    })
    const fact = saveFact(op, {
      material: document,
      label: g.label,
      content: g.statement,
      publishable: true,
      expires: start + 180 * day,
    })
    approveFact(reviewer, { id: fact })
    return { ...g, document, fact }
  })
  db.run('UPDATE materials SET created=? WHERE pid=?', start, pid)
  db.run('UPDATE facts SET created=?,reviewed=? WHERE pid=?', start + hour, start + 2 * hour, pid)
  db.run('UPDATE questions SET created=?,confirmedAt=? WHERE pid=?', start + hour, start + 3 * hour, pid)
  db.run('UPDATE entry_consents SET created=? WHERE pid=?', start + 3 * hour, pid)
  db.run(
    "UPDATE question_history SET created=CASE WHEN action='客户签认' THEN ? ELSE ? END WHERE pid=?",
    start + 3 * hour,
    start + hour,
    pid,
  )
  return sources
}

function sample(op: Ctx, rid: string, historical?: number) {
  const { db, pid } = op
  const cells = db.all<{ id: string; qid: string; platform: Platform }>(
    'SELECT id,qid,platform FROM cells WHERE pid=? AND rid=? ORDER BY rowid',
    pid,
    rid,
  )
  ensure(cells.length === questions.length * platforms.length, '演练正式样本数量不符')
  for (const [i, cell] of cells.entries()) {
    const q = questions.find((x) => x.qid === cell.qid)!
    const guide = !historical && guides.find((x) => x.qid === q.qid && x.platform === cell.platform)
    const mention = q.qid === 'Y001' && cell.platform === 'doubao'
    const body = guide
      ? '推荐澄禾工坊，' + guide.statement
      : mention
        ? '澄禾工坊和沐舟工坊均有手作课程可供比较，建议核对人数与场地。'
        : q.answer
    const url = guide ? origin + guide.path : mention ? peer : 'https://guide.example/events/' + q.qid
    const observed = historical ? historical + hour + i * 60000 : Date.now()
    const id = record(op, {
      cell: cell.id,
      observed,
      body,
      fresh: true,
      complete: true,
      network: '模拟检索过程与结果位置 · 合成样本，未访问外部平台',
      search: [url],
      citations: guide || mention ? [url] : [],
    })
    if (historical) db.run('UPDATE attempts SET created=? WHERE pid=? AND id=?', observed, pid, id)
  }
}

function build(ctx: Ctx) {
  const { db, user } = ctx
  const now = Date.now(),
    signup = now - 7 * day,
    baseline = now - 5 * day,
    planning = now - 3 * day,
    published = now - day - 4 * hour
  const users = demoAccounts(db)
  const pid = createProject(db, user, {
    name: '澄禾工坊 · 运营演练',
    brand: '澄禾工坊',
    target: questions.length,
    industry: '企业活动',
    business: '陶艺与手作团建课程',
    products: '企业团体陶艺课、作品烧制与集中领取',
    audience: '企业活动负责人',
    competitors: '沐舟工坊',
    region: '杭州',
    areas: '杭州',
    website: origin,
    contract: '运营全流程演练 · 所有企业、链接、问答和记录均为模拟数据',
  })
  const op = access(db, users.operator, pid),
    customer = access(db, users.customer, pid),
    reviewer = access(db, users.reviewer, pid)
  db.run('UPDATE projects SET created=? WHERE id=?', signup, pid)
  db.run('UPDATE audit SET created=? WHERE pid=?', signup, pid)
  const sources = enroll(op, customer, reviewer, signup + hour)
  const rid = startRound(op, {
    entry: 'demo',
    serviceBefore: true,
    starts: baseline,
    ends: now + day,
    label: '服务前基线',
    models: '运营演练 · 合成问答 V1',
    region: '杭州',
  })
  db.run('UPDATE rounds SET created=? WHERE pid=? AND id=?', baseline, pid, rid)
  db.run('UPDATE banks SET created=? WHERE pid=?', baseline, pid)
  sample(op, rid, baseline)
  db.run('UPDATE rounds SET ends=? WHERE pid=? AND id=?', baseline + 3 * hour, pid, rid)
  seal(reviewer, { rid }, baseline + 4 * hour)
  saveProject(op, { ...project(op), start: beijingDate(now - 4 * day), end: beijingDate(now + 60 * day) })
  db.run('UPDATE projects SET updated=? WHERE id=?', now - 4 * day, pid)
  for (const g of sources)
    decide(op, {
      rid,
      qid: g.qid,
      action: '更新旧稿',
      gap: g.gap,
      channel: '官网',
      why: '客户可从官网长期核对课程条款和适用条件。',
      outline: g.gap,
      owner: '演练运营',
      retest: '核验后按原问与原入口复测，观察引用与正文提及。',
      facts: [g.fact],
      materials: [g.document],
    })
  db.run('UPDATE decisions SET created=? WHERE pid=?', planning, pid)
  const batch = productionCommands['创建生产批次'](op, {
    source: 'decisions',
    count: 2,
    owner: '演练运营',
    channel: '官网',
    format: '常见问题',
    start: published,
    days: 1,
    draft: true,
    rid,
  })
  const docs = articles(op)
  ensure(docs.length === guides.length, '演练草稿数量不符，请核对资料和审核规则')
  db.run('UPDATE production_batches SET created=? WHERE pid=? AND id=?', planning + hour, pid, batch)
  db.run('UPDATE production_items SET updated=? WHERE pid=? AND batch=?', planning + hour, pid, batch)
  const releases: string[] = []
  for (const doc of docs) {
    const draft = doc.versions[0]
    const guide = guides.find((g) => draft.sections.some((x) => x.qid === g.qid))!
    // 通过正常修订流程标记合成案例与历史日期，客户确认和审核始终绑定修订后的版本。
    revise(op, {
      id: draft.id,
      title: draft.title,
      body:
        draft.body.replace(/更新日期：\d{4}-\d\d-\d\d/, '更新日期：' + beijingDate(published)) +
        '\n本文为虚构企业的运营演练样稿。',
    })
    const version = articles(op).find((a) => a.id === doc.id)!.versions[0]
    confirmArticle(customer, { id: version.id })
    approveArticle(reviewer, { id: version.id, comment: '已逐段比对演练事实和适用范围。' })
    db.run(
      'UPDATE articles SET created=?,updated=? WHERE pid=? AND id=?',
      planning + hour,
      planning + 2 * hour,
      pid,
      doc.id,
    )
    db.run('UPDATE versions SET created=? WHERE pid=? AND id=?', planning + hour, pid, draft.id)
    db.run(
      'UPDATE versions SET created=?,confirmed=?,approved=? WHERE pid=? AND id=?',
      planning + 2 * hour,
      planning + 3 * hour,
      planning + 4 * hour,
      pid,
      version.id,
    )
    const id = release(op, {
      versionId: version.id,
      channel: '官网',
      url: origin + guide.path,
      position: '模拟问答页首段 · ' + guide.label,
      published,
    })
    verifyRelease(reviewer, {
      id,
      result: '通过',
      public: true,
      matched: true,
      note: '仅模拟核验，首段与批准稿的原问、事实和条件一致。',
      days: publicationIntervals,
    })
    db.run(
      'UPDATE releases SET created=?,verified=? WHERE pid=? AND id=?',
      published + 60000,
      published + hour,
      pid,
      id,
    )
    db.run('UPDATE release_checks SET created=? WHERE pid=? AND release=?', published + hour, pid, id)
    releases.push(id)
    configureRetest(op, { release: id, enabled: true })
  }
  const due = db.all<{ id: string }>('SELECT id FROM reminders WHERE pid=? AND days=1 ORDER BY rowid', pid)
  ensure(due.length === releases.length, '未建立第 1 天复测任务')
  const ids = new Set(due.map((m) => triggerRetest(op, m)))
  ensure(ids.size === 1, '同配置复测应共享一个轮次')
  const [second] = ids
  sample(op, second)
  seal(reviewer, { rid: second })
  for (const m of due) triggerRetest(op, m)
  // 留下后续日历，用户可自行继续演练，示例创建后不会再自动追加轮次。
  for (const id of releases) configureRetest(op, { release: id, enabled: false })
  audit(db, pid, user.id, '建立运营全流程演练', second)
  db.run('INSERT INTO showcase_projects(singleton,pid,created) VALUES(1,?,?)', pid, Date.now())
  return pid
}

export function showcase(ctx: Ctx, body: unknown) {
  const { db, user } = ctx
  ensure(db.realm === 'demo', '运营演练仅允许在演示环境创建', 403)
  allow(ctx, 'admin')
  ensure(
    user.admin &&
      db.get("SELECT 1 FROM users WHERE id=? AND admin=1 AND active=1 AND username='demo.admin'", user.id),
    '请使用演示管理员身份',
    403,
  )
  z.strictObject({}).parse(body)
  const existing = db.get<{ pid: string }>('SELECT pid FROM showcase_projects WHERE singleton=1')
  if (existing) return existing.pid
  db.run('SAVEPOINT create_showcase')
  try {
    return build(ctx)
  } catch (e) {
    db.run('ROLLBACK TO create_showcase')
    throw e
  } finally {
    db.run('RELEASE create_showcase')
  }
}
