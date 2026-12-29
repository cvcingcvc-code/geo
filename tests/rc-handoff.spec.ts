import { closeBrowserFixture } from './rc-server'
import { test, expect, type Page } from '@playwright/test'
import { randomBytes, randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { Store } from '../server/db'
import { createAccount } from '../server/auth'
import { runQuick } from '../server/quick'
import { providerFixture, url } from './provider-fixture'
import { btn, fits } from './browser'

test('三题合成响应在客户页可逐条核对，咨询由管理员分配，独立销售跟进并接受停用', async ({
  page,
  browser,
}) => {
  const env = { ...process.env }
  const company = '合成紫杉工业设备有限公司'
  Object.assign(process.env, {
    ALLOW_QUICK_DETECTION: 'true',
    ALLOW_DETECTION: 'true',
    DOUBAO_ENABLED: 'true',
    DOUBAO_TERMS_CONFIRMED: 'true',
    ARK_API_KEY: randomUUID(),
    ARK_MODEL: 'fixture-rc',
    QUICK_UNIT_CENTS: '20',
    QUICK_DAILY_CENTS: '60',
    QUICK_POLICY_ID: 'synthetic',
    GEO_REQUIRE_ENTITLEMENTS: 'true',
    PAUSE_PAID: 'false',
    SITE_DAILY_CENTS: '60',
    DETECTION_DAILY_CENTS: '60',
    GEO_LEAD_KEY: randomBytes(32).toString('hex'),
    GEO_PUBLIC_ENTITY: '合成测试科技有限公司',
    GEO_PRIVACY_EMAIL: 'test@example.invalid',
    SECURE_COOKIE: 'false',
    PUBLIC_ORIGIN: '',
  })
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  const desk = await browser.newPage()
  const seller = await browser.newPage()
  try {
    const origin = await api.listen({ host: '127.0.0.1', port: 0 })
    const root = randomUUID()
    await createAccount(db, 'rc.admin', '合成负责人', root, true)
    const headers = { 'X-Geo-Request': '1' }
    async function signIn(client: Page, username: string, password: string) {
      const result = await client.request.post(origin + '/api/login', {
        headers,
        data: { username, password },
      })
      expect(result.status()).toBe(200)
    }
    console.log('交接核对 · 进入合成初查')
    await page.goto(origin + '/quick')
    await page.getByLabel('企业或品牌名称').fill(company)
    await btn(page, '免费检测').click()
    await expect(page.locator('.q-sheet li')).toHaveCount(3)
    await page.getByRole('checkbox').check()
    await btn(page, '确认并开始检测').click()
    await expect(page.getByRole('progressbar')).toBeVisible()
    console.log('交接核对 · 检查三个独立请求')
    const sent = new Set<string>()
    const fake = async (_url: string, init: RequestInit) => {
      const raw = String(init.body)
      const request = JSON.parse(raw)
      expect(raw).not.toContain(company)
      expect(request.store).toBe(false)
      sent.add(request.input)
      const answer = sent.size === 1 ? company + '提供服务。参考 [1]' : '可从其他供应商核实案例和交付条件。'
      return Response.json(providerFixture(answer).doubao)
    }
    for (let i = 0; i < 3; i++) expect(await runQuick(db, fake)).toBe(true)
    expect(await runQuick(db, fake)).toBe(false)
    expect(sent.size).toBe(3)
    await expect(page.getByRole('status')).toHaveText('检测完成', { timeout: 12000 })
    console.log('交接核对 · 刷新并核对证据')
    await page.reload()
    await expect(page.getByText(/3 个有效回答中，1 个提及/)).toBeVisible()
    const evidence = page.locator('.q-sheet details')
    await expect(evidence).toHaveCount(3)
    for (let i = 0; i < 3; i++) {
      const row = evidence.nth(i)
      await row.locator('summary').click()
      await expect(row.getByText(/离线协议测试/)).toBeVisible()
      await expect(row.locator('a[href="' + url + '"]')).toHaveCount(i ? 1 : 2)
    }
    await fits(page)
    console.log('交接核对 · 提交咨询')
    await page.getByLabel('联系电话').fill('13900000006')
    await page.getByRole('checkbox').check()
    await btn(page, '提交复核申请').click()
    const receipt = page.getByText(/已收到申请。请保存线索编号/)
    await expect(receipt).toBeVisible()
    const id = (await receipt.innerText()).match(/L[a-f0-9]{24}/)?.[0]
    expect(id).toBeTruthy()
    console.log('交接核对 · 管理员读取')
    await signIn(desk, 'rc.admin', root)
    const pass = randomUUID()
    const sales = origin + '/api/sales'
    const added = await desk.request.post(sales, {
      headers,
      data: { op: 'create', username: 'rc.seller', displayName: '合成销售', password: pass },
    })
    expect(added.status()).toBe(200)
    const owner = (await added.json()).id
    await signIn(seller, 'rc.seller', pass)
    expect((await (await seller.request.get(sales)).json()).total).toBe(0)
    console.log('交接核对 · 分配负责人')
    await desk.goto(origin + '/sales')
    const row = desk.locator('.sales-row').filter({ hasText: id })
    await row.click()
    await desk.getByLabel('销售负责人').selectOption(owner)
    await btn(desk, '保存分配').click()
    await expect(row).toContainText('负责人 · 合成销售')
    console.log('交接核对 · 记录跟进')
    await seller.goto(origin + '/sales')
    const item = seller.locator('.sales-row').filter({ hasText: id })
    await expect(item).toContainText('139****0006')
    await item.click()
    await expect(btn(seller, '保存分配')).toHaveCount(0)
    await seller.getByLabel('跟进阶段').selectOption({ label: '有意向' })
    await seller.getByLabel('跟进内容').fill('演练中已确认需要进一步复核')
    const reminder = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16)
    await seller.getByLabel('下次提醒（北京时间）').fill(reminder)
    await btn(seller, '保存跟进').click()
    await expect(item).toContainText('有意向')
    await expect(item).toContainText('下次联系')
    await desk.reload()
    await expect(row).toContainText('有意向')
    console.log('交接核对 · 复验会话')
    await fits(seller)
    await seller.bringToFront()
    await seller.clock.install()
    await seller.reload()
    await item.click()
    await seller.getByLabel('跟进内容').fill('待核验的合成草稿')
    const pulse = seller.waitForResponse(sales + '/access')
    await seller.clock.fastForward(16000)
    const verified = await pulse
    expect(verified.status()).toBe(200)
    expect((await verified.json()).allowed).toBe(true)
    await seller.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())))
    await expect(seller.getByLabel('跟进内容')).toHaveValue('待核验的合成草稿')
    console.log('交接核对 · 停用销售')
    const stop = await desk.request.post(sales, {
      headers,
      data: { op: 'disable', owner, confirmed: true },
    })
    expect(stop.status()).toBe(200)
    await seller.clock.fastForward(16000)
    await expect(btn(seller, '登录')).toBeVisible()
    await expect(seller.locator('body')).not.toContainText(company)
    expect((await seller.request.get(sales)).status()).toBe(401)
    expect(db.count('SELECT count(*) n FROM sales_leads WHERE owner IS NULL')).toBe(1)
    expect(db.count('SELECT count(*) n FROM public_costs')).toBe(3)
    expect(db.count('SELECT count(*) n FROM supplier_receipts WHERE simulated=1')).toBe(3)
  } finally {
    console.log('交接核对 · 释放隔离服务')
    await Promise.all([seller.close(), desk.close()])
    await closeBrowserFixture(api)
    db.close()
    process.env = env
  }
})
