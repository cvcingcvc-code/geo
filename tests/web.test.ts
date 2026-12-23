import test from 'node:test'
import assert from 'node:assert/strict'
import { resolvePublic, pageText, inspectWeb } from '../server/adapters/web'
test('网页材料仅取允许的公开正文，拒绝非公开网络与未经授权跳转', async () => {
  const env = { RESEARCH_HOSTS: 'guide.example', ALLOW_RESEARCH: 'true' }
  for (const ip of [
    '127.0.0.1',
    '::1',
    '::ffff:127.0.0.1',
    '169.254.169.254',
    '10.0.0.1',
    'fc00::123',
    '224.0.0.1',
  ]) {
    await assert.rejects(resolvePublic('https://guide.example/a', env, async () => [ip]))
  }
  const safe = async () => ['93.184.216.34']
  for (const url of [
    'http://guide.example',
    'https://x:pw@guide.example',
    'https://guide.example:9000',
    'https://unlisted.example',
    'https://guide.example/?token=secret',
  ]) {
    await assert.rejects(resolvePublic(url, env, safe))
  }
  const target = await resolvePublic('https://guide.example/a', env, safe)
  assert.equal(target.address, '93.184.216.34')
  let calls = 0
  await assert.rejects(
    inspectWeb('https://guide.example/a', env, safe, async () => {
      calls++
      return { status: 302, location: 'https://other.example' }
    }),
  )
  assert.equal(calls, 1)
  const html =
    '<html><title>报价说明</title><script>不当内容</script><body><main>公开的服务说明与企业信息。<nav>导航栏目</nav></main></body></html>'
  const read = pageText(html)
  assert.equal(read.title, '报价说明')
  assert.equal(read.content, '公开的服务说明与企业信息。')
})
