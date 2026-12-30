import { closeBrowserFixture } from './rc-server'
import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { access, createAccount } from '../server/auth'
import { Store } from '../server/db'
import { localJob, runNext } from '../server/agents/queue'
import { createProject } from '../server/services/enterprise'
import { btn, fits, openPage } from './browser'

test('调度页一次进度请求断网后提示、自动恢复，只读刷新不重放任务', async ({ page }) => {
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  try {
    const secret = randomUUID()
    const admin = await createAccount(db, 'synthetic.queue', '合成调度员', secret, true)
    const pid = createProject(db, admin, { name: '合成调度企业' })
    const id = localJob(access(db, admin, pid), { agent: 'A' })
    const origin = await api.listen({ host: '127.0.0.1', port: 0 })
    const login = await page.request.post(origin + '/api/login', {
      headers: { 'X-Geo-Request': '1' },
      data: { username: admin.username, password: secret },
    })
    expect(login.ok()).toBeTruthy()
    await page.goto(origin + '/#pid=' + pid + '&page=jobs')
    const row = page.locator('main .list-row').filter({ hasText: id })
    const warning = page.getByText(/进度刷新失败/)
    await expect(row).toContainText('排队中')
    await page.route('**/api/session', (r) => r.abort('internetdisconnected'), { times: 1 })
    await expect(warning).toBeVisible({ timeout: 12000 })
    await expect(row).toContainText('执行 0 次')
    expect(await runNext(db)).toBe(true)
    await expect(row).toContainText('已完成', { timeout: 12000 })
    await expect(row).toContainText('执行 1 次')
    await expect(warning).toHaveCount(0)
    expect(db.count('SELECT count(*) n FROM jobs')).toBe(1)
    expect(db.count('SELECT count(*) n FROM costs')).toBe(0)
    await fits(page)
  } finally {
    await closeBrowserFixture(api)
    db.close()
  }
})

test('首访资料响应超时后能重连，保留无外发模式', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.clock.install()
  await page.route(
    '**/api/quick',
    async (route) => {
      await held
      await route.abort('timedout')
    },
    { times: 1 },
  )
  const pending = page.waitForRequest('**/api/quick')
  await page.goto('/quick')
  try {
    await pending
    await page.clock.fastForward(31000)
    await expect(page.getByRole('alert')).toContainText('连接超时')
  } finally {
    release()
  }
  await btn(page, '重新连接').click()
  await expect(btn(page, '预览 3 个问题')).toBeEnabled()
  await expect(page.getByText(/自动检测暂未开放/)).toBeVisible()
})

test('逐项打开演示管理员的 16 个导航页面，核对加载、页面宽度、后退与控制台', async ({ page }) => {
  const faults: string[] = []
  const labels = [
    '品牌诊断',
    '客户驾驶舱',
    '运营演练',
    '检测中心',
    '客户交付',
    '市场调研',
    '智能词库',
    '批量词库',
    '优化分析',
    '内容生产',
    '批量生产',
    '发布与复测',
    '企业管理',
    '任务调度',
    '采样授权',
    '检索概览',
  ]
  page.on('pageerror', (e) => faults.push(e.name))
  page.on('console', (message) => {
    if (message.type() === 'error') faults.push('浏览器控制台错误')
  })
  page.on('response', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/') && r.status() >= 400) {
      faults.push('接口状态 ' + r.status())
    }
  })
  await page.goto('/demo')
  await expect(page.locator('.donut b')).toHaveText('68')
  const body = page.locator('main.workspace')
  for (const label of labels) {
    await test.step(label, async () => {
      await openPage(page, label)
      await expect(body).not.toContainText('正在打开' + label)
      await expect(body).not.toContainText('这个页面没有加载成功')
      await expect(body).toContainText(/[\u3400-\u9fff]{2}/)
      await fits(page)
      expect(faults, label).toEqual([])
    })
  }
  await page.goBack()
  await expect(page.locator('nav .selected')).toHaveText('采样授权')
  await page.goForward()
  await expect(page.locator('.donut b')).toHaveText('68')
  expect(faults).toEqual([])
})
