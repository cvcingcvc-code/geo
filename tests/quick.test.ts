import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../server/app'
import { Store, day } from '../server/db'
import { cleanQuick, runQuick } from '../server/quick'
import { providerFixture } from './provider-fixture'

const company = '合成青栀工业设备有限公司'
const input = { company, industry: '工业设备', consent: true, external: true, notice: 'quick-v2' }
async function fixture(allow = false) {
  const env = { ...process.env }
  Object.assign(process.env, {
    ALLOW_QUICK_DETECTION: String(allow),
    QUICK_UNIT_CENTS: '25',
    QUICK_DAILY_CENTS: '100',
    QUICK_POLICY_ID: 'synthetic-v1',
    ARK_MODEL: 'synthetic',
    ARK_API_KEY: allow ? 'synthetic-key' : '',
    DOUBAO_ENABLED: 'true',
    DOUBAO_TERMS_CONFIRMED: 'true',
    ALLOW_DETECTION: 'true',
    SITE_DAILY_CENTS: '100',
    DETECTION_DAILY_CENTS: '100',
    GEO_LEAD_KEY: 'ab'.repeat(32),
  })
  const db = new Store('live', ':memory:')
  const app = await buildApp(db)
  async function visitor() {
    const start = await app.inject({ url: '/api/quick' })
    assert.equal(start.statusCode, 200)
    const cookie = start.cookies.find((v) => v.name === 'geo_quick')
    assert.ok(cookie?.httpOnly)
    const cookies = { geo_quick: cookie.value }
    return {
      read: (id: string) => app.inject({ url: '/api/quick/' + id, cookies }),
      post: (data: object, path = '') =>
        app.inject({
          method: 'POST',
          url: '/api/quick' + path,
          cookies,
          headers: { 'content-type': 'application/json', 'x-geo-request': '1' },
          payload: data,
        }),
    }
  }
  return {
    db,
    visitor,
    async close() {
      await app.close()
      db.close()
      for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k]
      Object.assign(process.env, env)
    },
  }
}

test('匿名初查按会话隔离，拒绝自选问题、缺少同意与同名未消歧，无密钥不产生检测结果', async () => {
  const context = await fixture()
  const { visitor, db } = context
  try {
    const a = await visitor()
    const b = await visitor()
    assert.equal((await a.post({ ...input, questions: Array(150).fill('测试') })).statusCode, 400)
    assert.equal((await a.post({ ...input, consent: false })).statusCode, 400)
    assert.equal((await a.post({ ...input, company: '青栀' })).statusCode, 400)
    assert.equal((await a.post({ ...input, company: '张三', city: '上海' })).statusCode, 400)
    const preview = (await a.post({ company }, '/preview')).json()
    const alias = (
      await a.post({ company: '青栀', legal: company, specialty: '工业自动化' }, '/preview')
    ).json()
    assert.equal(alias.industry, '工业设备')
    assert.equal(alias.need, '')
    assert.ok(!JSON.stringify(alias.questions).includes('青栀'))
    assert.equal((await a.post({ company: '有误', domain: 'test.local' }, '/preview')).statusCode, 400)
    assert.equal(preview.industry, '工业设备')
    assert.equal(preview.questions.length, 3)
    const local = { ...input, external: false }
    const result = await a.post(local)
    assert.equal(result.statusCode, 202)
    const task = result.json()
    assert.equal(task.state, 'review')
    assert.equal(task.answers.length, 0)
    assert.equal((await a.post(local)).json().id, task.id)
    assert.equal((await b.read(task.id)).statusCode, 404)
    assert.equal((await a.read(task.id)).json().company, company)
    const lead = { contact: '13800000000', consent: true }
    const route = '/' + task.id + '/lead'
    assert.equal((await b.post(lead, route)).statusCode, 404)
    assert.equal((await a.post({ ...lead, consent: false }, route)).statusCode, 400)
    const receipt = await a.post(lead, route)
    assert.ok(receipt.json().id)
    assert.equal((await a.read(task.id)).json().receipt, receipt.json().id)
    assert.equal((await a.post(local)).json().receipt, receipt.json().id)
    assert.equal((await b.post(local)).json().receipt || '', '')
    assert.equal((await b.read(task.id)).statusCode, 404)
    assert.ok(!receipt.body.includes(lead.contact))
    assert.equal((await a.post(lead, route)).json().id, receipt.json().id)
    assert.equal((await a.post({}, route + '/revoke')).statusCode, 200)
    assert.equal((await a.post(local)).json().receipt, '')
    assert.equal(await runQuick(db, async () => assert.fail('缺少密钥时不允许外发')), false)
    assert.equal(db.count('SELECT count(*) n FROM quick_attempts'), 0)
    cleanQuick(db, Date.now() + 2 * day)
    assert.equal((await a.read(task.id)).statusCode, 404)
  } finally {
    await context.close()
  }
})

test('三题单轮按题预占，合成回答与真实采样分开，失败不计未提及，超时不重放', async () => {
  const context = await fixture(true)
  const { visitor, db } = context
  try {
    const a = await visitor()
    const task = (await a.post(input)).json()
    assert.equal(task.state, 'queued')
    await assert.rejects(runQuick(db), /禁止连接真实/)
    await assert.rejects(runQuick(db, fetch), /仅允许/)
    const sent: string[] = []
    const fake = async (_url: string, options: RequestInit) => {
      const body = JSON.parse(String(options.body))
      sent.push(body.input)
      assert.equal(body.store, false)
      assert.ok(!String(options.body).includes(company))
      if (sent.length === 1) return Response.json(providerFixture(company + '提供服务').doubao)
      if (sent.length === 2) return Response.json(providerFixture('其他企业提供服务').doubao)
      throw new DOMException('合成超时', 'TimeoutError')
    }
    await Promise.all([runQuick(db, fake), runQuick(db, fake)])
    assert.equal(sent.length, 1)
    await runQuick(db, fake)
    await runQuick(db, fake)
    assert.equal(await runQuick(db, fake), false)
    const report = (await a.read(task.id)).json()
    assert.equal(new Set(sent).size, 3)
    assert.equal(report.valid, 2)
    assert.equal(report.state, 'partial')
    assert.deepEqual(
      report.answers.map((x: { verdict: string }) => x.verdict),
      ['HIT', 'MISS', 'UNKNOWN'],
    )
    assert.equal(report.answers[0].source, '离线协议测试')
    assert.equal(db.count('SELECT sum(cents) n FROM quick_attempts'), 75)
    assert.equal(db.count("SELECT count(*) n FROM quick_attempts WHERE status='uncertain'"), 1)
    process.env.DOUBAO_TERMS_CONFIRMED = 'false'
    const restricted = (await a.read(task.id)).json()
    assert.equal(restricted.state, 'review')
    assert.deepEqual(restricted.answers, [])
    assert.equal(db.count('SELECT count(*) n FROM quick_tasks WHERE valid=2'), 1)
  } finally {
    await context.close()
  }
})

test('降额、撤权和中止均能阻止继续扣费，删除后无法查看任务', async () => {
  const context = await fixture(true)
  const { visitor, db } = context
  try {
    const a = await visitor()
    const task = (await a.post(input)).json()
    process.env.QUICK_DAILY_CENTS = '1'
    const blocked = async () => assert.fail('预算或授权失效后仍有外发')
    await runQuick(db, blocked)
    assert.equal((await a.read(task.id)).json().state, 'review')
    assert.equal(db.count('SELECT count(*) n FROM quick_attempts'), 0)
    assert.equal((await a.post({}, '/' + task.id + '/delete')).statusCode, 200)
    assert.equal((await a.read(task.id)).statusCode, 404)
    process.env.QUICK_DAILY_CENTS = '100'
    const second = (await a.post({ ...input, company: '合成雨桥工业设备有限公司' })).json()
    process.env.DOUBAO_TERMS_CONFIRMED = 'false'
    await runQuick(db, blocked)
    assert.equal((await a.read(second.id)).json().state, 'review')
    assert.equal((await a.post({ ...input, external: false })).statusCode, 429)
  } finally {
    await context.close()
  }
})

test('访客任务运行中断后转人工核查，迟到的结果不能覆盖，保留原预占', async () => {
  const context = await fixture(true)
  const { visitor, db } = context
  try {
    const a = await visitor()
    const task = (await a.post(input)).json()
    await runQuick(db, async () => {
      cleanQuick(db, Date.now() + 660_000)
      return Response.json(providerFixture('迟到的合成回答').doubao)
    })
    const report = (await a.read(task.id)).json()
    assert.equal(report.state, 'review')
    assert.equal(report.answers.length, 0)
    assert.equal(db.count("SELECT count(*) n FROM quick_attempts WHERE status='uncertain'"), 1)
    assert.equal(await runQuick(db, async () => assert.fail('中断后不可自动重发')), false)
  } finally {
    await context.close()
  }
})

test('脱敏回答可回查其他企业与独立引用，数据异常时不展示未经校验的历史结果', async () => {
  const context = await fixture(true)
  const { visitor, db } = context
  try {
    const a = await visitor()
    const task = (await a.post({ ...input, domain: 'doc.example' })).json()
    const other = '合成黄栀工业设备有限公司'
    const answer = company + '、' + other + '。联系电话 138 0000 0000。参考 [1]'
    await runQuick(db, async () => Response.json(providerFixture(answer).doubao))
    const report = (await a.read(task.id)).json()
    const first = report.answers[0]
    assert.deepEqual(first.candidates, [other])
    assert.equal(first.question, report.questions[0])
    assert.match(first.digest, /^[a-f0-9]{64}$/)
    assert.ok(!first.body.includes('138 0000 0000'))
    assert.equal(first.official, true)
    assert.ok(first.advice)
    const copy = report.answers
    copy[0].body = '合成不一致记录'
    db.run('UPDATE quick_tasks SET answers=? WHERE id=?', JSON.stringify(copy), task.id)
    const withheld = (await a.read(task.id)).json()
    assert.equal(withheld.state, 'review')
    assert.deepEqual(withheld.answers, [])
  } finally {
    await context.close()
  }
})

test('商业模式核对公示主体和受理渠道，禁止未配置时收集电话和开启公开初查', async () => {
  const context = await fixture(true)
  try {
    process.env.GEO_REQUIRE_ENTITLEMENTS = 'true'
    process.env.GEO_PUBLIC_ENTITY = ''
    process.env.GEO_PRIVACY_EMAIL = ''
    const session = await context.visitor()
    const res = await session.post(input)
    assert.equal(res.statusCode, 409)
    const local = (await session.post({ ...input, external: false })).json()
    assert.ok(local.id)
    const contact = await session.post({ consent: true, contact: '13900000001' }, '/' + local.id + '/lead')
    assert.equal(contact.statusCode, 503)
    assert.equal(context.db.count('SELECT count(*) n FROM sales_leads'), 0)
    assert.equal(context.db.count('SELECT count(*) n FROM public_costs'), 0)
  } finally {
    await context.close()
  }
})

test('有效咨询仍在时先保留初查和自助撤回入口，撤回后才可删除', async () => {
  const ctx = await fixture()
  try {
    const owner = await ctx.visitor()
    const task = (await owner.post({ ...input, external: false })).json()
    const path = '/' + task.id
    const data = { contact: '13900000008', consent: true }
    const result = await owner.post(data, path + '/lead')
    assert.equal(result.statusCode, 200)
    const receipt = result.json().id
    assert.ok(receipt)
    const blocked = await owner.post({}, path + '/delete')
    assert.equal(blocked.statusCode, 409)
    assert.match(blocked.body, /先撤回/)
    assert.equal((await owner.read(task.id)).json().receipt, receipt)
    assert.equal(ctx.db.count('SELECT count(*) n FROM sales_leads'), 1)
    assert.equal((await owner.post({}, path + '/lead/revoke')).statusCode, 200)
    assert.equal(ctx.db.count('SELECT count(*) n FROM sales_leads'), 0)
    assert.equal((await owner.post({}, path + '/delete')).statusCode, 200)
    assert.equal((await owner.read(task.id)).statusCode, 404)
    assert.equal(ctx.db.count('SELECT count(*) n FROM public_costs'), 0)
  } finally {
    await ctx.close()
  }
})
