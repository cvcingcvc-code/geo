import { obj, array, urlList, choice, parsed, messages, type Provider } from './common'
import { ensure } from '../db'
// 使用管理员从元宝联网问答 Agent 控制台核实的 HTTPS 端点；绝不回退到独立网页检索产品。
export const yuanbao: Provider = {
  key: 'YUANBAO_API_KEY',
  config: ['YUANBAO_AGENT_ID', 'YUANBAO_URL'],
  request: (question, strategy, env) => {
    const url = new URL(env.YUANBAO_URL || '')
    ensure(
      url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !url.port &&
        !url.search &&
        !url.hash &&
        /\.(?:tencentcloud\.com|tencentcloudapi\.com|tencent\.com|qq\.com)$/.test(url.hostname),
      '请核实元宝官方 Agent 端点',
    )
    ensure(strategy === '自然触发', '元宝 Agent 强制搜索能力未核验')
    return {
      url: url.href,
      body: {
        agent_id: env.YUANBAO_AGENT_ID,
        messages: messages(question),
        citation: { enabled: true },
        stream: false,
      },
    }
  },
  parse(payload) {
    const root = obj(payload)
    const { body, complete, refusal, message } = choice(root)
    const search = array(obj(root.search_info ?? message.search_info).search_results)
    const refs = array(obj(root.citation ?? message.citation).references)
    return parsed(
      body,
      complete,
      refusal,
      urlList(search.map((r) => r.url)),
      urlList(refs.map((r) => r.url)),
      'Agent 实际检索 search_info.search_results',
    )
  },
}
