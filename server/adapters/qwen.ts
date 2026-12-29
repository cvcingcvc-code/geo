import { array, obj, urlList, choice, parsed, messages, markedReferences, type Provider } from './common'
export const qwenEndpoint = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation'
// 百炼原生 Generation 协议，避免兼容协议损失 search_info。
export const qwen: Provider = {
  key: 'DASHSCOPE_API_KEY',
  config: ['QWEN_MODEL'],
  request: (question, strategy, env) => ({
    url: qwenEndpoint,
    body: {
      model: env.QWEN_MODEL,
      input: { messages: messages(question) },
      parameters: {
        result_format: 'message',
        enable_search: true,
        enable_thinking: false,
        search_options: {
          forced_search: strategy === '强制搜索',
          enable_source: true,
          enable_citation: true,
          citation_format: '[ref_<number>]',
        },
      },
    },
  }),
  parse(payload) {
    const output = obj(obj(payload).output)
    const results = array(obj(output.search_info).search_results)
    const { body, complete, refusal } = choice(output)
    return parsed(
      body,
      complete && !obj(payload).code && !obj(payload).error,
      refusal,
      urlList(results.map((r) => r.url)),
      markedReferences(body, results, /\[ref_(\d+)\]/g),
      'output.search_info.search_results',
    )
  },
}
