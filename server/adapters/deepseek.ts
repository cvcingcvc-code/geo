import { array, obj, choice, parsed, urlList, messages, type Provider } from './common'
// 对话工具协议待账户联调。没有明确搜索执行与结果块时降为 UNKNOWN。
export const deepseek: Provider = {
  key: 'DEEPSEEK_API_KEY',
  config: ['DEEPSEEK_MODEL'],
  request: (question, strategy, env) => ({
    url: 'https://api.deepseek.com/chat/completions',
    body: {
      model: env.DEEPSEEK_MODEL,
      messages: messages(question),
      stream: false,
      tools: [{ type: 'web_search' }],
      tool_choice: strategy === '强制搜索' ? 'required' : 'auto',
    },
  }),
  parse(payload) {
    const root = obj(payload)
    const { body, complete, refusal, message } = choice(root)
    const actions = [...array(root.tool_calls), ...array(message.tool_calls), ...array(root.output)].filter(
      (a) => ['web_search', 'web_search_call'].includes(String(a.type)) && a.status === 'completed',
    )
    const found = actions.flatMap((a) => array(a.results ?? obj(a.action).results))
    const refs = array(message.annotations)
      .filter((x) => x.type === 'url_citation')
      .map((x) => x.url ?? obj(x.url_citation).url)
    return parsed(
      body,
      complete,
      refusal,
      urlList(found.map((x) => x.url)),
      urlList(refs),
      'web_search.completed → results',
    )
  },
}
