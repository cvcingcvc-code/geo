import { expect, type Page } from '@playwright/test'
export const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
export async function openPage(p: Page, name: string) {
  if (p.viewportSize()!.width <= 900) await btn(p, '打开导航').click()
  await p.locator('nav').getByText(name, { exact: true }).click()
  await expect(p.locator('nav .selected')).toHaveText(name)
}
export async function createOrg(p: Page, name: string, target = '150') {
  await p.goto('/')
  await p.locator('button.switcher').click()
  await p.locator('.dropdown').getByText('新建企业').click()
  const d = p.getByRole('dialog')
  await d.getByLabel('企业名称').fill(name)
  await d.getByLabel('合同词条数').fill(target)
  await d.getByLabel('品牌名称').fill('晴桥')
  await d.getByLabel('确认别名').fill('晴桥服务')
  await d.getByLabel('所属行业').fill('企业服务')
  await d.getByLabel('目标客群').fill('中小企业采购负责人')
  await btn(p, '创建企业').click()
  await expect(p.locator('.switcher')).toContainText(name)
  await expect(d).toHaveCount(0)
}
export async function switchTo(p: Page, role: string) {
  await btn(p, '账号与角色').click()
  await btn(p, '切换为' + role).click()
  await expect(p.locator('.account b')).toHaveText(role)
}
export async function fits(p: Page) {
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1)
}
