import { test, expect } from '@playwright/test'
import { browserRequest, btn, gotoWorkspace, openPage, fits, switchTo } from './browser'

test('运营演练创建与刷新，多企业看板跳转，客户只能看本企业范围', async ({ page: p }) => {
  await gotoWorkspace(p)
  await openPage(p, '运营演练')
  await btn(p, '进入运营演练').click({ timeout: 35000 })
  await expect(p.locator('.switcher')).toContainText('澄禾工坊', { timeout: 35000 })
  await expect(btn(p, '当前覆盖')).toContainText('3')
  await expect(btn(p, '累计净新增')).toContainText('+2')
  await expect(p.locator('.cockpit')).toContainText('2 篇')
  await fits(p)
  await p.reload()
  await expect(p.locator('.switcher')).toContainText('澄禾工坊', { timeout: 35000 })
  await openPage(p, '发布与复测')
  const effects = p.getByRole('group', { name: '发布效果筛选' })
  for (const name of ['已登记', '页面通过', '进入搜索', '回答引用', '提及品牌', '推荐品牌']) {
    const filter = effects.getByRole('button', { name: new RegExp(name) })
    await expect(filter).toContainText('2')
    await filter.click()
    await expect(filter).toHaveAttribute('aria-pressed', 'true')
    await expect(btn(p, '核验与反查')).toHaveCount(2)
  }
  await p.getByLabel('反查发布记录').fill('Y002')
  await expect(btn(p, '核验与反查')).toHaveCount(1)
  await expect(effects.getByRole('button', { name: /回答引用/ })).toContainText('1')
  await fits(p)
  await openPage(p, '企业管理')
  await btn(p, '多客户运营总览').click()
  // 服务端回归共用隔离库，之前用例创建的企业也必须列入运营总览。
  const session = await browserRequest(p, '/api/session')
  expect(session.ok).toBeTruthy()
  const expected: { id: string; name: string }[] = JSON.parse(session.text).projects
  expect(expected.length).toBeGreaterThanOrEqual(3)
  const found: typeof expected = []
  const headings = p.locator('.pf-project h2 a[href*="page=company"]')
  for (let i = 0; i < expected.length; i += 8) {
    if (i > 0) await btn(p, '下一页').click()
    await expect(headings).toHaveCount(Math.min(expected.length - i, 8), { timeout: 16000 })
    found.push(
      ...(await headings.evaluateAll((links) =>
        links.map((a) => ({
          id: new URLSearchParams((a.getAttribute('href') || '').slice(1)).get('pid') || '',
          name: a.textContent!.trim(),
        })),
      )),
    )
  }
  const sort = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
  expect(found.sort(sort)).toEqual(expected.map(({ id, name }) => ({ id, name })).sort(sort))
  await p.getByPlaceholder('搜索企业名称').fill('青岚')
  await expect(p.locator('.pf-project')).toHaveCount(1)
  await expect(p.locator('.pf-project')).toContainText('68')
  await fits(p)
  await p.locator('.pf-project a[href*="page=cockpit"]').first().click()
  await expect(p.locator('.switcher')).toContainText('青岚')
  await expect(btn(p, '当前覆盖')).toContainText('68')
  await switchTo(p, '客户')
  await openPage(p, '企业管理')
  await expect(btn(p, '多客户运营总览')).toHaveCount(0)
  await expect(p.locator('nav').getByText('运营演练', { exact: true })).toHaveCount(0)
  await fits(p)
})
