// 固定原站或本机目录服务。只公开读，不携带账号或访问业务路由。
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const local = process.argv.includes('--local')
const origin = local ? 'http://127.0.0.1:37962' : 'https://amazing-fox-a03706.netlify.app'
const expected = process.argv.find((x) => x.startsWith('--commit='))?.slice(9)
const read = async (path) => {
  const url = new URL(path, origin)
  assert.equal(url.origin, origin)
  const response = await fetch(url, {
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  assert.equal(response.status, 200, path + ' 响应 ' + response.status)
  const data = Buffer.from(await response.arrayBuffer())
  assert.ok(data.length > 0, path + ' 文件为空')
  return data
}

try {
  console.log(new Date().toISOString(), local ? '本机发布目录' : '原站匿名访问', origin)
  const manifest = JSON.parse(await read('/runtime-cache.json'))
  assert.equal(manifest.realm, 'demo')
  assert.equal(manifest.algorithm, 'SHA-256')
  assert.match(manifest.version, /^[0-9a-f]{20}$/)
  console.log('构建版本', manifest.version, 'Git 提交', manifest.commit || '无构建提交信息')
  if (expected) {
    assert.match(expected, /^[a-f0-9]{7,40}$/)
    assert.ok(manifest.commit?.startsWith(expected), '原站提交与目标版本不同')
  }
  const files = manifest.files
  for (const path of [
    '/index.html',
    '/demo/index.html',
    '/preview/index.html',
    '/login/index.html',
    '/assets/runtime-geo.js',
    '/assets/engine.wasm',
    '/assets/demo-cache.bin',
    '/GEO-report.pdf',
    '/GEO-report.xlsx',
    '/GEO-delivery.zip',
  ]) {
    assert.ok(files[path], '清单缺少 ' + path)
  }
  const queue = Object.keys(files).filter((path) => !['/_headers', '/_redirects'].includes(path))
  assert.ok(queue.length <= 80)
  async function check() {
    while (queue.length) {
      const name = queue.shift()
      assert.match(name, /^\/[a-zA-Z0-9_./-]+$/)
      const path = name.replace(/index\.html$/, '')
      const data = await read(path)
      assert.equal(
        createHash('sha256').update(data).digest('hex'),
        files[name],
        path + ' 内容与本次部署清单不一致',
      )
      if (path === '/') {
        const html = data.toString()
        for (const label of ['客户驾驶舱', '博百家职场', '运营演练', '模拟数据'])
          assert.ok(html.includes(label), '首页缺少 ' + label)
      }
      console.log('200', path, data.length)
    }
  }
  await Promise.all([check(), check(), check()])
  console.log('通过，入口、下载、运行资源与同一构建的清单一致')
} catch (error) {
  console.error('未能验证', error.message, error.cause?.message ?? '')
  process.exitCode = 1
}
