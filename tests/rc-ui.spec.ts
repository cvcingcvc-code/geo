import { closeBrowserFixture } from './rc-server'
import { test, expect, type Page, type Route } from '@playwright/test'
import { randomBytes, randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { createAccount } from '../server/auth'
import { Store, sha } from '../server/db'
import { submitLead } from '../server/sales'
import { createProject } from '../server/services/enterprise'
import { btn, fits } from './browser'

function gate() {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  return { wait, release }
}

// 延迟实际服务端的响应，确保读取顺序确定，不替换响应体。
function hold() {
  const ready = gate()
  const send = gate()
  const route = async (r: Route) => {
    const response = await r.fetch()
    ready.release()
    await send.wait
    await r.fulfill({ response })
  }
  return { ready: ready.wait, release: send.release, route }
}

function observe(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.name))
  return errors
}

test('慢预览不覆盖新主体，断网保留输入，任务链接切换、重试与浏览器后退保持一致', async ({ page }) => {
  const errors = observe(page)
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  const delayed = hold()
  try {
    const origin = await api.listen({ host: '127.0.0.1', port: 0 })
    await page.route('**/api/quick/preview', delayed.route, { times: 1 })
    await page.goto(origin + '/quick')
    const name = page.getByLabel('企业或品牌名称')
    const first = '合成秋水工业设备有限公司'
    const second = '合成云舟餐饮有限公司'
    await name.fill(first)
    await btn(page, '预览 3 个问题').click()
    await delayed.ready
    await name.fill(second)
    delayed.release()
    await expect(btn(page, '预览 3 个问题')).toBeEnabled()
    await expect(name).toHaveValue(second)
    await expect(page.locator('body')).not.toContainText(first)
    await page.route('**/api/quick/preview', (r) => r.abort('internetdisconnected'), { times: 1 })
    await btn(page, '预览 3 个问题').click()
    await expect(page.getByRole('alert')).toContainText('网络连接中断')
    await expect(name).toHaveValue(second)
    await btn(page, '预览 3 个问题').click()
    await expect(page.locator('.q-sheet li').first()).toContainText('餐饮服务')
    await page.getByRole('checkbox').check()
    await btn(page, '确认并保存问题清单').click()
    await expect(page.getByRole('status')).toHaveText('待人工复核')
    await expect(page.getByRole('heading', { name: second })).toBeVisible()
    const task = new URL(page.url()).hash.slice(1)
    expect(task).toMatch(/^q[a-f0-9]{24}$/)
    await page.route('**/api/quick/' + task, (r) => r.abort('internetdisconnected'), { times: 1 })
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('网络连接中断')
    await btn(page, '重新连接').click()
    await expect(page.getByRole('heading', { name: second })).toBeVisible()
    await page.evaluate(() => {
      location.hash = ''
    })
    await expect(name).toBeVisible()
    await expect(page.locator('body')).not.toContainText(second)
    await page.goBack()
    await expect(page.getByRole('heading', { name: second })).toBeVisible()
    await fits(page)
    expect(errors).toEqual([])
  } finally {
    delayed.release()
    await closeBrowserFixture(api)
    db.close()
  }
})

test('失效企业链接不替换为首家企业，电话迟到不覆盖跟进，切换账号注销旧会话', async ({ page }) => {
  const errors = observe(page)
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  const saved = process.env.GEO_LEAD_KEY
  process.env.GEO_LEAD_KEY = randomBytes(32).toString('hex')
  const delayed = hold()
  try {
    const secret = randomUUID()
    const admin = await createAccount(db, 'synthetic.sales', '合成管理人员', secret, true)
    const project = '合成微陆企业服务有限公司'
    createProject(db, admin, { name: project })
    const receipt = submitLead(db, {
      company: '合成核验企业',
      taskId: randomUUID(),
      visitorHash: sha(randomUUID()),
      contact: '13900000004',
      consent: true,
    })
    const origin = await api.listen({ host: '127.0.0.1', port: 0 })
    const login = await page.request.post(origin + '/api/login', {
      headers: { 'X-Geo-Request': '1' },
      data: { username: admin.username, password: secret },
    })
    expect(login.ok()).toBeTruthy()
    await page.goto(origin + '/#pid=expired-project&page=reports')
    await expect(page.getByRole('alert')).toContainText('该企业不可访问')
    await expect(page.locator('body')).not.toContainText(project)
    await btn(page, '返回首页').click()
    await expect(page.locator('.switcher')).toContainText(project)
    await page.goto(origin + '/sales')
    const row = page.locator('.sales-row').filter({ hasText: receipt.id })
    await expect(row).toBeVisible()
    await page.getByLabel('搜索线索').fill(receipt.id)
    await btn(page, '查询').click()
    await row.click()
    await page.getByLabel('跟进内容').fill('计划核实合成资料')
    await page.route('**/api/sales', delayed.route, { times: 1 })
    page.once('dialog', (d) => d.accept())
    await btn(page, '查看电话').click()
    await delayed.ready
    await btn(page, '查看跟进记录').click()
    await expect(page.getByText('暂无跟进记录。')).toBeVisible()
    const late = page.waitForResponse((r) => r.url() === origin + '/api/sales')
    delayed.release()
    await (await late).finished()
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
    await expect(page.getByText('暂无跟进记录。')).toBeVisible()
    await expect(page.locator('.sales-detail b').first()).toHaveText('139****0004')
    await expect(page.getByLabel('跟进内容')).toHaveValue('计划核实合成资料')
    page.once('dialog', (d) => d.accept())
    await btn(page, '查看电话').click()
    await expect(btn(page, '隐藏电话')).toBeVisible()
    await btn(page, '刷新').click()
    await expect(page.locator('.sales-detail b').first()).toHaveText('139****0004')
    await expect(page.getByLabel('跟进内容')).toHaveValue('计划核实合成资料')
    await fits(page)
    await btn(page, '切换账号').click()
    await expect(btn(page, '登录')).toBeVisible()
    expect((await (await page.request.get(origin + '/api/session')).json()).user).toBeNull()
    expect((await page.request.get(origin + '/api/sales')).status()).toBe(401)
    expect(errors).toEqual([])
  } finally {
    delayed.release()
    await closeBrowserFixture(api)
    db.close()
    if (saved === undefined) delete process.env.GEO_LEAD_KEY
    else process.env.GEO_LEAD_KEY = saved
  }
})

test('独立诊断入口资源加载失败保留提示和可用重载入口', async ({ page }) => {
  const errors = observe(page)
  let failed = false
  const bundle = /\/assets\/Quick-[^/]+\.js(?:\?.*)?$/
  await page.route(bundle, async (route) => {
    failed = true
    await route.abort('internetdisconnected')
  })
  await page.goto('/quick')
  // 整个首次加载阶段离线，包含 Vite 的预加载及实际 import。恢复网络后再点重载。
  await expect(page.getByRole('alert')).toContainText('这个页面没有加载成功', { timeout: 15000 })
  expect(failed).toBe(true)
  await page.unroute(bundle)
  await btn(page, '重新加载页面').click()
  await expect(btn(page, '预览 3 个问题')).toBeEnabled()
  await fits(page)
  expect(errors).toEqual([])
})

test('初查原页在另一标签删除后重新核验，到期自动清屏，不再发起检测', async ({ page }) => {
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  const errors = observe(page)
  const other = await page.context().newPage()
  try {
    const origin = await api.listen({ host: '127.0.0.1', port: 0 })
    await page.clock.install()
    await page.goto(origin + '/quick')
    async function save(company: string) {
      await page.getByLabel('企业或品牌名称').fill(company)
      await btn(page, '预览 3 个问题').click()
      await page.getByRole('checkbox').check()
      await btn(page, '确认并保存问题清单').click()
      await expect(page.getByRole('status')).toHaveText('待人工复核')
      await expect(page.getByRole('heading', { name: company })).toBeVisible()
    }
    const first = '合成青江工业设备有限公司'
    await save(first)
    console.log('初查清屏 · 已保存首家企业')
    await other.goto(page.url())
    other.once('dialog', (d) => d.accept())
    await btn(other, '删除本次初查记录').click()
    await expect(other.getByLabel('企业或品牌名称')).toBeVisible()
    expect(db.count('SELECT count(*) n FROM quick_tasks')).toBe(0)
    console.log('初查清屏 · 已从另一标签删除')
    await page.bringToFront()
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.locator('body')).not.toContainText(first)
    const second = '合成白鹭餐饮有限公司'
    await save(second)
    console.log('初查清屏 · 已保存第二家企业')
    await page.clock.fastForward(25 * 60 * 60 * 1000)
    await expect(page.getByRole('alert')).toContainText('已到期')
    await expect(page.locator('body')).not.toContainText(second)
    await expect(page.getByLabel('企业或品牌名称')).toHaveValue('')
    expect(new URL(page.url()).hash).toBe('')
    expect(db.count('SELECT count(*) n FROM quick_tasks')).toBe(1)
    expect(db.count('SELECT count(*) n FROM public_costs')).toBe(0)
    expect(errors).toEqual([])
    console.log('初查清屏 · 页面与费用断言通过')
  } finally {
    console.log('初查清屏 · 开始释放标签与服务')
    await other.close()
    await closeBrowserFixture(api)
    db.close()
  }
})
