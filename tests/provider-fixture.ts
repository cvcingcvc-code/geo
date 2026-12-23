export const url = 'https://doc.example/1'
export function providerFixture(answer: string) {
  return {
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
}
