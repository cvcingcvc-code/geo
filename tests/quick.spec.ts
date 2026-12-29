import { test, expect } from '@playwright/test'
import { btn, fits } from './browser'

test('匿名品牌初查展示本次问题，刷新恢复，换访客和换企业不会看到上一份记录', async ({ page, browser }) => {
  const company = '合成晓栀工业设备有限公司'
  await page.goto('/quick')
  await page.getByLabel('企业或品牌名称').fill(company)
  await btn(page, '免费检测').click()
  await expect(page.getByRole('heading', { name: company })).toBeVisible()
  await expect(page.locator('.q-sheet li')).toHaveCount(3)
  await page.getByRole('checkbox').check()
  await btn(page, '确认并保存问题清单').click()
  await expect(page.getByRole('status')).toHaveText('待人工复核')
  await expect(page.getByText('暂无有效回答，无法计算提及率。')).toBeVisible()
  await fits(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: company })).toBeVisible()
  await expect(page.locator('.q-sheet details')).toHaveCount(3)
  const other = await browser.newPage()
  try {
    await other.goto(page.url())
    await expect(other.getByRole('alert')).toBeVisible()
    await expect(other.getByText(company)).toHaveCount(0)
  } finally {
    await other.close()
  }
  await btn(page, '查询其他企业').click()
  await page.getByLabel('企业或品牌名称').fill('晴桥')
  await btn(page, '免费检测').click()
  await expect(page.getByLabel('所属行业')).toBeVisible()
  await expect(page.getByText(company)).toHaveCount(0)
  await expect(page.getByText('青岚数字科技')).toHaveCount(0)
  await fits(page)
})
