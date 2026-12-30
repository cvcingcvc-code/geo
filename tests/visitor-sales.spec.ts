import { closeBrowserFixture } from './rc-server'
import { test, expect } from '@playwright/test'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../server/db'
import { buildApp } from '../server/app'
import { createAccount } from '../server/auth'

test('手机访客自愿留资，重启后独立后台转单、核销、发放权益与撤回', async ({ page, browser }) => {
  const env = { ...process.env }
  Object.assign(process.env, {
    GEO_LEAD_KEY: randomBytes(32).toString('hex'),
    GEO_PUBLIC_ENTITY: '合成验收企业有限公司',
    GEO_AI_DISCLOSURE: '合成演练 未登记',
    GEO_PRIVACY_EMAIL: 'privacy@example.invalid',
    PAUSE_PAID: 'true',
    ALLOW_QUICK_DETECTION: 'false',
    SECURE_COOKIE: 'false',
    GEO_REQUIRE_ENTITLEMENTS: 'true',
    PUBLIC_ORIGIN: '',
  })
  const dir = mkdtempSync(join(tmpdir(), 'geo-acceptance-'))
  const file = join(dir, 'test.sqlite')
  let db = new Store('live', file)
  let app = await buildApp(db)
  const desk = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  try {
    const password = randomUUID()
    const staff = await createAccount(db, 'pilot.finance', '合成管理员', password, true)
    const origin = await app.listen({ host: '127.0.0.1', port: 0 })
    const name = '合成微澜工业设备有限公司'
    await page.goto(origin + '/?from=线下')
    await expect(page).toHaveURL(/\/quick\?from=/)
    await expect(page.getByText(/privacy@example.invalid/)).toBeVisible()
    await page.getByLabel('企业或品牌名称').fill(name)
    await page.getByRole('button', { name: '预览 3 个问题' }).click()
    await expect(page.locator('.q-sheet li')).toHaveCount(3)
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: '确认并保存问题清单' }).click()
    await expect(page.getByText('待人工复核', { exact: true })).toBeVisible()
    await page.getByLabel('联系电话').fill('13900000009')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: '提交复核申请' }).click()
    const saved = page.getByText(/已收到申请。请保存线索编号/)
    await expect(saved).toBeVisible()
    const receipt = (await saved.innerText()).match(/L[a-f0-9]{24}/)?.[0]
    expect(receipt).toBeTruthy()
    expect(
      db.one<{ channel: string }>('SELECT channel FROM sales_leads WHERE id=?', receipt!).channel,
    ).toBe('线下')
    expect(db.count('SELECT count(*) n FROM public_costs')).toBe(0)
    await closeBrowserFixture(app)
    db.close()
    db = new Store('live', file)
    app = await buildApp(db)
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) })
    await page.reload()
    await expect(saved).toContainText(receipt!)
    const headers = { 'X-Geo-Request': '1' }
    const login = await desk.request.post(origin + '/api/login', {
      headers,
      data: { username: staff.username, password },
    })
    expect(login.ok()).toBeTruthy()
    await desk.goto(origin + '/sales')
    const item = desk.locator('.sales-row').filter({ hasText: receipt })
    await expect(item).toContainText('139****0009')
    await item.click()
    await desk.getByLabel('跟进阶段').selectOption({ label: '有意向' })
    await desk.getByLabel('跟进内容').fill('仅合成数据，已获准建档')
    await desk.getByRole('button', { name: '保存跟进' }).click()
    await expect(item).toContainText('有意向')
    await desk.goto(origin + '/entitlements')
    await desk.getByText('从已获授权的咨询转为企业与对公订单').click()
    await desk.getByLabel('线索编号').fill(receipt!)
    await desk.getByLabel('合同额（元）').fill('300')
    desk.once('dialog', (dialog) => dialog.accept())
    await desk.getByRole('button', { name: '建档并创建待核销订单' }).click()
    await expect(desk.getByText(/对应对公订单编号/)).toBeVisible()
    const bill = db.one<{ id: string; pid: string; status: string; amount_fen: number }>(
      'SELECT * FROM billing_orders',
    )
    expect(bill.amount_fen).toBe(30000)
    expect(bill.status).toBe('pending_payment')
    const endpoint = origin + '/api/projects/' + bill.pid + '/actions'
    const body = {
      action: '确认收款开通',
      data: { id: bill.id, contractRef: 'SYNTHETIC-BANK-001' },
      request: randomUUID(),
    }
    expect((await page.request.post(endpoint, { headers, data: body })).status()).toBe(401)
    for (let i = 0; i < 2; i++) {
      expect((await desk.request.post(endpoint, { headers, data: body })).ok()).toBeTruthy()
    }
    expect(db.count("SELECT count(*) n FROM billing_orders WHERE status='paid'")).toBe(1)
    await desk.goto(origin + '/entitlements?pid=' + bill.pid)
    await desk.getByText(/核准合同权益 · 当前版本/).click()
    await desk.locator('input[name="detections"]').fill('3')
    await desk.locator('input[name="model"][value="doubao"]').check()
    await desk.getByLabel('允许下载报告').check()
    desk.once('dialog', (dialog) => dialog.accept())
    await desk.getByRole('button', { name: '确认本期权益' }).click()
    await expect(desk.getByText('已保存本期合同权益。')).toBeVisible()
    expect(db.count('SELECT count(*) n FROM service_grants WHERE downloads=1 AND detections=3')).toBe(1)
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: '删除本次初查记录' }).click()
    await expect(page.getByRole('alert')).toContainText('请先撤回')
    await expect(saved).toContainText(receipt!)
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: '撤回本次咨询授权' }).click()
    await expect(page.getByText('已撤回本次咨询授权。')).toBeVisible()
    expect(db.count('SELECT count(*) n FROM sales_leads')).toBe(0)
    expect(db.count('SELECT count(*) n FROM sales_notes')).toBe(0)
    expect(db.count('SELECT count(*) n FROM billing_orders')).toBe(1)
    expect(db.count('SELECT count(*) n FROM costs')).toBe(0)
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: '删除本次初查记录' }).click()
    await expect(page.getByLabel('企业或品牌名称')).toBeVisible()
    expect(db.count('SELECT count(*) n FROM quick_tasks')).toBe(0)
  } finally {
    await desk.close()
    await closeBrowserFixture(app)
    db.close()
    process.env = env
    rmSync(dir, { recursive: true, force: true })
  }
})
