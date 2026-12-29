import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { configured, providerSettings, providers, send } from '../server/adapters'
import { safeModel } from '../server/adapters/privacy'
import { askModel } from '../server/agents/assist'
import { providerFixture, url } from './provider-fixture'

const sample = '核对公开资料时要关注哪些信息？'
const wire = providers.doubao.request(sample, '强制搜索', { ARK_MODEL: 'fixture' })
const other = 'https://doc.example/other'

test('检测与生成拒绝误当成型号的其他凭据，校验解码后的响应，不留存可还原的凭据', async () => {
  const token = randomUUID()
  const env = { GENERATION_API_KEY: token, ARK_MODEL: '  ' + token, ARK_API_KEY: randomUUID() }
  assert.equal(safeModel(env.ARK_MODEL, env), '')
  assert.equal(providerSettings('doubao', env).model, '')
  assert.equal(configured('doubao', env), false)
  let dispatched = 0
  const fake = async () => {
    dispatched++
    const raw = JSON.stringify(providerFixture(token).doubao).replace(token, token.replace('-', '\\u002d'))
    return new Response(raw)
  }
  const wrong = providers.doubao.request(sample, '强制搜索', { ARK_MODEL: token })
  assert.deepEqual(await send('doubao', wrong, token, fake), { error: 'restricted' })
  assert.equal(dispatched, 0)
  assert.deepEqual(await send('doubao', wire, token, fake), { error: 'restricted' })
  assert.equal(dispatched, 1)
  const input = { agent: 'C' as const, ref: 'q', source: { text: sample } }
  const output = { ref: input.ref, question: sample, keyword: '行业', audience: '客户', reason: token }
  const content = JSON.stringify(output).replace(token, token.replace('-', '\\u002d'))
  const reply = async () => Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] })
  await assert.rejects(askModel(input, 'fixture', token, reply, 'ark'), /敏感信息/)
})

test('千问与元宝按各自正文角标和唯一来源编号归因，排除数字、思考片段与尾部列表', () => {
  const q = providerFixture(sample).qwen
  const message = q.output.choices[0].message
  message.content = '设备型号[1]，序号【1】。<think>[ref_1]</think>\n参考来源：[ref_1]'
  assert.deepEqual(providers.qwen.parse(q).citations, [])
  message.content = '具体说明[ref_1]。'
  assert.deepEqual(providers.qwen.parse(q).citations, [url])
  q.output.search_info.search_results.push({ index: 1, url: other })
  assert.deepEqual(providers.qwen.parse(q).citations, [])
  const references = q.output.search_info.search_results
  const content = '依据[citation:1]'
  const choices = [{ finish_reason: 'stop', message: { content, references } }]
  assert.deepEqual(providers.yuanbao.parse({ choices }).citations, [])
  references.pop()
  assert.deepEqual(providers.yuanbao.parse({ choices }).citations, [url])
})

test('不采信重复候选、用户原话、旧版离线格式或缺乏来源依据的注释', () => {
  const f = providerFixture('合成回答')
  const first = f.qwen.output.choices[0]
  f.qwen.output.choices.push(first)
  assert.equal(providers.qwen.parse(f.qwen).complete, false)
  f.qwen.output.choices.pop()
  Object.assign(first.message, { role: 'user' })
  assert.equal(providers.qwen.parse(f.qwen).complete, false)
  assert.equal(providers.deepseek.parse(f.deepseek, true).network, '')
  assert.equal(providers.yuanbao.parse(f.yuanbao, true).network, '')
  const call = {
    type: 'deepseek_web_search',
    status: 'completed',
    action: { type: 'search' },
    sources: [{ type: 'url', url }],
  }
  const calls = [call]
  const message = {
    content: '合成回答',
    server_tool_calls: [{ calls }],
    annotations: [{ type: 'url_citation', url_citation: { url: other, start_index: 0, end_index: 2 } }],
  }
  const parse = () => providers.deepseek.parse({ choices: [{ finish_reason: 'stop', message }] }, true)
  assert.deepEqual(parse().search, [url])
  assert.deepEqual(parse().citations, [])
  calls.push({ ...call, status: 'failed', action: { type: 'open_page' } })
  assert.equal(parse().complete, false)
  Object.assign(f.doubao.output[0], { error: { code: 'fixture' } })
  assert.equal(providers.doubao.parse(f.doubao).complete, false)
})

test('错误矩阵只返回安全状态，内部及网关异常需核账，单次请求不自行重放', async () => {
  const cases = [
    [400, 'failed'],
    [401, 'restricted'],
    [402, 'restricted'],
    [403, 'restricted'],
    [404, 'failed'],
    [408, 'timeout'],
    [429, 'rate'],
    [500, 'broken'],
    [502, 'broken'],
    [503, 'failed'],
    [504, 'timeout'],
  ] as const
  const token = randomUUID()
  for (const [status, error] of cases) {
    let n = 0
    const result = await send('doubao', wire, token, async () => {
      n++
      return new Response(token, { status })
    })
    assert.deepEqual(result, { error })
    assert.equal(n, 1)
  }
  const call = (fake: () => Promise<Response>) => send('doubao', wire, token, fake)
  assert.deepEqual(await call(async () => new Response('')), { error: 'broken' })
  assert.deepEqual(await call(async () => Promise.reject(new Error(token))), { error: 'broken' })
  assert.equal((await call(async () => Response.json({ output: [{ type: 'unknown' }] }))).complete, false)
  const f = providerFixture('').doubao
  assert.equal((await call(async () => Response.json(f))).complete, false)
})
