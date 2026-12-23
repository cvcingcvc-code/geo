import { obj, array, text, urlList, parsed, markedReferences, type Provider } from './common'
// 火山方舟 Responses 的豆包助手专用工具。不能将普通 web_search 响应替作助手样本。
export const doubao: Provider = {
  key: 'ARK_API_KEY',
  config: ['ARK_MODEL'],
  request: (question, strategy, env) => ({
    url: 'https://ark.cn-beijing.volces.com/api/v3/responses',
    body: {
      model: env.ARK_MODEL,
      input: question,
      stream: false,
      store: false,
      tools: [
        {
          type: 'doubao_app',
          feature: {
            ai_search: { type: 'enabled' },
            chat: { type: strategy === '强制搜索' ? 'disabled' : 'enabled' },
          },
        },
      ],
    },
  }),
  parse(payload) {
    const root = obj(payload),
      output = array(root.output)
    const calls = output.filter((x) => x.type === 'doubao_app_call' && x.status === 'completed')
    const blocks = calls.flatMap((c) => array(c.blocks)).filter((b) => b.status === 'completed')
    const results = blocks
      .filter((b) => b.type === 'search')
      .flatMap((b) => array(b.results))
      .map((x) => obj(x.text_card))
    const final = output
      .filter((x) => x.type === 'message' && x.role === 'assistant' && x.status !== 'incomplete')
      .flatMap((x) => array(x.content))
    const answers = final.length ? final : blocks
    const body = answers
      .filter((x) => x.type === 'output_text')
      .map((x) => text(x.text))
      .join('\n')
    const urls = answers
      .flatMap((x) => array(x.annotations))
      .filter((x) => x.type === 'url_citation')
      .map((x) => x.url)
    return parsed(
      body,
      root.status === 'completed' && calls.length > 0,
      answers.some((x) => x.type === 'refusal'),
      urlList(results.map((x) => x.url)),
      urlList([...urls, ...markedReferences(body, results)]),
      'doubao_app_call → search.completed → results.text_card',
    )
  },
}
