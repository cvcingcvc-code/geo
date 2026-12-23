import test from 'node:test'
import assert from 'node:assert/strict'
import { askModel, modelRequest } from '../server/agents/assist'
test('模型只收指定材料并验证结构化输出；不把选题提示带进实测', async () => {
  const input = { agent: 'C' as const, ref: 'm-test', source: { text: '收费怎么确定？' } }
  const body = modelRequest(input, 'local-test')
  assert.ok(body.messages[0].content.includes('不得在发现类问题中预埋'))
  const fake = async () =>
    Response.json({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              question: '采购时如何核对报价？',
              audience: '采购人',
              keyword: '报价',
              reason: '脱敏咨询',
              ref: 'm-test',
            }),
          },
        },
      ],
    })
  assert.ok((await askModel(input, 'local-test', 'test-only', fake)).question)
  await assert.rejects(askModel({ ...input, ref: 'wrong-project' }, 'local-test', 'test-only', fake))
})
