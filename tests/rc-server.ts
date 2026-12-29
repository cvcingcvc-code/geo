import type { FastifyInstance } from 'fastify'

// 只用于断言已经执行完毕的临时浏览器服务。先停止监听，再释放残留连接。
// 不修改线上服务器的退出行为，也不吞掉 close 的错误。
export async function closeBrowserFixture(api: FastifyInstance) {
  const start = Date.now()
  const closed = api.close()
  const timer = setInterval(() => {
    if (api.server.listening) return
    api.server.getConnections((err, count) => {
      if (!err) console.log('隔离服务停止监听后遗留连接数', count)
    })
    api.server.closeAllConnections()
  }, 500)
  try {
    await closed
    console.log('隔离服务关闭耗时（毫秒）', Date.now() - start)
  } finally {
    clearInterval(timer)
  }
}
