import './check-node.mjs'

// 仅访问同一容器或主机上的回环地址，禁止重定向，不携带账号或会话。
const port = Number(process.env.PORT || 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT 需要是有效的本机端口')
  process.exit(2)
}

async function probe(name) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/${name}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    })
    return response.ok && (await response.json()).ok === true
  } catch {
    return false
  }
}

if (!(await probe('health'))) {
  console.error('HTTP 服务或数据库不可用')
  process.exitCode = 1
} else if (!(await probe('ready'))) {
  console.error('HTTP 服务在线，后台尚未就绪、心跳超时或有维护告警')
  process.exitCode = 1
} else {
  console.log('HTTP 服务在线，后台心跳正常')
}
