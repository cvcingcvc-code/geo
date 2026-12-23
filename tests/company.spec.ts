import { test, expect } from '@playwright/test'
import { btn, createOrg, openPage, switchTo, fits } from './browser'
test('企业建档、刷新、演示角色、退出', async ({ page }, info) => {
  const name = '晴桥演示 · ' + info.project.name
  await createOrg(page, name, '127')
  await openPage(page, '企业管理')
  await expect(page.getByText('127 条', { exact: true })).toBeVisible()
  await fits(page)
  await page.reload()
  await expect(page.locator('.switcher')).toContainText(name)
  await switchTo(page, '客户')
  await expect(btn(page, '编辑')).toHaveCount(0)
  await fits(page)
  await btn(page, '账号与角色').click()
  await btn(page, '退出演示 / 正式登录').click()
  await expect(page.getByRole('heading', { name: '登录工作台' })).toBeVisible()
  await fits(page)
})
