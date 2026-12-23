import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { browserRequest, btn, openPage, createOrg, switchTo, fits } from './browser'
import type { Workspace } from '../server/commands'
import { demand, q11 } from './helpers'

test('浏览器逐题变更、客户签认和撤销分享均保留原封存报告', async ({ page: p }, info) => {
  await createOrg(p, '合同变更 · ' + info.project.name, '1')
  const pid = new URLSearchParams(new URL(p.url()).hash.slice(1)).get('pid')!
  const path = '/api/projects/' + pid
  const call = async (action: string, data: unknown) => {
    const res = await browserRequest(p, path + '/actions', {
      method: 'POST',
      headers: { 'x-geo-request': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ action, request: randomUUID(), data }),
    })
    if (!res.ok) throw new Error(res.text)
    return (JSON.parse(res.text) as { id: string }).id
  }
  const view = async () => {
    const res = await browserRequest(p, path)
    if (!res.ok) throw new Error(res.text)
    return JSON.parse(res.text) as Workspace
  }
  await switchTo(p, '运营')
  for (const q of [q11, { qid: 'N012', text: '如何核实交付记录的授权？', topic: '交付' }]) {
    await call('添加候选', q)
    const id = await call('录入资料', { ...demand, content: q.text })
    await call('词条处理', { qid: q.qid, action: 'link', demand: id })
    await call('词条处理', { qid: q.qid, action: 'approve', reason: '原始询盘与业务差异已核实' })
  }
  await call('录入资料', {
    ...demand,
    kind: 'supply',
    category: '企业文件',
    content: '续约改为核验交付记录',
    locator: '合成变更单 02',
  })
  await switchTo(p, '客户')
  await call('词条处理', { qid: 'Q011', action: 'confirm' })
  await switchTo(p, '运营')
  const rid = await call('冻结并检测', { entry: 'demo', serviceBefore: true })
  await switchTo(p, '审核人')
  await call('封存报告', { rid })
  await switchTo(p, '运营')
  await openPage(p, '智能词库')
  await btn(p, '下期变更').click()
  const modal = p.getByRole('dialog')
  await modal.getByText('发起换题申请').click()
  await modal.locator('[name=reason]').fill('合成合同续约后改为交付授权核对')
  await modal.getByRole('checkbox').check()
  await btn(p, '提交客户签认').click()
  await expect(modal).toContainText('待客户签认')
  await btn(p, '关闭').click()
  await switchTo(p, '客户')
  await p.getByRole('button', { name: /下期变更/ }).click()
  await expect(modal).toContainText('合成变更单 02')
  await modal.locator('[name=action]').selectOption('accept')
  await modal.locator('[name=reply]').fill('核对无误，同意下期更换')
  await modal.getByRole('checkbox').check()
  await btn(p, '提交签认意见').click()
  await expect(modal).toContainText('已生效')
  await btn(p, '关闭').click()
  await expect(p.locator('.record').filter({ hasText: 'Q011' })).toContainText('历史签认')
  await expect(p.locator('.record').filter({ hasText: 'N012' })).toContainText('已确认')
  await fits(p)
  await switchTo(p, '运营')
  await openPage(p, '客户交付')
  await btn(p, '创建分享').click()
  await btn(p, '生成链接').click()
  await expect(btn(p, '复制分享链接')).toBeVisible()
  const share = (await view()).shares[0].id
  const url =
    '/demo#' +
    new URLSearchParams({ pid, entry: 'demo', page: 'reports', round: rid, focus: 'share-' + share })
  await p.goto(url)
  await expect(p.locator('main')).toContainText('Q011')
  await expect(p.locator('main')).not.toContainText('N012')
  await expect(btn(p, '打印报告')).toBeVisible()
  await expect(p.locator('.report-brief')).toContainText('本轮变化')
  const active = await call('创建分享', { report: (await view()).shares[0].report, days: 1 })
  await p.goto(url.replace(share, active))
  await expect(btn(p, '打印报告')).toBeVisible()
  await call('撤销分享', { id: active })
  await p.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(p.locator('main')).toContainText('分享已过期、被撤销或无权访问')
  await expect(btn(p, '打印报告')).toHaveCount(0)
  await expect(p.locator('main')).not.toContainText('Q011')
  await openPage(p, '客户交付')
  await btn(p, '撤销').click()
  await expect(p.locator('main')).toContainText('已撤销')
  await p.goto(url)
  await expect(p.locator('main')).toContainText('分享已过期、被撤销或无权访问')
  expect((await view()).round!.id).toBe(rid)
  expect((await view()).consents).toEqual(['N012'])
  await fits(p)
})
