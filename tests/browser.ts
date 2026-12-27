import { expect, test, type Page } from '@playwright/test'
export const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const netlifyDemo = () => new URL(test.info().project.use.baseURL!).port === '37962'
export const gotoWorkspace = (p: Page) => p.goto(netlifyDemo() ? '/demo' : '/')

// 服务端使用浏览器的真实会话。Netlify 工作台通过页面的同一个请求入口访问演示数据。
export async function browserRequest(
  page: Page,
  path: string,
  init?: { method: string; headers?: Record<string, string>; body: string },
) {
  return page.evaluate(
    async ({ path, init, demo }) => {
      const local = window as unknown as Window & {
        geoDemoRequest: (path: string, init?: RequestInit) => Promise<Response>
      }
      const response = await (demo ? local.geoDemoRequest(path, init) : fetch(path, init))
      return { status: response.status, ok: response.ok, text: await response.text() }
    },
    { path, init, demo: netlifyDemo() },
  )
}
export async function openPage(p: Page, name: string) {
  if (p.viewportSize()!.width <= 900) await btn(p, '打开导航').click()
  await p.locator('nav').getByText(name, { exact: true }).click()
  await expect(p.locator('nav .selected')).toHaveText(name)
}
export async function createOrg(p: Page, name: string, target = '150', start?: string) {
  await gotoWorkspace(p)
  await p.locator('button.switcher').click()
  await p.locator('.dropdown').getByText('新建企业').click()
  const d = p.getByRole('dialog')
  await d.getByLabel('企业名称').fill(name)
  await d.getByLabel('合同词条数').fill(target)
  await d.getByLabel('品牌名称').fill('晴桥')
  await d.getByLabel('确认别名').fill('晴桥服务')
  await d.getByLabel('所属行业').fill('企业服务')
  await d.getByLabel('目标客群').fill('中小企业采购负责人')
  if (start) await d.getByLabel('服务开始').fill(start)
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
