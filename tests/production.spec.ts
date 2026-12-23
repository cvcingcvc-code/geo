import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { parse } from 'csv-parse/sync'
import { btn, fits, openPage, gotoWorkspace, switchTo } from './browser'

test('生产排期 · 合成记录中的 30 项候选、检查证据、调整负责人、导出清单和只读审核', async ({
  page: p,
}, info) => {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await gotoWorkspace(p)
  await openPage(p, '批量生产')
  await btn(p, '30 篇').click()
  const modal = p.locator('dialog')
  await modal.getByLabel('选题来源').selectOption('candidates')
  await modal.getByLabel('目标渠道').selectOption('百度百家号')
  await modal.getByLabel('内容类型').selectOption('职场知识')
  await modal.getByLabel('负责人').fill(info.project.name + ' · 内容运营')
  await fits(p)
  await btn(p, '创建批次').click()
  await expect(modal).toHaveCount(0, { timeout: 18000 })
  await expect(p.locator('.production-task')).toHaveCount(15)
  await expect(p.locator('.production-stats')).toContainText('待补充30')
  await fits(p)
  await btn(p, '下一页').click()
  await btn(p, '查看任务').first().click()
  await expect(modal).toContainText('客户疑问')
  await expect(modal).toContainText('未关联正式检测')
  await expect(modal).toContainText('核对候选问题')
  await btn(p, '关闭').click()
  await btn(p, '调整排期').click()
  await modal.getByLabel('负责人').fill('新编辑')
  await modal.getByLabel('排期跨度').fill('7')
  await btn(p, '确认排期').click()
  await expect(p.locator('.production-task').first()).toContainText('新编辑')
  await btn(p, '导出清单与稿件').click()
  const [zip] = await Promise.all([p.waitForEvent('download'), btn(p, '下载 ZIP').click()])
  const files = unzipSync(readFileSync(await zip.path()))
  expect(Object.keys(files)).toEqual(['内部排期与发布清单.csv'])
  const lines = parse(strFromU8(files['内部排期与发布清单.csv']), { bom: true }) as string[][]
  expect(lines).toHaveLength(31)
  expect(lines[1][7]).toBe('百度百家号')
  expect(new Set(lines.slice(1).map((row) => row[8])).size).toBe(7)
  await expect(modal).toHaveCount(0)
  await switchTo(p, '审核人')
  await openPage(p, '批量生产')
  await expect(btn(p, '新建批次')).toHaveCount(0)
  await expect(btn(p, '导出清单与稿件')).toHaveCount(0)
  await expect(p.locator('.production-task')).toHaveCount(15)
  await fits(p)
  expect(errors).toEqual([])
})
