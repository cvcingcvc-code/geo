import test from 'node:test'
import assert from 'node:assert/strict'
import { configured, providerSettings, providers, send } from '../server/adapters'
import { askModel } from '../server/agents/assist'
import { providerFixture, url } from './provider-fixture'

const question = '如何选择设备服务商？'
const second = 'https://doc.example/2'
const agentUrl = 'https://agentapi.tybas.cloud.tencentcs.com/openapi/v1/chat/completions'
const ark = { ARK_MODEL: 'offline', ARK_API_KEY: 'offline-key' }

test('豆包助手使用单一功能、全新会话、关闭上下文存储并发送专用头', async () => {
  for (const strategy of ['自然触发', '强制搜索']) {
    const req = providers.doubao.request(question, strategy, ark)
    const body = JSON.parse(JSON.stringify(req.body))
    assert.equal(body.store, false)
    assert.equal(body.stream, false)
    assert.equal(body.input, question)
    assert.equal(body.previous_response_id, undefined)
    assert.equal(body.tools.length, 1)
    assert.equal(body.tools[0].type, 'doubao_app')
    const mode = body.tools[0].feature
    const active = Object.keys(mode).filter((k) => mode[k].type === 'enabled')
    assert.deepEqual(active, [strategy === '强制搜索' ? 'ai_search' : 'chat'])
    const proof = await send('doubao', req, 'test-only', async (target, opts) => {
      assert.equal(target, 'https://ark.cn-beijing.volces.com/api/v3/responses')
      assert.equal(new Headers(opts.headers).get('ark-beta-doubao-app'), 'true')
      assert.equal(opts.redirect, 'error')
      return Response.json(providerFixture('示例说明').doubao)
    })
    assert.equal(proof.complete, true)
    assert.deepEqual(proof.search, [url])
    assert.deepEqual(proof.citations, [])
  }
})

test('完成的检索与正文引用分开，截断和拒答不能回退到其他片段', () => {
  const { doubao } = providerFixture('正文')
  const mixed = { ...doubao, output: [...doubao.output, ...doubao.output] }
  assert.equal(providers.doubao.parse(mixed).complete, false)
  const chat = { ...doubao, output: doubao.output.map((x) => ({ ...x, feature: 'chat' })) }
  assert.equal(providers.doubao.parse(chat).network, '')
  const message = {
    type: 'message',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text: '正文', annotations: [{ type: 'url_citation', url: second }] }],
  }
  const parse = (status: string) =>
    providers.doubao.parse({ ...doubao, output: [...doubao.output, { ...message, status }] })
  assert.deepEqual(parse('completed').search, [url])
  assert.deepEqual(parse('completed').citations, [second])
  assert.equal(parse('incomplete').complete, false)
  assert.equal(providers.doubao.parse({ ...doubao, status: 'failed' }).complete, false)
  const refused = { ...message, content: [{ type: 'refusal' }] }
  assert.equal(providers.doubao.parse({ ...doubao, output: [...doubao.output, refused] }).error, 'refusal')
  assert.equal(providers.doubao.parse({ ...doubao, output: [message] }).network, '')
})

test('元宝使用指定端点和智能体请求头。来源没有正文角标时不算引用', async () => {
  const cfg = { YUANBAO_AGENT_ID: 'test-agent', YUANBAO_URL: agentUrl }
  const req = providers.yuanbao.request(question, '自然触发', cfg)
  assert.equal(req.body.agent_id, undefined)
  assert.throws(() =>
    providers.yuanbao.request(question, '自然触发', { ...cfg, YUANBAO_URL: agentUrl + '/' }),
  )
  const message = {
    content: '正文[citation:3]，另有[1]人',
    references: [
      { index: 1, url },
      { index: 3, url: second },
    ],
  }
  const proof = await send('yuanbao', req, 'test-only', async (target, opts) => {
    assert.equal(target, agentUrl)
    assert.equal(new Headers(opts.headers).get('X-Agent-Id'), 'test-agent')
    return Response.json({ choices: [{ finish_reason: 'stop', message }] })
  })
  assert.deepEqual(proof.search, [url, second])
  assert.deepEqual(proof.citations, [second])
})

test('DeepSeek 仅认可已完成的搜索动作，忽略工具思考、链接阅读、失败和伪旧格式混入', () => {
  const req = providers.deepseek.request(question, '自然触发', { DEEPSEEK_MODEL: 'test' })
  assert.deepEqual(req.body.tools, [{ type: 'deepseek_web_search' }])
  assert.equal(req.body.tool_choice, undefined)
  assert.throws(() => providers.deepseek.request(question, '强制搜索', { DEEPSEEK_MODEL: 'test' }))
  const parse = (status: string, type = 'search') => {
    const call = { type: 'deepseek_web_search', status, action: { type }, sources: [{ type: 'url', url }] }
    const message = {
      content: '合成说明',
      server_tool_calls: [{ reasoning_content: '内部材料', calls: [call] }],
      annotations: [{ type: 'url_citation', url_citation: { url, start_index: 0, end_index: 4 } }],
    }
    return providers.deepseek.parse({
      ...providerFixture('陈旧样例').deepseek,
      choices: [{ finish_reason: 'stop', message }],
    })
  }
  assert.equal(parse('completed').body, '合成说明')
  assert.deepEqual(parse('completed').search, [url])
  assert.deepEqual(parse('completed').citations, [url])
  assert.equal(parse('failed').network, '')
  assert.equal(parse('completed', 'open_page').network, '')
})

test('缺少配置、停用、超时、授权不足或疑似联系方式均不能泄露凭据或请求正文', async () => {
  assert.equal(configured('doubao', {}), false)
  assert.equal(configured('doubao', { ...ark, DOUBAO_ENABLED: 'false' }), false)
  const config = providerSettings('doubao', { ...ark, DOUBAO_TIMEOUT_MS: '2000', DOUBAO_CONCURRENCY: '2' })
  assert.equal(config.timeoutMs, 2000)
  assert.equal(config.concurrency, 2)
  assert.ok(!JSON.stringify(config).includes(ark.ARK_API_KEY))
  const req = providers.doubao.request(question, '强制搜索', ark)
  const proof = await send('doubao', req, 'test-only', async () => {
    throw new DOMException('不可回显', 'TimeoutError')
  })
  assert.deepEqual(proof, { error: 'timeout' })
  const denied = async () => new Response('不可回显', { status: 403 })
  assert.deepEqual(await send('doubao', req, 'test-only', denied), { error: 'restricted' })
  let touched = false
  const guarded = async () => {
    touched = true
    return new Response('')
  }
  const unsafe = providers.doubao.request('请联系 contact@example.com', '强制搜索', ark)
  assert.deepEqual(await send('doubao', unsafe, 'test-only', guarded), { error: 'restricted' })
  assert.equal(touched, false)
})

test('独立方舟 Chat 生成只接受结构化草稿，阻止敏感字段外发', async () => {
  const input = { agent: 'C' as const, ref: 'm1', source: { text: question } }
  let n = 0
  const transport = async (target: string, opts: RequestInit) => {
    n++
    assert.equal(target, 'https://ark.cn-beijing.volces.com/api/v3/chat/completions')
    const params = JSON.parse(String(opts.body))
    assert.equal(params.enable_thinking, undefined)
    assert.equal(params.thinking.type, 'disabled')
    assert.equal(params.tools, undefined)
    assert.equal(params.response_format.type, 'json_object')
    const data = { ref: 'm1', question, keyword: '设备', audience: '采购', reason: '示例' }
    const message = { content: JSON.stringify(data) }
    return Response.json({ choices: [{ finish_reason: 'stop', message }] })
  }
  assert.equal((await askModel(input, 'trial', 'offline', transport, 'ark')).question, question)
  const sensitive = { ...input, source: { text: '内部报价 300 元，微信号 example123' } }
  await assert.rejects(askModel(sensitive, 'trial', 'offline', transport, 'ark'))
  assert.equal(n, 1)
})
