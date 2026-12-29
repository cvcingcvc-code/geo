import { closeBrowserFixture } from './rc-server'
import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { Store } from '../server/db'
import { access, createAccount, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard } from '../server/services/rounds'
import { demand, q11 } from './helpers'
import { btn, fits } from './browser'

test('临时正式库密码登录，受限响应不会写入浏览器持久存储或页面', async ({ page }) => {
  const db = new Store('live', ':memory:')
  const password = randomUUID()
  const admin = await createAccount(db, 'audit.test', '测试管理员', password, true)
  const customer = insertUser(db, 'review.test', '合成客户', null)
  const api = await buildApp(db)
  const origin = await api.listen({ port: 0, host: '127.0.0.1' })
  const messages: string[] = []
  page.on('pageerror', (e) => messages.push(e.message))
  page.on('console', (m) => messages.push(m.text()))
  try {
    await page.goto(origin + '/login')
    await expect(btn(page, '管理员体验')).toHaveCount(0)
    await page.getByPlaceholder('请输入登录账号').fill(admin.username)
    await page.getByPlaceholder('请输入密码').fill(password)
    await btn(page, '登录').click()
    await expect(page.locator('button.switcher')).toHaveText('选择企业')
    await fits(page)
    const pid = createProject(db, admin, { name: '合成材料权限验证' })
    db.run('INSERT INTO members VALUES(?,?,?)', pid, customer.id, 'customer')
    const ctx = access(db, admin, pid)
    addQuestion(ctx, q11)
    transition(ctx, { qid: q11.qid, action: 'link', demand: material(ctx, demand) })
    transition(ctx, { qid: q11.qid, action: 'approve', reason: '单独采购问题' })
    transition(access(db, customer, pid), { qid: q11.qid, action: 'confirm', entry: 'app' })
    const rid = startRound(ctx, { entry: 'app' })
    const cell = dashboard(ctx, 'app', rid).rows[0].meta.yuanbao.id
    await page.reload()
    await expect(page.locator('.matrix')).toBeVisible()
    const marker = 'RESTRICTED_' + randomUUID()
    const reply = await page.evaluate(
      async ({ pid, cell, marker, request }) => {
        const result = await fetch('/api/projects/' + pid + '/actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-geo-request': '1' },
          body: JSON.stringify({
            request,
            action: '提交检测',
            data: { cell, body: marker, network: marker, fresh: true, complete: true, attachment: marker },
          }),
        })
        const view = await fetch('/api/projects/' + pid + '/cells/' + cell)
        return {
          status: result.status,
          body: await result.text(),
          view: await view.json(),
          cache: view.headers.get('Cache-Control'),
        }
      },
      { pid, cell, marker, request: randomUUID() },
    )
    expect(reply.status).toBe(200)
    expect(reply.view.cell.verdict).toBe('UNKNOWN')
    expect(reply.view.attempts[0].proof).toBeNull()
    expect(reply.cache).toContain('no-store')
    expect(JSON.stringify(reply)).not.toContain(marker)
    await page.reload()
    await expect(page.locator('.matrix')).toBeVisible()
    const snapshot = await page.evaluate(async () => ({
      html: document.body.outerHTML,
      cookies: document.cookie,
      local: { ...localStorage },
      session: { ...sessionStorage },
      cache: await caches.keys(),
      databases: await indexedDB.databases(),
      workers: (await navigator.serviceWorker.getRegistrations()).length,
      resources: performance.getEntriesByType('resource').map((r) => r.name),
    }))
    expect(snapshot.cookies).toBe('')
    expect(snapshot.cache).toEqual([])
    expect(snapshot.databases).toEqual([])
    expect(snapshot.workers).toBe(0)
    expect(JSON.stringify([snapshot, messages])).not.toContain(marker)
    await btn(page, '账号与角色').click()
    await expect(btn(page, '切换为客户')).toHaveCount(0)
    await btn(page, '修改密码').click()
    const nextPassword = randomUUID()
    await page.locator('[name=current]').fill(password)
    await page.locator('[name=password]').fill(nextPassword)
    await page.locator('[name=again]').fill(nextPassword)
    // 修改密码涉及密码校验与重新散列。先核实服务端成功并完成跳转，再单独验证登录页。
    const returnToLogin = async (name: string, endpoint: string) => {
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url() === origin + endpoint && r.request().method() === 'POST'),
        page.waitForURL(origin + '/login'),
        btn(page, name).click(),
      ])
      expect(response.status()).toBe(200)
      await expect(btn(page, '登录')).toBeVisible()
      const fresh = await page.request.get(origin + '/api/session')
      expect(fresh.status()).toBe(200)
      expect((await fresh.json()).user).toBeNull()
    }
    await returnToLogin('更新并重新登录', '/api/account/password')
    await page.getByPlaceholder('请输入登录账号').fill(admin.username)
    await page.getByPlaceholder('请输入密码').fill(nextPassword)
    await btn(page, '登录').click()
    await expect(page.locator('.matrix')).toBeVisible()
    await btn(page, '账号与角色').click()
    await returnToLogin('退出登录', '/api/logout')
    await fits(page)
  } finally {
    await closeBrowserFixture(api)
    db.close()
  }
})
