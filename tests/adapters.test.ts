import test from 'node:test'
import assert from 'node:assert/strict'
import { providers, send, providerFingerprint } from '../server/adapters'
import { platforms } from '../shared/coverage'
const url = 'https://doc.example/1'
const answer = '问答内容'
const fixtures = {
  doubao: {
    status: 'completed',
    output: [
      {
        type: 'doubao_app_call',
        status: 'completed',
        blocks: [
          { type: 'search', status: 'completed', results: [{ text_card: { url, index: 1 } }] },
          { type: 'output_text', status: 'completed', text: answer },
        ],
      },
    ],
  },
  qwen: {
    output: {
      choices: [{ finish_reason: 'stop', message: { content: answer + '[ref_1]' } }],
      search_info: { search_results: [{ url, index: 1 }] },
    },
  },
  yuanbao: {
    choices: [{ finish_reason: 'stop', message: { content: answer } }],
    search_info: { search_results: [{ url }] },
    citation: { references: [{ url }] },
  },
  deepseek: {
    choices: [{ finish_reason: 'stop', message: { content: answer, reasoning_content: '不应进入回答' } }],
    tool_calls: [{ type: 'web_search', status: 'completed', results: [{ url }] }],
  },
}
test('四个连接器只用中立单轮问题，解析合成响应并区分配置与实际检索', async () => {
  const settings = {
    ARK_MODEL: 'demo',
    QWEN_MODEL: 'demo',
    YUANBAO_AGENT_ID: 'agent',
    YUANBAO_URL: 'https://example.tencentcloud.com/v1/chat/completions',
    DEEPSEEK_MODEL: 'demo',
  }
  const text = '采购报价如何核对？'
  for (const p of platforms) {
    const provider = providers[p]
    const req = provider.request(text, '自然触发', settings)
    assert.ok(req.url.startsWith('https://'))
    assert.ok(JSON.stringify(req.body).includes(text))
    assert.ok(!JSON.stringify(req.body).includes('晴桥'))
    assert.ok(providerFingerprint(p, settings))
    const result = provider.parse(fixtures[p])
    assert.ok(result.complete && result.network && result.fresh)
    assert.ok(result.body.includes(answer) && !result.body.includes('不应进入回答'))
    assert.deepEqual(result.search, [url])
    assert.equal(
      provider.parse({
        enable_search: true,
        choices: [{ message: { content: answer }, finish_reason: 'stop' }],
      }).network,
      '',
    )
    assert.equal(provider.parse({}).complete, false)
    const fake = async () => new Response('{"message":"不可留存的标记"}', { status: 429 })
    assert.deepEqual(await send(p, req, 'fake', fake), { error: 'rate' })
  }
  assert.equal(providers.doubao.parse(fixtures.doubao).citations.length, 0)
  assert.equal(providers.qwen.parse(fixtures.qwen).citations.length, 1)
  assert.equal(
    providers.deepseek.parse({
      choices: [{ finish_reason: 'stop', message: { content: answer } }],
      search_results: [{ url }],
    }).network,
    '',
  )
  assert.throws(() =>
    providers.yuanbao.request(text, '自然触发', { ...settings, YUANBAO_URL: 'http://127.0.0.1' }),
  )
})
test('响应中断、工具失败、拒答或截断时不能计入有效采样', async () => {
  const req = providers.qwen.request('如何检查需求清单？', '自然触发', { QWEN_MODEL: 'demo' })
  assert.equal((await send('qwen', req, 'fake', async () => new Response('{"broken":'))).error, 'broken')
  const q = structuredClone(fixtures.qwen)
  q.output.choices[0].finish_reason = 'length'
  assert.equal(providers.qwen.parse(q).complete, false)
  const d = structuredClone(fixtures.doubao)
  d.output[0].blocks[0].status = 'failed'
  assert.equal(providers.doubao.parse(d).network, '')
  assert.equal(
    providers.qwen.parse({
      output: {
        ...q.output,
        choices: [{ finish_reason: 'stop', message: { refusal: true, content: answer } }],
      },
    }).error,
    'refusal',
  )
})
