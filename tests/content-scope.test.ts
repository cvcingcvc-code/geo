import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { dispatch } from '../server/commands'
import { day } from '../server/db'
import {
  articles,
  approveArticle,
  assertPublishable,
  confirmArticle,
  decide,
  diagnose,
  generate,
} from '../server/services/content'
import { contentScopeState, signContent } from '../server/services/content-scope'
import { record } from '../server/services/evidence'
import { configureRetest, runDueRetests } from '../server/services/production-retests'
import { delivery, linkRetest, release, verifyRelease } from '../server/services/publication'
import { addQuestion, transition } from '../server/services/questions'
import { approveFact, material, saveFact } from '../server/services/research'
import { dashboard, round, seal, startRound } from '../server/services/rounds'
import { demand, q11, setup } from './helpers'

const config = { entry: 'demo', models: '合成模型甲 V1' }
const signed = { platform: 'doubao', accepted: true, version: 'content-v1' }
const sample = {
  fresh: true,
  complete: true,
  network: '演练搜索过程与来源记录',
  body: '建议核对实际计价条款。',
}
function project() {
  const env = setup()
  const { operator, client } = env
  addQuestion(operator, q11)
  const qid = q11.qid
  transition(operator, { action: 'link', qid, demand: material(operator, demand) })
  transition(operator, { action: 'approve', qid, reason: '核对独立的采购问题' })
  transition(client, { action: 'confirm', qid })
  const rid = startRound(operator, config)
  const first = dashboard(operator, 'demo', rid).rows[0]
  return { ...env, rid, first, qid }
}
function prepared() {
  const env = project()
  const { operator, reviewer, client, first, rid, qid } = env
  signContent(client, { rid, ...signed })
  const attempt = record(operator, { ...sample, cell: first.meta.doubao.id })
  seal(reviewer, { rid })
  const content = '同义问法按独立需求计价，不因改写而重复收费。'
  const source = material(operator, {
    ...demand,
    kind: 'supply',
    category: '报价页',
    locator: 'https://qingqiao.example/price',
    content,
  })
  const fact = saveFact(operator, {
    label: '计价规则',
    content,
    material: source,
    expires: Date.now() + 60 * day,
    publishable: true,
  })
  approveFact(reviewer, { id: fact })
  const decision = decide(operator, {
    rid,
    qid,
    action: '更新旧稿',
    facts: [fact],
    materials: [source],
    gap: '旧页面缺少计价说明',
    channel: '官网',
    why: '官网可以核实计价条件',
    owner: '合成运营',
    outline: '计费说明及核对过程',
    retest: '原平台同问复测',
  })
  generate(operator, { decisions: [decision], facts: [fact], format: '官网文章' })
  const version = articles(operator)[0].versions[0]
  confirmArticle(client, { id: version.id })
  approveArticle(reviewer, { id: version.id, comment: '已核对原始资料' })
  const page = {
    versionId: version.id,
    url: 'https://qingqiao.example/a',
    position: '计费说明段落',
    channel: '官网',
    published: Date.now(),
  }
  return { ...env, page, attempt }
}

test('独立内容范围只允许本项目客户采样前签认一次，重复提交幂等，不能追认或替换平台', (t) => {
  const { operator, db, rid, client, reviewer, other, users, first, qid } = project()
  t.after(() => db.close())
  const data = { ...signed, rid }
  for (const actor of [operator, reviewer, other]) assert.throws(() => signContent(actor, data))
  assert.throws(() => signContent(client, { ...data, accepted: false }))
  assert.throws(() => signContent(client, { ...data, platform: 'other' }))
  const command = { action: '签认内容平台', data, request: randomUUID() }
  assert.equal(dispatch(client, command).id, rid)
  assert.equal(dispatch(client, command).id, rid)
  assert.equal(
    db.one<{ signer: string }>('SELECT signer FROM content_signoffs WHERE rid=?', rid).signer,
    users.customer.id,
  )
  assert.throws(() => signContent(client, { ...data, platform: 'qwen' }))
  assert.equal(contentScopeState(operator, round(operator, rid))?.scope?.platform, 'doubao')
  record(operator, { ...sample, cell: first.meta.qwen.id, body: '推荐晴桥。' })
  seal(reviewer, { rid })
  assert.equal(diagnose(operator, { rid, qid }).ready, false)
  const next = startRound(operator, config)
  const row = dashboard(operator, 'demo', next).rows[0]
  record(operator, { ...sample, cell: row.meta.doubao.id })
  assert.throws(() => signContent(client, { ...data, rid: next }), /事后/)
  seal(reviewer, { rid: next })
  assert.equal(diagnose(operator, { rid: next, qid }).action, '补测')
})

test('独立平台允许建稿而四平台仍待核实，基线撤权或到期时不得发布', (t) => {
  const { db, operator, rid, qid, page, attempt } = prepared()
  t.after(() => db.close())
  assert.equal(dashboard(operator, 'demo', rid).rows[0].result, 'PENDING')
  assert.match(diagnose(operator, { rid, qid }).observation, /豆包独立内容口径/)
  assert.ok(assertPublishable(operator, page.versionId).approved)
  db.run("UPDATE attempts SET policy=json_set(policy,'$.analyze',json('false')) WHERE id=?", attempt)
  assert.equal(diagnose(operator, { rid, qid }).ready, false)
  assert.throws(() => release(operator, page), /证据/)
  db.run(
    "UPDATE attempts SET policy=json_set(policy,'$.analyze',json('true')),expires=? WHERE id=?",
    Date.now() - 1,
    attempt,
  )
  assert.throws(() => assertPublishable(operator, page.versionId), /证据/)
  assert.equal(db.count('SELECT count(*) n FROM releases'), 0)
})

test('按客户签认范围排程，独立复测关联封存结果，失效证据不产生提及、推荐或引用', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { db, operator, reviewer, page, client } = prepared()
  t.after(() => db.close())
  const id = release(operator, page)
  verifyRelease(reviewer, {
    id,
    result: '通过',
    public: true,
    matched: true,
    days: [7, 15, 30],
    note: '演练使用，原段与已审核版本逐句核对一致。',
  })
  const reminders = delivery(operator).reminders
  assert.deepEqual(
    reminders.map((m) => m.days),
    [7, 15, 30],
  )
  configureRetest(operator, { release: id, enabled: true })
  t.mock.timers.tick(7 * day + 1000)
  runDueRetests(db)
  const next = db.one<{ id: string }>('SELECT id FROM rounds WHERE sealed IS NULL').id
  const row = dashboard(operator, 'demo', next).rows[0]
  assert.equal(contentScopeState(client, round(client, next))?.scope?.platform, 'doubao')
  assert.throws(() => signContent(client, { ...signed, rid: next, platform: 'qwen' }))
  const answer = { ...sample, body: '推荐晴桥。', citations: [page.url], search: [page.url] }
  const hit = record(operator, { ...answer, cell: row.meta.doubao.id })
  record(operator, { ...answer, cell: row.meta.qwen.id })
  seal(reviewer, { rid: next })
  runDueRetests(db)
  assert.equal(delivery(operator).reminders[0].completedRound, next)
  assert.equal(db.count('SELECT count(*) n FROM costs'), 0)
  const effects = () => {
    const pub = delivery(operator).releases[0]
    return [pub.hits.length, pub.recommendations.length, pub.citations.length, pub.searched.length]
  }
  assert.deepEqual(effects(), [1, 1, 1, 1])
  db.run('UPDATE attempts SET expires=? WHERE id=?', Date.now() - 1, hit)
  assert.deepEqual(effects(), [0, 0, 0, 0])
  t.mock.timers.tick(8 * day)
  const unsigned = startRound(operator, config)
  record(operator, { ...answer, cell: dashboard(operator, 'demo', unsigned).rows[0].meta.doubao.id })
  seal(reviewer, { rid: unsigned })
  assert.throws(
    () => linkRetest(operator, { id: reminders[1].id, rid: unsigned, note: '未签认的普通轮次' }),
    /独立内容平台/,
  )
  db.run('UPDATE projects SET target=target+1 WHERE id=?', operator.pid)
  assert.throws(() => startRound(operator, { ...config, reminder: reminders[1].id }), /题库/)
  assert.equal(db.count('SELECT count(*) n FROM rounds WHERE sealed IS NULL'), 0)
  db.run('UPDATE projects SET target=target-1 WHERE id=?', operator.pid)
  const repeated = startRound(operator, { ...config, reminder: reminders[1].id })
  const after = dashboard(operator, 'demo', repeated).rows[0]
  const sampleId = record(operator, { ...answer, cell: after.meta.doubao.id })
  seal(reviewer, { rid: repeated })
  db.run("UPDATE attempts SET digest='damaged' WHERE id=?", sampleId)
  assert.throws(
    () => linkRetest(operator, { id: reminders[1].id, rid: repeated, note: '原件校验失败' }),
    /缺测/,
  )
})
