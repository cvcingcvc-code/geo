import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium, request, type Browser, type Page, type APIRequestContext } from '@playwright/test'
import type { Store } from '../server/db'

// 只启动本次测试创建的临时正式库。子进程在临时目录启动，不读取仓库 .env 或继承平台凭据。
const root = process.cwd()
assert(existsSync(join(root, 'dist/index.html')), '请先执行 npm run build')
const temp = mkdtempSync(join(tmpdir(), 'geo-restart-'))
const children = new Set<ChildProcess>()
const browsers: Browser[] = []
const requests: APIRequestContext[] = []
let port = 0
const base = () => `http://127.0.0.1:${port}`
const password = randomUUID()

function child(file: string) {
  const cp = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), join(root, file)], {
    cwd: temp,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      DATA_DIR: temp,
      PORT: String(port),
      HOST: '127.0.0.1',
      ENABLE_DEMO: 'false',
      SECURE_COOKIE: 'false',
      PUBLIC_ORIGIN: '',
      ALLOW_DETECTION: 'false',
      ALLOW_GENERATION: 'false',
      ALLOW_RESEARCH: 'false',
    },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  })
  children.add(cp)
  cp.once('exit', () => children.delete(cp))
  return cp
}

async function stop(cp: ChildProcess, signal: NodeJS.Signals = 'SIGTERM') {
  if (!children.has(cp)) return
  await new Promise<void>((resolve) => {
    const force = setTimeout(() => cp.kill('SIGKILL'), 8000)
    cp.once('exit', () => {
      clearTimeout(force)
      resolve()
    })
    cp.kill(signal)
  })
}

async function http() {
  const cp = child('server/main.ts')
  const bound = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('HTTP 服务启动超时')), 60_000)
    cp.once('exit', () => {
      clearTimeout(timer)
      reject(new Error('HTTP 服务提前退出'))
    })
    cp.once('message', (event: { ready: boolean; port: number }) => {
      if (event.ready) {
        clearTimeout(timer)
        resolve(event.port)
      }
    })
  })
  assert(Number.isInteger(bound) && bound > 0)
  if (port) assert.equal(port, bound)
  port = bound
  return cp
}

async function until(message: string, ok: () => boolean | Promise<boolean>) {
  const timeout = Date.now() + 90_000
  while (!(await ok())) {
    if (Date.now() > timeout) throw new Error(message)
    await wait(200)
  }
}

async function probe(path: 'health' | 'ready') {
  const response = await fetch(base() + '/api/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  assert([200, 503].includes(response.status))
  assert.deepEqual(await response.json(), { ok: response.ok })
  return response.ok
}
async function worker() {
  const cp = child('server/worker.ts')
  await until('工作进程没有通过就绪检查', () => {
    assert(children.has(cp), '工作进程提前退出')
    return probe('ready')
  })
  return cp
}

async function setup(db: Store) {
  const { createAccount, access } = await import('../server/auth')
  const { createProject } = await import('../server/services/enterprise')
  const { material } = await import('../server/services/research')
  const { addQuestion, transition } = await import('../server/services/questions')
  const { startRound, seal } = await import('../server/services/rounds')
  const { q11, demand } = await import('../tests/helpers')
  const admin = await createAccount(db, 'check-admin', '演练管理员', password, true)
  const pid = createProject(db, admin, { name: '合成验收甲方', target: 1 })
  const other = createProject(db, admin, { name: '合成隔离乙方' })
  for (const [username, tenant] of [
    ['reader-1', pid],
    ['reader-2', pid],
    ['reader-other', other],
  ]) {
    const user = await createAccount(db, username, '演练客户', password)
    db.run("INSERT INTO members VALUES(?,?,'customer')", tenant, user.id)
  }
  const op = access(db, admin, pid)
  const customer = db.one<{ id: string; username: string; displayName: string; admin: number }>(
    "SELECT id,username,displayName,admin FROM users WHERE username='reader-1'",
  )
  addQuestion(op, q11)
  transition(op, { qid: q11.qid, action: 'link', demand: material(op, demand) })
  transition(op, { qid: q11.qid, action: 'approve', reason: '本地演练数据，已核查意图' })
  transition(access(db, customer, pid), { qid: q11.qid, action: 'confirm', entry: 'app' })
  const rid = startRound(op, { entry: 'app', serviceBefore: true })
  const report = seal(op, { rid })
  return { pid, other, report, rid, text: q11.text }
}

async function authenticated(username: string) {
  const client = await request.newContext({
    baseURL: base(),
    extraHTTPHeaders: { 'X-Geo-Request': '1' },
    maxRedirects: 0,
  })
  requests.push(client)
  const result = await client.post('/api/login', { data: { username, password } })
  assert.equal(result.status(), 200)
  return client
}

async function customer(url: string, username: string, text: string) {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: ['--disable-background-networking'],
  })
  browsers.push(browser)
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === base() ? route.continue() : route.abort(),
  )
  await page.goto(url)
  await page.getByPlaceholder('请输入登录账号').fill(username)
  await page.getByPlaceholder('请输入密码').fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await shown(page, text)
  return page
}

async function shown(page: Page, text: string) {
  await page.getByRole('button', { name: '打印报告' }).waitFor()
  assert((await page.locator('body').innerText()).includes(text))
}

async function run(db: Store) {
  const { pid, other, rid, report, text } = await setup(db)
  let api = await http()
  assert(await probe('health'))
  assert(!(await probe('ready')))
  let background = await worker()
  const admin = await authenticated('check-admin')
  const outsider = await authenticated('reader-other')
  const project = '/api/projects/' + pid
  async function act(action: string, data: unknown) {
    const response = await admin.post(project + '/actions', {
      data: { action, data, request: randomUUID() },
    })
    assert.equal(response.status(), 200, action + '未成功')
    return ((await response.json()) as { id: string }).id
  }
  const share = await act('创建分享', { report, days: 1 })
  const path = project + '/shares/' + share
  const url =
    base() +
    '/#' +
    new URLSearchParams({ pid, page: 'reports', entry: 'app', round: rid, focus: 'share-' + share })
  assert.equal((await fetch(base() + path, { redirect: 'error' })).status, 401)
  for (const address of [
    path,
    '/api/projects/' + other + '/shares/' + share,
    project + '/cockpit/' + rid,
  ]) {
    const response = await outsider.get(address)
    assert.equal(response.status(), 404)
    assert(!(await response.text()).includes(text))
  }
  const one = await customer(url, 'reader-1', text)
  const two = await customer(url, 'reader-2', text)
  assert.equal(db.count('SELECT count(DISTINCT uid) n FROM sessions'), 4)
  const expired = await act('创建分享', { report, days: 1 })
  const checkExpiry = () => one.request.get(base() + project + '/shares/' + expired)
  assert.equal((await checkExpiry()).status(), 200)
  db.run('UPDATE shares SET expires=? WHERE id=?', Date.now() - 1, expired)
  assert.equal((await checkExpiry()).status(), 404)
  console.log('双浏览器独立客户登录、同一报告、匿名拒绝、跨租户拒绝、到期拒绝通过')

  const future = Date.now() + 3_600_000
  const waiting = await act('本地任务', { agent: 'A', due: future })
  const interrupted = await act('本地任务', { agent: 'D', rid, due: future })
  const paused = await act('本地任务', { agent: 'H', rid, due: future })
  await act('队列操作', { id: paused, action: 'pause' })
  await stop(background, 'SIGKILL')
  // 在独立临时库推进到到期状态，并构造超过恢复阈值的本地中断任务，不伪造任务成功。
  const stale = Date.now() - 181_000
  db.run("UPDATE worker_health SET heartbeat=? WHERE name='worker'", stale)
  db.run('UPDATE jobs SET due=?', stale)
  db.run("UPDATE jobs SET status='running',started=?,tries=1 WHERE id=?", stale, interrupted)
  assert(await probe('health'))
  assert(!(await probe('ready')))
  await stop(api)
  // 模拟异常退出前刚刚写过心跳，不能让它替代新进程的首次维护。
  db.run("UPDATE worker_health SET heartbeat=? WHERE name='worker'", Date.now() - 500)
  api = await http()
  assert(!(await probe('ready')))
  background = await worker()
  const status = (id: string) =>
    db.one<{ status: string; tries: number; note: string }>(
      'SELECT status,tries,note FROM jobs WHERE id=?',
      id,
    )
  await until('后台未恢复待执行与中断任务', () =>
    [waiting, interrupted].every((id) => status(id).status === 'done'),
  )
  assert.equal(status(waiting).tries, 1)
  assert.equal(status(interrupted).tries, 2)
  assert.match(status(interrupted).note, /有效 0 \/ 4/)
  assert.equal(status(paused).status, 'paused')
  await act('队列操作', { id: paused, action: 'resume' })
  await until('暂停任务未恢复', () => status(paused).status === 'done')
  assert.equal(db.count('SELECT count(*) n FROM costs'), 0)
  assert.equal(db.count("SELECT count(*) n FROM jobs WHERE kind<>'local'"), 0)
  console.log('HTTP 与后台双进程重启、心跳失效与恢复、等待与超时本地任务恢复、暂停恢复通过')

  for (const page of [one, two]) {
    await page.reload()
    await shown(page, text)
  }
  await act('撤销分享', { id: share })
  for (const page of [one, two]) {
    await page.reload()
    await page.getByText('分享已过期、被撤销或无权访问').waitFor()
    assert.equal((await page.request.get(base() + path)).status(), 404)
    assert(!(await page.locator('body').innerText()).includes(text))
  }
  console.log('重启后原会话有效，撤销后两个客户刷新均被拒绝，无外发任务或费用')
  await stop(background)
  await stop(api)
}

try {
  process.chdir(temp)
  symlinkSync(join(root, 'dist'), join(temp, 'dist'), 'junction')
  const { Store } = await import('../server/db')
  const db = new Store('live', join(temp, 'live.sqlite'))
  try {
    await run(db)
  } finally {
    db.close()
  }
} finally {
  await Promise.allSettled([
    ...browsers.map((b) => b.close()),
    ...requests.map((r) => r.dispose()),
    ...[...children].map((cp) => stop(cp)),
  ])
  process.chdir(root)
  rmSync(temp, { recursive: true, force: true })
}
