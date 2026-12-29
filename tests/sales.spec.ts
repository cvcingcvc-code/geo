import { closeBrowserFixture } from './rc-server'
import { test, expect } from '@playwright/test'
import { randomBytes, randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { Store, sha } from '../server/db'
import { createAccount } from '../server/auth'
import { submitLead } from '../server/sales'

test('咨询入库后另一设备可核对编号、查看脱敏记录和跟进，刷新后保留', async ({ page }) => {
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  const prior = process.env.GEO_LEAD_KEY
  process.env.GEO_LEAD_KEY = randomBytes(32).toString('hex')
  try {
    const password = randomUUID()
    const admin = await createAccount(db, 'sales.admin', '合成管理员', password, true)
    const origin = await api.listen({ port: 0, host: '127.0.0.1' })
    const receipt = submitLead(db, {
      company: '木棉工作室（合成）',
      taskId: randomUUID(),
      visitorHash: sha(randomUUID()),
      contact: '13900000001',
      consent: true,
    })
    const login = await page.request.post(origin + '/api/login', {
      headers: { 'X-Geo-Request': '1' },
      data: { username: admin.username, password },
    })
    expect(login.ok()).toBe(true)
    await page.goto(origin + '/sales')
    const item = page.locator('.sales-row').filter({ hasText: receipt.id })
    await expect(item).toContainText('139****0001')
    await expect(page.locator('body')).not.toContainText('13900000001')
    await item.click()
    await page.getByLabel('跟进阶段').selectOption({ label: '有意向' })
    await page.getByLabel('跟进内容').fill('合成演练，已预约查看样例')
    await page.getByRole('button', { name: '保存跟进' }).click()
    await expect(item).toContainText('有意向')
    await page.reload()
    await item.click()
    await page.getByRole('button', { name: '查看跟进记录' }).click()
    await expect(page.getByText('合成演练，已预约查看样例')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
      true,
    )
  } finally {
    await closeBrowserFixture(api)
    db.close()
    if (prior === undefined) delete process.env.GEO_LEAD_KEY
    else process.env.GEO_LEAD_KEY = prior
  }
})
