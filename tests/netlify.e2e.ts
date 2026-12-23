import { test, expect, type Page } from '@playwright/test'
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

test('工作台无法创建 Worker 时仍可查看模拟概览和重新加载', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Worker', {
      value: class {
        constructor() {
          throw new DOMException('Worker blocked', 'SecurityError')
        }
      },
    })
  })
  await page.goto('/demo')
  await expect(btn(page, '重新加载')).toBeVisible()
  await expectPreview(page)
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
