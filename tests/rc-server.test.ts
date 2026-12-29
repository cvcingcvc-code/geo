import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { connect } from 'node:net'
import { buildApp } from '../server/app'
import { Store } from '../server/db'
import { closeBrowserFixture } from './rc-server'

test('浏览器预连接未发 HTTP 请求时，隔离服务仍能释放端口并等待关闭完成', async () => {
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  const origin = await api.listen({ host: '127.0.0.1', port: 0 })
  const port = Number(new URL(origin).port)
  const socket = connect(port, '127.0.0.1')
  try {
    await once(socket, 'connect')
    const started = Date.now()
    await closeBrowserFixture(api)
    assert.equal(api.server.listening, false)
    assert.ok(Date.now() - started < 5000)
    const next = await buildApp(db)
    try {
      assert.equal(await next.listen({ host: '127.0.0.1', port }), origin)
      assert.equal((await next.inject('/api/health')).statusCode, 200)
    } finally {
      await closeBrowserFixture(next)
    }
  } finally {
    socket.destroy()
    db.close()
  }
})
