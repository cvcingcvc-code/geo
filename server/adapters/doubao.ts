import {
  obj,
  array,
  text,
  urlList,
  parsed,
  markedReferences,
  annotationUrls,
  type Provider,
} from './common'
import { ensure } from '../db'

export const arkEndpoint = 'https://ark.cn-beijing.volces.com/api/v3/responses'

// 单次只能启用一个助手功能。自然对话不作为强制联网的替代。
export const doubao: Provider = {
  key: 'ARK_API_KEY',
  config: ['ARK_MODEL'],
  request(question, strategy, env) {
    const search = strategy === '强制搜索'
    ensure(search || strategy === '自然触发', '不支持的检索模式')
    return {
      url: arkEndpoint,
      body: {
        model: env.ARK_MODEL,
        input: question,
        stream: false,
        store: false,
        tools: [
          {
            type: 'doubao_app',
            feature: {
              ai_search: { type: search ? 'enabled' : 'disabled' },
              chat: { type: search ? 'disabled' : 'enabled' },
              deep_chat: { type: 'disabled' },
              reasoning_search: { type: 'disabled' },
            },
          },
        ],
      },
    }
  },
  parse(payload) {
    const root = obj(payload)
    const output = array(root.output)
    const calls = output.filter((x) => x.type === 'doubao_app_call')
    if (calls.length > 1 || calls.some((x) => x.feature !== undefined && x.feature !== 'ai_search'))
      return parsed('', false, false, [], [], '')
    const blocks = calls.flatMap((c) => array(c.blocks))
    const results = blocks
      .filter((b) => b.type === 'search' && b.status === 'completed')
      .flatMap((b) => array(b.results))
      .map((x) => obj(x.text_card))
    const final = output.filter((x) => x.type === 'message' && x.role === 'assistant')
    const answers = final.length ? final.flatMap((x) => array(x.content)) : blocks
    const parts = answers.filter((x) => x.type === 'output_text')
    const body = parts.map((x) => text(x.text)).join('\n')
    const urls = parts.flatMap((x) => annotationUrls(text(x.text), array(x.annotations)))
    const complete =
      root.status === 'completed' &&
      !root.error &&
      !root.incomplete_details &&
      calls.length > 0 &&
      final.length <= 1 &&
      !output.some((x) => x.type === 'message' && x.role !== 'assistant') &&
      [...calls, ...blocks, ...final].every((x) => x.status === 'completed' && !x.error) &&
      parts.every((x) => x.status === undefined || x.status === 'completed')
    return parsed(
      body,
      complete,
      [...answers, ...blocks].some((x) => x.type === 'refusal' || !!x.refusal),
      urlList(results.map((x) => x.url)),
      urlList([...urls, ...markedReferences(body, results)]),
      'doubao_app_call → search.completed → results.text_card',
    )
  },
}
