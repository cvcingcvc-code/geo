import { array, obj, choice, parsed, urlList, messages, annotationUrls, type Provider } from './common'
import { ensure } from '../db'

export const deepseekEndpoint = 'https://api.deepseek.com/chat/completions'
export const deepseek: Provider = {
  key: 'DEEPSEEK_API_KEY',
  config: ['DEEPSEEK_MODEL'],
  request(question, strategy, env) {
    ensure(strategy === '自然触发', 'DeepSeek 对话搜索由模型判断，不支持强制搜索')
    return {
      url: deepseekEndpoint,
      body: {
        model: env.DEEPSEEK_MODEL,
        messages: messages(question),
        stream: false,
        thinking: { type: 'disabled' },
        tools: [{ type: 'deepseek_web_search' }],
      },
    }
  },
  parse(payload, official) {
    const root = obj(payload)
    const { body, complete, refusal, message } = choice(root)
    const modern = Object.hasOwn(message, 'server_tool_calls')
    if (official && !modern) return parsed(body, false, refusal, [], [], '')
    const steps = array(message.server_tool_calls)
    const actions = steps.flatMap((step) => array(step.calls))
    // 旧离线样本仅支持明确的完成事件，不用旧字段填补新版失败、缺失的动作。
    const calls = modern
      ? actions.filter((call) => call.type === 'deepseek_web_search' && obj(call.action).type === 'search')
      : array(root.tool_calls).filter((call) => call.type === 'web_search')
    const results = calls
      .filter((call) => call.status === 'completed' && !call.error)
      .flatMap((call) =>
        modern ? array(call.sources).filter((x) => x.type === 'url') : array(call.results),
      )
    const all = modern ? actions : calls
    const sources = urlList(results.map((x) => x.url))
    const citations = annotationUrls(body, array(message.annotations))
    return parsed(
      body,
      complete &&
        !root.error &&
        steps.every((step) => !step.error && Array.isArray(step.calls)) &&
        all.every((call) => call.status === 'completed' && !call.error),
      refusal,
      sources,
      citations.filter((url) => sources.includes(url)),
      modern ? 'server_tool_calls → search.completed → sources' : 'web_search.completed → results',
    )
  },
}
