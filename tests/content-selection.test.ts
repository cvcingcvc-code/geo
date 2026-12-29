import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { sameContentConfig } from '../shared/content-comparison'
import { modelInput } from '../server/agents/assist'
import { saveLimits } from '../server/agents/queue'
import { access, insertUser, type Ctx } from '../server/auth'
import { Store } from '../server/db'
import { contentScopeState, signContent } from '../server/services/content-scope'
import { createProject } from '../server/services/enterprise'
import { record } from '../server/services/evidence'
import { confirmBillingOrder, createBillingOrder, getMembershipState } from '../server/services/membership'
import { addQuestion, transition } from '../server/services/questions'
import { material } from '../server/services/research'
import { readRows, round, seal, startRound } from '../server/services/rounds'
import { saveRule } from '../server/services/rules'
import { demand, q11, setup } from './helpers'

function question(operator: Ctx, client: Ctx, entry: string) {
  const qid = q11.qid
  addQuestion(operator, q11)
  transition(operator, { action: 'link', qid, demand: material(operator, demand) })
  transition(operator, { action: 'approve', qid, reason: '已核对需求差异' })
  transition(client, { action: 'confirm', qid, entry })
}
const consent = { platform: 'doubao', version: 'content-v1', accepted: true }
test('单题优化仅发送签认平台可导出的汇总，另一平台的有效回答不能代替失效或受限样本', (t) => {
  const { operator, client, reviewer, db } = setup()
  t.after(() => db.close())
  question(operator, client, 'demo')
  const rid = startRound(operator, { entry: 'demo', models: '合成模型甲' })
  signContent(client, { ...consent, rid })
  const row = readRows(operator, round(operator, rid))[0]
  const base = { complete: true, fresh: true, network: '模拟检索过程与返回结果' }
  const id = record(operator, { ...base, cell: row.meta.doubao.id, body: '可按企业实际情况核对。' })
  record(operator, { ...base, cell: row.meta.qwen.id, body: '推荐晴桥。' })
  seal(reviewer, { rid })
  const read = () => modelInput(operator, { agent: 'E', rid, ref: q11.qid })
  const scoped = contentScopeState(operator, round(operator, rid))!
  assert.equal(scoped.items[0].result, 'NOT_FOUND')
  assert.equal(readRows(operator, round(operator, rid))[0].result, 'FOUND')
  assert.deepEqual(read().source.observed, {
    entry: 'demo',
    strategy: '自然触发',
    platform: 'doubao',
    platforms: 1,
    questions: 1,
    valid: 1,
    found: 0,
    notFound: 1,
    pending: 0,
    comparable: 0,
    gained: null,
    lost: null,
  })
  assert.doesNotMatch(JSON.stringify(read()), /晴桥|qwen|模拟检索/)
  db.run("UPDATE attempts SET policy=json_set(policy,'$.export',json('false')) WHERE id=?", id)
  assert.throws(read, /导出/)
  db.run(
    "UPDATE attempts SET policy=json_set(policy,'$.export',json('true')),expires=? WHERE id=?",
    Date.now() - 1,
    id,
  )
  assert.throws(read)
})

test('签认平台的 API 配置必须可用、授权且有预算与合同权益，变更无关平台不改变独立口径', (t) => {
  const settings = {
    ALLOW_DETECTION: 'true',
    DOUBAO_ENABLED: 'true',
    DOUBAO_TERMS_CONFIRMED: 'true',
    ARK_MODEL: 'synthetic-v1',
    ARK_API_KEY: randomUUID(),
    PAUSE_PAID: 'false',
    SITE_DAILY_CENTS: '200',
    DETECTION_DAILY_CENTS: '200',
    GEO_REQUIRE_ENTITLEMENTS: 'false',
  }
  const saved = Object.keys(settings).map((k) => [k, process.env[k]] as const)
  Object.assign(process.env, settings)
  t.after(() => {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })
  const db = new Store('live', ':memory:')
  t.after(() => db.close())
  const owner = insertUser(db, 'test-owner', '合成管理员', null, true)
  const buyer = insertUser(db, 'test-buyer', '合成客户', null)
  const pid = createProject(db, owner, { name: '晴桥', target: 1 })
  db.run("INSERT INTO members VALUES(?,?,'customer')", pid, buyer.id)
  const operator = access(db, owner, pid)
  const client = access(db, buyer, pid)
  question(operator, client, 'api')
  saveRule(operator, {
    entry: 'api',
    platform: 'doubao',
    config: {
      capture: true,
      retain: true,
      display: true,
      stats: true,
      analyze: true,
      paid: true,
      unitCents: 20,
      basis: '合成测试授权',
    },
  })
  const rid = startRound(operator, { entry: 'api', models: settings.ARK_MODEL, strategy: '强制搜索' })
  const r = round(operator, rid)
  const approve = () => signContent(client, { ...consent, rid })
  assert.throws(approve)
  saveLimits(operator, {
    active: true,
    maxCalls: 2,
    accountCalls: 2,
    maxCents: 60,
    accountCents: 60,
    concurrent: 1,
    perMinute: 1,
  })
  const available = () => contentScopeState(client, r)?.options
  assert.deepEqual(available(), ['doubao'])
  for (const [name, value] of Object.entries({
    ARK_API_KEY: '',
    ARK_MODEL: 'synthetic-v2',
    DOUBAO_TERMS_CONFIRMED: 'false',
    DETECTION_DAILY_CENTS: '1',
    ALLOW_DETECTION: 'false',
    PAUSE_PAID: 'true',
    GEO_REQUIRE_ENTITLEMENTS: 'true',
  })) {
    process.env[name] = value
    assert.throws(approve)
    Object.assign(process.env, settings)
  }
  const order = createBillingOrder(operator, { tier: 'standard', months: 1, amountFen: 30000 })
  confirmBillingOrder(operator, { id: order, contractRef: 'SYNTHETIC-CONTRACT' })
  const m = getMembershipState(operator).membership
  const grant = (revision: number, platform: string) =>
    db.run(
      'INSERT INTO service_grants(pid,revision,tier,starts,ends,detections,generations,models,downloads,approved_by,created) VALUES(?,?,?,?,?,2,0,?,0,?,?)',
      pid,
      revision,
      m.tier,
      m.startedAt!,
      m.expiresAt!,
      JSON.stringify([platform]),
      owner.id,
      Math.max(Date.now(), m.updatedAt ?? 0),
    )
  grant(1, 'qwen')
  assert.throws(approve)
  grant(2, 'doubao')
  assert.equal(approve(), rid)
  assert.equal(db.count('SELECT count(*) n FROM jobs'), 0)
  assert.equal(db.count('SELECT count(*) n FROM costs'), 0)
  const other = {
    ...r,
    signature: 'another',
    config: { ...r.config, provider: { ...r.config.provider!, qwen: 'changed' } },
  }
  assert.equal(sameContentConfig(r, other), false)
  assert.equal(sameContentConfig(r, other, 'doubao'), true)
  assert.equal(sameContentConfig(r, other, 'qwen'), false)
  assert.equal(sameContentConfig(r, { ...other, bank: 'changed' }, 'doubao'), false)
  assert.equal(
    sameContentConfig(r, { ...other, config: { ...other.config, region: '宁波' } }, 'doubao'),
    false,
  )
})
