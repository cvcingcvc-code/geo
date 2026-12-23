import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../server/app'
import { Store } from '../server/db'
import { demoAccounts, login } from '../server/auth'

test('同一出口的多个企业用户分别限流，同一账号换会话不重置额度', async () => {
  const live = new Store('live', ':memory:'),
    demo = new Store('demo', ':memory:')
  demoAccounts(demo)
  const a = await login(demo, { role: 'operator' }),
    b = await login(demo, { role: 'customer' }),
    third = await login(demo, { role: 'operator' })
  const app = await buildApp(live, demo)
  try {
    const read = (token: string) =>
      app.inject({ method: 'GET', url: '/api/session', cookies: { geo_session: token } })
    for (let i = 0; i < 400; i++) assert.equal((await read(a)).statusCode, 200)
    assert.equal((await read(third)).statusCode, 429)
    assert.equal((await read(b)).statusCode, 200)
  } finally {
    await app.close()
    demo.close()
    live.close()
  }
})
