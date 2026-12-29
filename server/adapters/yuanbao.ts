import { obj, array, urlList, choice, parsed, messages, answerText, type Provider } from './common'
import { ensure } from '../db'

export const yuanbaoEndpoint = 'https://agentapi.tybas.cloud.tencentcs.com/openapi/v1/chat/completions'
// 旧合成样本用保留地址构造请求。真实传输层只允许上方生产端点。
export const yuanbaoFixture = 'https://example.tencentcloud.com/v1/chat/completions'
export const yuanbao: Provider = {
  key: 'YUANBAO_API_KEY',
  config: ['YUANBAO_AGENT_ID', 'YUANBAO_URL'],
  request(question, strategy, env) {
    const url = env.YUANBAO_URL
    ensure(url === yuanbaoEndpoint || url === yuanbaoFixture, '请核实元宝官方 Agent 端点')
    ensure(strategy === '自然触发', '元宝 Agent 强制搜索能力未核验')
    const agentId = env.YUANBAO_AGENT_ID || ''
    ensure(/^[\w.-]{1,128}$/.test(agentId), '元宝智能体编号无效')
    return {
      url,
      agentId,
      body: { messages: messages(question), citation: { enabled: true }, stream: false },
    }
  },
  parse(payload) {
    const root = obj(payload)
    const { body, complete, refusal, message } = choice(root)
    const modern = Object.hasOwn(message, 'references')
    const rows = modern
      ? array(message.references)
      : array(obj(root.search_info ?? message.search_info).search_results)
    const markers = answerText(body).matchAll(/\[citation:(\d+)\]/gi)
    const cited = new Set([...markers].map((m) => Number(m[1])))
    return parsed(
      body,
      complete && !root.error,
      refusal,
      urlList(rows.map((r) => r.url)),
      urlList(rows.filter((r) => typeof r.index === 'number' && cited.has(r.index)).map((r) => r.url)),
      modern ? '元宝联网问答 → message.references' : '元宝检索 → search_info.search_results',
    )
  },
}
