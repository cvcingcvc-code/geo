import test from 'node:test'
import assert from 'node:assert/strict'
import { Store } from '../server/db'
import { captureReceipt, receiptList } from '../server/supplier-receipts'
import { send, providers } from '../server/adapters'
import { providerFixture } from './provider-fixture'
import { buildApp } from '../server/app'

test('脱敏核账保留请求编号和用量，不能记录密钥、正文、臆测用量或开放匿名访问', async () => {
  const db = new Store('live', ':memory:')
  const app = await buildApp(db)
  try {
    const key = 'synthetic-secret-never-save'
    const wire = providers.doubao.request('哪些行业资料可以核查？', '强制搜索', { ARK_MODEL: 'synthetic' })
    const ok = await send(
      'doubao',
      wire,
      key,
      async () =>
        Response.json(
          {
            ...providerFixture('不可写入回执的正文').doubao,
            id: 'response-synthetic',
            usage: { input_tokens: 20, output_tokens: 8 },
          },
          { headers: { 'x-request-id': 'reference-synthetic' } },
        ),
      captureReceipt(db, 'one', '初查', 'doubao', true),
    )
    assert.ok(ok.complete)
    await send(
      'doubao',
      wire,
      key,
      async () => new Response('', { status: 429, headers: { 'x-request-id': key } }),
      captureReceipt(db, 'two', '检测', 'doubao', true),
    )
    const a = receiptList(db, 'one')[0]
    assert.deepEqual([a.inputs, a.outputs, a.reference, a.simulated], [20, 8, 'reference-synthetic', 1])
    const b = receiptList(db, 'two')[0]
    assert.deepEqual([b.inputs, b.outputs, b.reference, b.http], [null, null, null, 429])
    const all = receiptList(db)
    assert.equal(all.length, 2)
    assert.doesNotMatch(JSON.stringify(all), /synthetic-secret|不可写入|行业资料/)
    assert.equal((await app.inject({ url: '/api/spending/receipts' })).statusCode, 401)
  } finally {
    await app.close()
    db.close()
  }
})

test('回执头意外携带另一通道凭据时不写入数据库', () => {
  const db = new Store('live', ':memory:')
  const env = { ...process.env }
  try {
    process.env.GENERATION_API_KEY = 'synthetic-internal-generation'
    const record = captureReceipt(db, 'hidden', '检测', 'qwen', true)
    record(new Response('', { headers: { 'x-request-id': process.env.GENERATION_API_KEY } }), 'other')
    assert.equal(receiptList(db, 'hidden')[0].reference, null)
  } finally {
    process.env = env
    db.close()
  }
})
