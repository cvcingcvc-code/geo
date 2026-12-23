import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import type { Workspace } from '../server/commands'
import type { Identity } from '../server/app'

async function freePort() {
  const listener = createServer()
  listener.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  assert.ok(address && typeof address === 'object')
  await new Promise<void>((resolve) => listener.close(() => resolve()))
  return address.port
}
async function halt(c: ChildProcess) {
  if (c.exitCode === null && c.signalCode === null) {
    const done = once(c, 'exit')
    c.kill('SIGTERM')
    await done
  }
}
test('真实子进程重启保留会话、排队和暂停，独立工作进程恢复后各执行一次', { timeout: 100000 }, async () => {
  const port = await freePort()
  const base = 'http://127.0.0.1:' + port + '/api'
  const dir = mkdtempSync(join(tmpdir(), 'jl-geo-reboot-'))
  const env = {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    DATA_DIR: dir,
    ENABLE_DEMO: 'true',
    ALLOW_DETECTION: 'false',
    ALLOW_RESEARCH: 'false',
    ALLOW_GENERATION: 'false',
    SECURE_COOKIE: 'false',
    PUBLIC_ORIGIN: '',
  }
  const children: ChildProcess[] = []
  let diagnostics = ''
  function boot(name: 'main' | 'worker') {
    const c = spawn(process.execPath, ['--import', 'tsx', 'server/' + name + '.ts'], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    children.push(c)
    c.stderr.on('data', (d) => {
      diagnostics += String(d).slice(0, 500)
    })
    return c
  }
  async function until(read: () => Promise<boolean>) {
    const deadline = Date.now() + 25000
    while (Date.now() < deadline) {
      if (await read()) return
      await delay(120)
    }
    assert.fail('子进程未就绪或任务执行超时 ' + diagnostics)
  }
  let cookie = ''
  const request = async (path: string, body?: unknown) => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-geo-request': '1', 'content-type': 'application/json', cookie, connection: 'close' },
      body: body ? JSON.stringify(body) : undefined,
    })
    assert.ok(res.ok, path + ' 返回 ' + res.status)
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie')!.split(';')[0]
    return res.json()
  }
  async function server() {
    const child = boot('main')
    await until(() =>
      fetch(base + '/health', { headers: { connection: 'close' } }).then(
        (r) => r.ok,
        () => false,
      ),
    )
    return child
  }
  try {
    const api = await server()
    await request('/demo', { role: 'operator' })
    const identity = (await request('/session')) as Identity
    const path = '/projects/' + identity.projects.find((p) => p.name.includes('练习'))!.id
    const act = (action: string, data: unknown) =>
      request(path + '/actions', { action, data, request: randomUUID() }) as Promise<{ id: string }>
    const first = await act('本地任务', { agent: 'A' })
    const second = await act('本地任务', { agent: 'B' })
    await act('队列操作', { id: second.id, action: 'pause' })
    const view = async () => ((await request(path)) as Workspace).queue.jobs
    assert.deepEqual((await view()).map((j) => j.status).sort(), ['paused', 'waiting'])
    await halt(api)
    await server()
    assert.deepEqual(((await request('/session')) as Identity).user, identity.user)
    assert.deepEqual((await view()).map((j) => j.status).sort(), ['paused', 'waiting'])
    const worker = boot('worker')
    await until(async () => (await view()).some((j) => j.id === first.id && j.status === 'done'))
    await halt(worker)
    assert.equal((await view()).find((j) => j.id === second.id)!.status, 'paused')
    await act('队列操作', { id: second.id, action: 'resume' })
    boot('worker')
    await until(async () => (await view()).every((j) => j.status === 'done'))
    const final = await view()
    assert.equal(final.length, 2)
    assert.ok(final.every((j) => j.tries === 1 && j.note.length > 0))
    assert.doesNotMatch(diagnostics, /调度失败|Error:/)
  } finally {
    await Promise.all(children.map(halt))
  }
})
