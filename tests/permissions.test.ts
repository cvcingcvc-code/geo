import { checkUpload } from '../server/services/upload'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { buildApp } from '../server/app'
import { Store, day } from '../server/db'
import { access, createAccount, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard, seal } from '../server/services/rounds'
import { record, detail, downloadAttachment } from '../server/services/evidence'
import { saveRule } from '../server/services/rules'
import { exportData, csvFor, archiveFor } from '../server/services/reports'
import { demand, q11 } from './helpers'
const rule = {
  entry: 'app',
  platform: 'qwen',
  config: {
    capture: true,
    retain: true,
    stats: true,
    display: true,
    attachment: true,
    export: true,
    basis: '临时内存合成授权',
  },
}
const answer = {
  fresh: true,
  complete: true,
  network: '模拟检索过程与结果定位',
  body: '晴桥可以提供相关示例。',
}
function temporary(db = new Store('live', ':memory:')) {
  const user = insertUser(db, 'admin', '测试管理员', null, true),
    buyer = insertUser(db, 'client', '测试客户', null)
  const pid = createProject(db, user, { name: '晴桥' })
  db.run('insert into members values(?,?,?)', pid, buyer.id, 'customer')
  const ctx = access(db, user, pid),
    client = access(db, buyer, pid)
  saveRule(ctx, rule)
  addQuestion(ctx, q11)
  transition(ctx, { action: 'link', qid: 'Q011', demand: material(ctx, demand) })
  transition(ctx, { action: 'approve', qid: 'Q011', reason: '确认独立需求' })
  transition(client, { action: 'confirm', qid: 'Q011', entry: 'app' })
  const rid = startRound(ctx, { entry: 'app' })
  const row = dashboard(ctx, 'app', rid).rows[0]
  return { db, ctx, rid, client, cell: row.meta.qwen.id, row }
}
test('撤销留存或缩短期限后，旧记录不得重新暴露', () => {
  const { ctx, cell, db } = temporary()
  record(ctx, { cell, ...answer })
  assert.ok(detail(ctx, cell).attempts[0].proof)
  saveRule(ctx, { ...rule, config: { ...rule.config, days: 1 } })
  const a = detail(ctx, cell).attempts[0]
  assert.ok(a.expires <= a.observed + day)
  saveRule(ctx, { ...rule, config: { ...rule.config, retain: false } })
  assert.equal(db.count('SELECT count(*) n FROM attempts WHERE proof IS NOT NULL'), 0)
  assert.equal(dashboard(ctx, 'app').summary.FOUND, 0)
  saveRule(ctx, rule)
  assert.equal(detail(ctx, cell).attempts[0].proof, null)
  db.close()
})
test('仅授权显示时不能导出该格，下载令牌与项目、用户和时间绑定', async () => {
  const { ctx, cell, db, client, rid } = temporary()
  const sharp = (await import('sharp')).default
  const png = await sharp({ create: { width: 5, height: 5, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  const incoming = (bytes: Buffer) =>
    checkUpload(ctx, {
      action: '提交检测',
      data: { cell, attachment: 'data:image/png;base64,' + bytes.toString('base64') },
    })
  await incoming(png)
  await assert.rejects(incoming(png.subarray(0, 25)))
  await assert.rejects(incoming(Buffer.from('bad type')))
  const token = record(ctx, {
    ...answer,
    cell,
    attachment: 'data:image/png;base64,' + png.toString('base64'),
  })
  const download = new URL(detail(client, cell).attempts[0].attachment!, 'https://example.org')
  const until = Number(download.searchParams.get('until')),
    sig = download.searchParams.get('token')!
  assert.deepEqual(downloadAttachment(client, token, until, sig).bytes, png)
  assert.throws(() => downloadAttachment(ctx, token, until, sig))
  assert.throws(() => downloadAttachment(client, token, Date.now() - 1, sig))
  saveRule(ctx, { ...rule, config: { ...rule.config, export: false } })
  assert.throws(() => downloadAttachment(client, token, until, sig))
  assert.equal(exportData(client, rid, {}).summary.FOUND, 0)
  assert.equal(exportData(client, rid, { verdict: 'PENDING' }).rows.length, 0)
  assert.equal(exportData(client, rid, { verdict: 'FOUND' }).rows.length, 0)
  assert.equal(exportData(client, rid, {}).rows[0].meta.qwen.count, 0)
  assert.equal(dashboard(client, 'app', rid).summary.FOUND, 1)
  db.close()
})
test('原始证据完整性异常时，矩阵、详情和导出降级为待核实', () => {
  const { db, ctx, client, rid, cell } = temporary()
  const id = record(ctx, { ...answer, cell })
  assert.equal(dashboard(client, 'app').summary.FOUND, 1)
  db.run("UPDATE attempts SET digest='synthetic-invalid' WHERE id=?", id)
  const d = detail(client, cell)
  assert.equal(d.attempts[0].proof, null)
  assert.equal(d.cell.verdict, 'UNKNOWN')
  assert.equal(dashboard(client, 'app').summary.FOUND, 0)
  assert.equal(exportData(client, rid, {}).summary.PENDING, 1)
  db.close()
})
test('未经留存许可的唯一标记不进入数据库、HTTP、日志、导出或快照', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jl-geo-test-')),
    path = join(dir, 'restricted.sqlite')
  const { ctx, rid, row, db, client } = temporary(new Store('live', path))
  const marker = 'PROHIBITED_' + randomUUID()
  const app = await buildApp(db)
  const token = 'test-' + randomUUID()
  const { sha } = await import('../server/db')
  db.run('INSERT INTO sessions VALUES(?,?,?)', sha(token), ctx.user.id, Date.now() + day)
  const headers = { cookie: 'geo_session=' + token, 'x-geo-request': '1' }
  const logs: string[] = []
  const old = console.error
  console.error = (...args) => logs.push(args.join(' '))
  try {
    const cell = row.meta.yuanbao.id
    const payload = {
      request: randomUUID(),
      action: '提交检测',
      data: { cell, ...answer, body: marker, network: marker, attachment: marker },
    }
    const url = '/api/projects/' + ctx.pid + '/actions'
    const post = await app.inject({ method: 'POST', url, payload, headers })
    assert.equal(post.statusCode, 200)
    assert.equal(post.body.includes(marker), false)
    const get = await app.inject({
      method: 'GET',
      url: '/api/projects/' + ctx.pid + '/cells/' + cell,
      headers,
    })
    assert.equal(get.headers['cache-control'], 'private, no-store')
    assert.equal(get.body.includes(marker), false)
    assert.equal(get.json().cell.verdict, 'UNKNOWN')
    seal(ctx, { rid })
    const report = exportData(client, rid, {})
    assert.ok(!csvFor(report).includes(marker))
    const zip = unzipSync(await archiveFor(client, report))
    for (const item of Object.values(zip)) assert.ok(!Buffer.from(item).includes(marker))
    assert.ok(!JSON.stringify(dashboard(client, 'app', rid)).includes(marker))
    for (const file of readdirSync(dir)) assert.equal(readFileSync(join(dir, file)).includes(marker), false)
    assert.ok(!logs.join(' ').includes(marker))
    assert.throws(() => saveRule(ctx, { ...rule, entry: 'api', platform: 'yuanbao' }))
  } finally {
    console.error = old
    await app.close()
    db.close()
  }
})
test('HTTP 权限、越权、重放、撤销、回滚与服务重启后持久化', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'jl-test-')), 'persist.sqlite')
  const { db, ctx, client, rid, cell } = temporary(new Store('live', path))
  const other = createProject(db, ctx.user, { name: '非本客户项目' })
  const user = await createAccount(db, 'real.test', '本地合成用户', 'local-only-fake-password')
  db.run('INSERT INTO members VALUES(?,?,?)', ctx.pid, user.id, 'customer')
  let app = await buildApp(db)
  const url = '/api/projects/' + ctx.pid
  const headers = { 'x-geo-request': '1' }
  assert.equal((await app.inject({ url })).statusCode, 401)
  const sign = await app.inject({
    method: 'POST',
    url: '/api/login',
    headers,
    payload: { username: user.username, password: 'local-only-fake-password' },
  })
  assert.equal(sign.statusCode, 200)
  assert.match(String(sign.headers['set-cookie']), /HttpOnly/)
  assert.match(String(sign.headers['set-cookie']), /SameSite=Strict/)
  const auth = { ...headers, cookie: 'geo_session=' + sign.cookies[0].value }
  assert.equal((await app.inject({ url, headers: auth })).statusCode, 200)
  for (const suffix of [
    '',
    '/cells/' + cell,
    '/export/' + rid + '/csv',
    '/shares/unknown',
    '/attachments/unknown',
    '/article/unknown',
    '/advice/' + rid + '/Q011',
  ]) {
    assert.equal(
      (await app.inject({ url: '/api/projects/' + other + suffix, headers: auth })).statusCode,
      404,
    )
  }
  const command = { action: '更新档案', request: randomUUID(), data: { name: '禁止越权' } }
  assert.equal(
    (await app.inject({ method: 'POST', url: url + '/actions', headers: auth, payload: command }))
      .statusCode,
    403,
  )
  const draw = { action: '随机抽查', request: randomUUID(), data: { rid } }
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await app.inject({ method: 'POST', url: url + '/actions', headers: auth, payload: draw }))
        .statusCode,
      200,
    )
  assert.equal(dashboard(client, 'app', rid).draws.length, 1)
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: url + '/actions',
        headers: { ...auth, 'sec-fetch-site': 'cross-site' },
        payload: draw,
      })
    ).statusCode,
    403,
  )
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: url + '/actions',
        headers: auth,
        payload: { ...command, data: 'x'.repeat(4 * 1024 * 1024) },
      })
    ).statusCode,
    413,
  )
  assert.throws(() =>
    db.transaction(() => {
      record(ctx, { cell, ...answer })
      throw new Error('回滚')
    }),
  )
  assert.equal(detail(ctx, cell).attempts.length, 0)
  record(ctx, { cell, ...answer })
  await app.close()
  db.close()
  const reopened = new Store('live', path)
  app = await buildApp(reopened)
  const refreshed = await app.inject({ url, headers: auth })
  assert.equal(refreshed.json().summary.FOUND, 1)
  assert.equal(refreshed.json().draws.length, 1)
  assert.equal(refreshed.json().members.length, 0)
  assert.equal(
    (await app.inject({ method: 'POST', url: '/api/logout', headers: auth, payload: {} })).statusCode,
    200,
  )
  assert.equal((await app.inject({ url, headers: auth })).statusCode, 401)
  await app.close()
  reopened.close()
})
