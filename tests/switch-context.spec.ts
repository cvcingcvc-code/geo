import { test, expect } from '@playwright/test'
import { btn, openPage, switchTo } from './browser'

test('诊断记录按所选轮次打开，切换角色保留基线、切换企业清空轮次', async ({ page }) => {
  await page.goto('/demo')
  await expect(page.locator('.donut b')).toHaveText('68')
  await openPage(page, '品牌诊断')
  await page.getByRole('tab', { name: '诊断记录' }).click()
  const baseline = page.locator('.diag-record-row', { hasText: '服务前基线' })
  await baseline.getByRole('button', { name: '查看本轮结果' }).click()
  await expect(page.locator('.donut b')).toHaveText('60')
  const round = page.getByLabel('检测轮次')
  expect(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('round')).toBe(await round.inputValue())
  await switchTo(page, '客户')
  await expect(page.locator('.donut b')).toHaveText('60')
  await page.locator('.switcher').click()
  await btn(page, '云溪咨询 · 练习项目').click()
  await expect(page.locator('.switcher')).toContainText('云溪咨询')
  expect(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('round')).toBe('')
})

test('演示身份初始化后读取失败可原地重试，保留页面且不重复登录', async ({ page }) => {
  let signIns = 0
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/demo') signIns++
  })
  await page.route(
    /\/api\/projects\/[^/?]+\?/,
    (route) => route.fulfill({ status: 503, json: { message: '工作区暂时不可用' } }),
    { times: 1 },
  )
  await page.goto('/demo#page=cockpit')
  await expect(page.getByRole('alert')).toContainText('工作区暂时不可用')
  await btn(page, '重新加载页面').click()
  await expect(btn(page, '当前覆盖')).toContainText('68')
  expect(signIns).toBe(1)
})

test('切换角色后读取失败时隐藏旧身份，重新加载进入已切换的客户视角', async ({ page }) => {
  await page.goto('/demo')
  await expect(page.locator('.account b')).toHaveText('管理员')
  await page.route(
    '**/api/session',
    (route) => route.fulfill({ status: 503, json: { message: '角色读取失败' } }),
    { times: 1 },
  )
  await btn(page, '账号与角色').click()
  await btn(page, '切换为客户').click()
  await expect(page.getByRole('alert')).toContainText('角色读取失败')
  await expect(page.locator('.account')).toHaveCount(0)
  await btn(page, '重新加载页面').click()
  await expect(page.locator('.account b')).toHaveText('客户')
  await expect(page.locator('.donut b')).toHaveText('68')
})
