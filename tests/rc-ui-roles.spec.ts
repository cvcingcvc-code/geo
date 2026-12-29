import { closeBrowserFixture } from './rc-server'
import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { access, createAccount, delegate, insertUser } from '../server/auth'
import { Store } from '../server/db'
import { createProject } from '../server/services/enterprise'
import { btn, fits, openPage } from './browser'

test('企业管理员可管理现有项目，建档入口与服务端角色一致，恢复运营权限后可建档', async ({ page }) => {
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  try {
    const admin = insertUser(db, 'rc.owner', '合成平台管理员', null, true)
    const password = randomUUID()
    const staff = await createAccount(db, 'rc.staff', '合成工作人员', password)
    const first = '合成明州工业设备有限公司'
    const second = '合成谷城企业管理有限公司'
    const pid = createProject(db, admin, { name: first })
    db.run("INSERT INTO members VALUES(?,?,'operator')", pid, staff.id)
    const owner = access(db, admin, pid)
    delegate(owner, { id: staff.id, enabled: true })
    const origin = await api.listen({ host: '127.0.0.1', port: 0 })
    const headers = { 'X-Geo-Request': '1' }
    async function login() {
      const data = { username: staff.username, password }
      const response = await page.request.post(origin + '/api/login', { headers, data })
      expect(response.ok()).toBe(true)
      await page.goto(origin + '/')
      await expect(page.locator('.switcher')).toContainText(first)
    }
    await login()
    await page.locator('.switcher').click()
    await expect(page.locator('.company-menu .dropdown')).toBeVisible()
    await expect(btn(page, '新建企业')).toHaveCount(0)
    await page.locator('.switcher').click()
    await openPage(page, '企业管理')
    await expect(page.getByText(/企业管理授权仅适用于已有企业/)).toBeVisible()
    await expect(btn(page, '添加成员')).toBeVisible()
    await expect(btn(page, '编辑')).toBeVisible()
    await expect(btn(page, '新建企业')).toHaveCount(0)
    await openPage(page, '品牌诊断')
    await page.getByLabel('品牌名称或公司名称').fill(second)
    await page.getByLabel('选择行业').selectOption('software')
    await btn(page, '开始诊断').click()
    await btn(page, '下一步：预览问题清单').click()
    await btn(page, '下一步：选择检测方式').click()
    await expect(page.getByText(/当前可核对采样计划/)).toBeVisible()
    await expect(btn(page, '创建企业并进入词库')).toHaveCount(0)
    await fits(page)
    const denied = await page.request.post(origin + '/api/projects', { headers, data: { name: second } })
    expect(denied.status()).toBe(403)
    expect(db.count('SELECT count(*) n FROM projects')).toBe(1)
    delegate(owner, { id: staff.id, enabled: false })
    await page.reload()
    await expect(btn(page, '登录')).toBeVisible()
    await login()
    await openPage(page, '企业管理')
    await expect(btn(page, '添加成员')).toHaveCount(0)
    await btn(page, '新建企业').click()
    const form = page.getByRole('dialog')
    await form.getByLabel('企业名称').fill(second)
    await btn(page, '创建企业').click()
    await expect(form).toHaveCount(0)
    await expect(page.locator('.switcher')).toContainText(second)
    expect(db.count('SELECT count(*) n FROM projects')).toBe(2)
    await fits(page)
  } finally {
    await closeBrowserFixture(api)
    db.close()
  }
})
