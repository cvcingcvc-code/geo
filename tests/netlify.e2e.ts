import { test, expect } from '@playwright/test'
import { btn, createOrg, fits, openPage, switchTo } from './browser'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { parse } from 'csv-parse/sync'

test('静态交付 · 缓存与隔离，断网后可继续工作并导出中文交付包', async ({
  page,
  context,
  browser,
}, info) => {
  test.setTimeout(180000)
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('request', (req) => {
    if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== 'http://127.0.0.1:37962')
      errors.push('发现外联')
  })
  await page.goto('/demo')
  await expect(page.locator('.donut b')).toHaveText('68')
  await expect(page.locator('.topbar')).toContainText('模拟数据')
  await fits(page)
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
    .toContain('geo-sw.js')
  const cache = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (key) =>
          (await (await caches.open(key)).keys()).map((x) => new URL(x.url).pathname),
        ),
      )
    ).flat(),
  )
  expect(cache).toContain('/index.html')
  expect(cache.some((x) => x.includes('.wasm'))).toBeTruthy()
  expect(cache.some((x) => x.includes('.otf'))).toBeTruthy()
  expect(cache.some((x) => x.startsWith('/api/'))).toBeFalsy()
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.donut b')).toHaveText('68')
  await switchTo(page, '客户')
  await btn(page, '导出报告').click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /完整交付包/ }).click()
  const packet = await download
  expect(await packet.failure()).toBeNull()
  const filename = info.outputPath('offline-150.zip')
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
  await context.setOffline(false)
  const two = await browser.newContext()
  try {
    const other = await two.newPage()
    await other.goto('http://127.0.0.1:37962/')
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
  expect(
    await page.evaluate(
      async () =>
        await Promise.all(
          ['/api/login', '/api/demo'].map(
            async (path) => (await fetch(path, { method: 'POST', body: '{}' })).status,
          ),
        ),
    ),
  ).toEqual([403, 403])
  await page.reload()
  await expect(page.locator('.account b')).toHaveText('客户')
  await btn(page, '账号与角色').click()
  await btn(page, '退出演示').click()
  await expect(btn(page, '运营体验')).toBeVisible()
  await fits(page)
})
