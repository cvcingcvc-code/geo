import { test, expect, type Page, type Route } from '@playwright/test'
import { browserRequest, btn, createOrg, fits, openPage, switchTo } from './browser'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { parse } from 'csv-parse/sync'

async function expectPreview(page: Page) {
  const preview = page.locator('[data-geo-preview]')
  await expect(preview).toBeVisible()
  const text = await preview.innerText()
  expect(text).toContain('青岚数字科技')
  expect(text).toContain('模拟数据')
  for (const n of [68, 62, 20]) expect(text).toMatch(new RegExp(`\\b${n}\\b`))
  await fits(page)
}

test.describe('首屏预览', () => {
  test.use({ javaScriptEnabled: false })

  test('首页和预览入口直接返回模拟概览，无需等待脚本', async ({ page }) => {
    for (const path of ['/', '/preview/']) {
      const response = await page.goto(path)
      expect(response?.status()).toBe(200)
      await expectPreview(page)
    }
  })

  test('工作台未执行脚本时仍可读摘要、访问完整预览和下载报告', async ({ page }) => {
    const response = await page.goto('/demo/')
    expect(response?.status()).toBe(200)
    const root = page.locator('#root')
    const text = await root.innerText()
    for (const label of ['模拟', '已搜到', '待核实']) expect(text).toContain(label)
    for (const n of [68, 62, 20]) expect(text).toMatch(new RegExp(`\\b${n}\\b`))
    await expect(root.locator('a[href="/preview/"]')).toBeVisible()
    await expect(root.locator('a[href="/GEO-report.pdf"]')).toBeVisible()
    await fits(page)
  })
})

test('公开概览支持按逐题结论筛选、编号检索和进入工作台', async ({ page }) => {
  await page.goto('/')
  await expectPreview(page)
  const preview = page.locator('[data-geo-preview]')
  const rows = preview.locator('tbody tr:visible')
  await expect(rows).toHaveCount(150)
  for (const [label, first, last] of [
    ['已搜到', 1, 68],
    ['四平台均未搜到', 69, 130],
    ['待核实', 131, 150],
    ['全部', 1, 150],
  ] as const) {
    await preview.getByRole('button', { name: new RegExp('^' + label) }).click()
    await expect(rows).toHaveCount(last - first + 1)
    await expect(rows.first()).toContainText('S' + String(first).padStart(3, '0'))
    await expect(rows.last()).toContainText('S' + String(last).padStart(3, '0'))
  }
  const search = preview.locator('input[type=search]')
  await search.fill('S073')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('S073')
  await search.fill('')
  await expect(rows).toHaveCount(150)
  await fits(page)
  await preview
    .getByRole('link', { name: /进入工作台/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/demo\/?(?:[?#].*)?$/)
  await expect(page.locator('.donut b')).toHaveText('68')
})

test('公开概览可查看新增和丢失问题、切换平台证据并直接下载 PDF', async ({ page }) => {
  for (const path of ['/preview/', '/']) {
    await page.goto(path)
    const rows = page.locator('[data-geo-preview] tbody tr:visible')
    for (const [change, label, count] of [
      ['gained', '新增', 10],
      ['lost', '丢失', 2],
    ] as const) {
      await page.locator(`button[data-change-filter="${change}"]`).click()
      await expect(rows).toHaveCount(count)
      await expect(rows.filter({ hasText: label })).toHaveCount(count)
    }
    await page.locator('button[data-filter=""]').click()
    await expect(rows).toHaveCount(150)
    await page.locator('input[type=search]').fill('S001')
    await expect(rows).toHaveCount(1)
    await rows.first().locator('.question-link').first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    for (const label of ['S001', '模拟数据', '青岚数字科技']) await expect(dialog).toContainText(label)
    const qwen = dialog.getByRole('tab', { name: /千问/ })
    await qwen.click()
    await expect(qwen).toHaveAttribute('aria-selected', 'true')
    await fits(page)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }

  const [pdf] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.locator('a[href="/GEO-report.pdf"]').first().click(),
  ])
  expect(await pdf.failure()).toBeNull()
  expect(
    readFileSync(await pdf.path())
      .subarray(0, 5)
      .toString(),
  ).toBe('%PDF-')
})

test('按平台查看覆盖、分享指定问题并区分缺少采样', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const assets: string[] = []
  page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/assets/')) assets.push(req.url())
  })
  await page.goto('/')
  const rows = page.locator('tbody tr:visible')
  for (const [i, count] of [40, 30, 20, 10].entries()) {
    await page.locator('[data-platform]').nth(i).click()
    await expect(rows).toHaveCount(count)
  }
  await page.locator('[data-change-filter="gained"]').click()
  await rows.first().locator('.question-link').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('S059')
  await btn(page, '下一题').click()
  await expect(dialog).toContainText('S060')
  await dialog.getByRole('tab', { name: /千问/ }).click()
  await btn(page, '复制本题链接').click()
  await expect(dialog.getByRole('status')).toHaveText('已复制')
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toBe(new URL('/preview/?q=S060&p=qwen', page.url()).href)
  await page.goto(link)
  await expect(dialog).toContainText('S060')
  await expect(dialog.getByRole('tab', { name: /千问/ })).toHaveAttribute('aria-selected', 'true')
  await btn(page, '关闭').click()
  await expect(page).toHaveURL(/\/preview\/$/)
  await page.goto('/preview/?q=S131&p=yuanbao')
  await expect(dialog).toContainText('尚未取得')
  await expect(dialog).not.toContainText('模拟回答')
  expect(assets).toEqual([])
})

const runtimeScript = /\/assets\/runtime-[\w-]+\.js(?:\?.*)?$/

test('演示引擎遇到临时下载故障时自动恢复，保留已选角色', async ({ page, context }) => {
  let requests = 0
  await context.route('**/assets/engine.wasm', async (route) => {
    requests++
    if (requests !== 1) return route.continue()
    await expect(page.locator('.account b')).toHaveText('切换中…')
    await route.fulfill({ status: 503 })
  })
  await page.goto('/demo/')
  await switchTo(page, '客户')
  await expect(page.locator('.donut b')).toHaveText('68')
  await expect(btn(page, '重试连接')).toHaveCount(0)
  expect(requests).toBe(2)
})

test('演示缓存校验失败阻止启动，资源恢复后可手动重试', async ({ page, context }) => {
  let requests = 0
  await context.route('**/assets/demo-cache.bin', (route) => {
    requests++
    return route.fulfill({ status: 200, body: 'corrupt' })
  })
  await page.goto('/demo/')
  await expect(btn(page, '重试连接')).toBeVisible()
  await expect(page.locator('.donut b')).toHaveText('68')
  expect(requests).toBe(1)
  await context.unroute('**/assets/demo-cache.bin')
  await btn(page, '重试连接').click()
  await switchTo(page, '客户')
})

async function inspectDashboard(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.donut b')).toHaveText('68')
  await expect(page.locator('.topbar')).toContainText('模拟数据')
  await fits(page)
  await openPage(page, '检测中心')
  await expect(page.getByRole('heading', { name: '检测中心', exact: true })).toBeVisible()
  await openPage(page, '检索概览')
  await page.locator('.donut').click()
  const summary = page.locator('.filter-summary')
  await expect(summary).toContainText('当前筛选 68 条 / 本期 150 条')
  await page.getByLabel('搜索问题', { exact: true }).fill('S001')
  await expect(summary).toContainText('当前筛选 1 条 / 本期 150 条')
  if (page.viewportSize()!.width <= 900) await page.locator('.mobile-item>button').first().click()
  await btn(page, 'S001 豆包 搜到').click()
  await expect(page.locator('dialog .answer')).toContainText('青岚数字科技')
  await btn(page, '关闭').click()
  await btn(page, '重置筛选').click()
  await expect(summary).toHaveCount(0)
  await fits(page)
}

test('工作台创建 Worker 失败仍可导航、筛选并查看 S001 证据', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Worker', {
      value: class {
        constructor() {
          throw new DOMException('Worker blocked', 'SecurityError')
        }
      },
    })
  })
  await inspectDashboard(page, '/demo')
})

test('工作线程脚本一直未返回时，带尾斜线的工作台入口仍可直接操作', async ({ page, context }) => {
  // 保持首个请求未完成，刷新时旧请求不能拖住新页面的编辑功能。
  const held: Route[] = []
  const fetched: string[] = []
  await context.route(runtimeScript, (route) => {
    const url = route.request().url()
    fetched.push(url)
    if (held.length && url !== held[0].request().url()) return route.continue()
    held.push(route)
  })
  try {
    await inspectDashboard(page, '/demo/')
    expect(held.length).toBeGreaterThan(0)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await switchTo(page, '客户')
    expect(new Set(fetched).size).toBeGreaterThan(1)
  } finally {
    await Promise.all(held.map((route) => route.abort()))
  }
})

test('演示库无法使用 IndexedDB 时提示仅本次有效，仍可新建和查看练习项目', async ({ page, context }) => {
  let intercepted = false
  await context.route(runtimeScript, async (route) => {
    const response = await route.fetch()
    const script = await response.text()
    const deny =
      "Object.defineProperty(self, 'indexedDB', {get(){throw new DOMException('Storage denied', 'SecurityError')}});"
    intercepted = true
    await route.fulfill({ response, body: deny + '\n' + script })
  })
  const name = '临时练习工作区'
  await createOrg(page, name)
  await expect(page.locator('.portable-tip')).toContainText('仅本次')
  expect(intercepted).toBeTruthy()
  await openPage(page, '企业管理')
  await expect(page.locator('.switcher')).toContainText(name)
  await fits(page)
  await page.goto('/demo')
  await expect(page.locator('.portable-tip')).toContainText('仅本次')
  await expect(page.locator('.donut b')).toHaveText('68')
  await page.locator('.switcher').click()
  await expect(page.locator('.dropdown')).not.toContainText(name)
})

test('在线工作台 · 刷新后保留进度、隔离浏览器并导出中文交付包', async ({ page, browser }, info) => {
  test.setTimeout(180000)
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('request', (req) => {
    if (!/^https?:/.test(req.url())) return
    const url = new URL(req.url())
    if (url.origin !== 'http://127.0.0.1:37962') errors.push('发现外联')
    if (url.pathname.startsWith('/api/')) errors.push('演示操作不应提交到静态托管服务')
  })
  await page.goto('/demo')
  await expect(page.locator('.donut b')).toHaveText('68')
  await expect(page.locator('[data-geo-preview]')).toBeHidden()
  await expect(page.locator('.topbar')).toContainText('模拟数据')
  await fits(page)
  await page.reload()
  await expect(page.locator('.donut b')).toHaveText('68')
  await switchTo(page, '客户')
  await btn(page, '导出报告').click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /完整交付包/ }).click()
  const packet = await download
  expect(await packet.failure()).toBeNull()
  const filename = info.outputPath('online-150.zip')
  await packet.saveAs(filename)
  const files = unzipSync(readFileSync(filename))
  const rows = (name: string) => parse(files[name + '.csv'], { bom: true, columns: true })
  expect(rows('matrix')).toHaveLength(150)
  expect(rows('attempts')).toHaveLength(580)
  expect(rows('evidence')).toHaveLength(600)
  expect(Buffer.from(files['report.pdf']).subarray(0, 4).toString()).toBe('%PDF')
  await btn(page, '关闭').click()
  await switchTo(page, '管理员')
  await createOrg(page, '浏览器演练工作区')
  await page.reload()
  await expect(page.locator('.switcher')).toContainText('浏览器演练工作区')
  await openPage(page, '企业管理')
  await fits(page)
  const two = await browser.newContext()
  try {
    const other = await two.newPage()
    await other.goto(new URL('/demo', page.url()).href)
    await expect(other.locator('.donut b')).toHaveText('68')
    await other.locator('.switcher').click()
    await expect(other.locator('.dropdown')).not.toContainText('浏览器演练工作区')
  } finally {
    await two.close()
  }
  expect(errors).toEqual([])
})
test('公开演示拒绝正式登录及跨站写入，切换身份后刷新有效', async ({ page }) => {
  await page.goto('/login')
  await expect(btn(page, '客户体验')).toBeVisible()
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  await btn(page, '客户体验').click()
  await expect(page.locator('.account b')).toHaveText('客户')
  for (const path of ['/api/login', '/api/demo']) {
    const response = await browserRequest(page, path, { method: 'POST', body: '{}' })
    expect(response.status).toBe(403)
  }
  await page.reload()
  await expect(page.locator('.account b')).toHaveText('客户')
  await btn(page, '账号与角色').click()
  await btn(page, '退出演示').click()
  await expect(btn(page, '运营体验')).toBeVisible()
  await fits(page)
})

test('驾驶舱首屏不下载写稿模块，分区资源失败可以回到概览并重新打开', async ({ page }) => {
  const bundle = /\/assets\/page-writing-[\w-]+\.js$/
  let attempts = 0
  await page.route(bundle, (r) => {
    attempts++
    return r.abort()
  })
  await page.goto('/demo/#page=cockpit')
  await expect(btn(page, '当前覆盖')).toContainText('68')
  expect(attempts).toBe(0)
  await openPage(page, '批量生产')
  await expect(page.getByRole('alert')).toContainText('这个页面没有加载成功')
  expect(attempts).toBeGreaterThan(0)
  await fits(page)
  await btn(page, '回到检索概览').click()
  await expect(page.locator('.donut b')).toHaveText('68')
  await openPage(page, '批量生产')
  await page.unroute(bundle)
  await btn(page, '重新加载页面').click()
  await expect(page.getByRole('alert').filter({ hasText: '这个页面没有加载成功' })).toHaveCount(0)
  await expect(page.locator('nav .selected')).toHaveText('批量生产')
  await expect(page.locator('main')).toContainText('批量生产')
  await fits(page)
})
