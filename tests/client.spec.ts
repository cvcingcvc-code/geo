import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parse } from 'csv-parse/sync'
import { btn, gotoWorkspace, openPage, switchTo, fits } from './browser'
test('客户抽查、核查原文、提交异议、导出 68 条与重置', async ({ page: p }, info) => {
  await gotoWorkspace(p)
  await switchTo(p, '客户')
  await expect(p.locator('.donut b')).toHaveText('68')
  await fits(p)
  await p.locator('.donut').click()
  await expect(p.locator('.filter-summary')).toContainText('当前筛选 68 条 / 本期 150 条')
  if (info.project.name === 'mobile') await p.locator('.mobile-item>button').first().click()
  await btn(p, 'S001 豆包 搜到').click()
  await expect(p.locator('dialog .answer')).toContainText('青岚数字科技')
  await btn(p, '提交不一致').click()
  await p.getByLabel('差异说明').fill('模拟复问未见同样描述，请核实。')
  await btn(p, '提交异议').click()
  await expect(p.locator('dialog')).toContainText('待复核')
  await btn(p, '关闭').click()
  await expect(p.locator('.filter-summary')).toContainText('68 条')
  await btn(p, '导出报告').click()
  const download = p.waitForEvent('download')
  await p.getByRole('button', { name: /CSV 表格/ }).click()
  const f = await download
  const result = parse(await readFile(await f.path()), { bom: true, columns: true }) as {
    问题ID: string
    报告范围: string
  }[]
  expect(result.length).toBe(68)
  expect(result[0].问题ID).toBe('S001')
  expect(result.at(-1)?.问题ID).toBe('S068')
  expect(result[0].报告范围).toContain('筛选')
  await btn(p, '关闭').click()
  await btn(p, '抽查 10 条').click()
  await expect(p.locator('.filter-summary')).toContainText('当前筛选 10 条 / 本期 150 条')
  await fits(p)
  await btn(p, '重置筛选').click()
  await expect(p.locator('.filter-summary')).toHaveCount(0)
  await p.locator('.change-segments button').last().click()
  await expect(p.locator('.filter-summary')).toContainText('当前筛选 2 条 / 本期 150 条')
  await openPage(p, '客户交付')
  await expect(p.getByText('检测异议', { exact: true })).toBeVisible()
  await fits(p)
})
