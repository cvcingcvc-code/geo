import { closeBrowserFixture } from './rc-server'
import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { Store } from '../server/db'
import { createAccount } from '../server/auth'
import { buildApp } from '../server/app'
import { btn, fits, openPage } from './browser'

test('两个独立的正式账号从建档、授权到客户访问、撤销与重新授权', async ({ page: p, browser }) => {
  test.setTimeout(120000)
  const db = new Store('live', ':memory:')
  const password = randomUUID(),
    customerPassword = randomUUID()
  const admin = await createAccount(db, 'team.admin', '模拟管理员', password, true)
  const api = await buildApp(db)
  const origin = await api.listen({ port: 0, host: '127.0.0.1' })
  const client = await browser.newPage({ viewport: p.viewportSize() })
  const login = async (q: Page, name: string, secret: string) => {
    await q.goto(origin + '/login')
    await q.getByPlaceholder('请输入登录账号').fill(name)
    await q.getByPlaceholder('请输入密码').fill(secret)
    await btn(q, '登录').click()
  }
  const create = async (name: string) => {
    await btn(p, '新建企业').click()
    await p.getByLabel('企业名称').fill(name)
    await btn(p, '创建企业').click()
    await expect(p.locator('.switcher')).toContainText(name)
    await expect(p.locator('dialog')).toHaveCount(0)
    await openPage(p, '企业管理')
  }
  try {
    await login(p, admin.username, password)
    await expect(p.getByText('创建第一家企业')).toBeVisible()
    const menu = p.locator('.sidebar nav button')
    await expect(menu).toHaveCount(15)
    await expect(menu.filter({ hasText: '检测中心' })).toBeDisabled()
    await expect(p.getByText('运营演练', { exact: true })).toHaveCount(0)
    await fits(p)
    for (const [path, title] of [
      ['/quick', '能找到你的企业吗'],
      ['/sales', '销售管理'],
      ['/entitlements', '服务与合同权益'],
      ['/control', '全站费用控制'],
    ]) {
      const link = p.locator('.setup-links a[href="' + path + '"]')
      await expect(link).toBeVisible()
      await link.click()
      await expect(p.locator('h1')).toContainText(title)
      await p.goto(origin + '/login')
      await expect(p.getByText('创建第一家企业')).toBeVisible()
    }
    await create('未授权的模拟企业甲')
    await expect(menu.filter({ hasText: '检测中心' })).toBeEnabled()
    await expect(p.locator('.setup-links')).toHaveCount(0)
    await create('允许访问的模拟企业乙')
    await btn(p, '添加成员').click()
    await p.getByLabel('登录账号').fill('client.test')
    await p.getByLabel('姓名或称呼').fill('模拟企业客户')
    await p.getByLabel('初始密码').fill(customerPassword)
    await btn(p, '创建账号').click()
    await expect(p.locator('dialog')).toHaveCount(0)
    await expect(p.getByText('client.test')).toBeVisible()
    await login(client, 'client.test', customerPassword)
    await expect(client.locator('.switcher')).toContainText('允许访问的模拟企业乙')
    await expect(client.getByText('尚未检测', { exact: true }).first()).toBeVisible()
    await client.locator('.switcher').click()
    await expect(client.getByText('未授权的模拟企业甲')).toHaveCount(0)
    await expect(btn(client, '新建企业')).toHaveCount(0)
    await client.locator('.switcher').click()
    await openPage(client, '企业管理')
    await expect(btn(client, '添加成员')).toHaveCount(0)
    await expect(client.getByText('允许访问的模拟企业乙').last()).toBeVisible()
    await fits(client)
    p.once('dialog', (d) => d.accept())
    await btn(p, '撤销').click()
    await expect(p.getByText('client.test')).toHaveCount(0)
    await client.reload()
    await expect(btn(client, '登录')).toBeVisible()
    await expect(client.getByText('允许访问的模拟企业乙')).toHaveCount(0)
    await login(client, 'client.test', customerPassword)
    await expect(client.getByText('暂无可访问的企业')).toBeVisible()
    await expect(client.locator('.setup-links, .sidebar nav button')).toHaveCount(0)
    await btn(p, '添加成员').click()
    await p.getByLabel('账号来源').selectOption('existing')
    await p.getByLabel('登录账号').fill('client.test')
    await p.getByLabel('已核实账号身份').check()
    await btn(p, '授权此账号').click()
    await expect(p.getByText('client.test')).toBeVisible()
    await client.reload()
    await expect(client.locator('.switcher')).toContainText('允许访问的模拟企业乙')
    await fits(client)
  } finally {
    await client.close()
    await closeBrowserFixture(api)
    db.close()
  }
})
