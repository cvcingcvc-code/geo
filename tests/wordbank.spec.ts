import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { parse } from 'csv-parse/sync'
import { btn, createOrg, gotoWorkspace, openPage, switchTo, fits } from './browser'
import { readWordbook } from '../shared/wordbank-files'

test('博百家职场 · 独立演示项目、计划排期与四平台任务可追溯', async ({ page: p }) => {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await gotoWorkspace(p)
  await openPage(p, '批量词库')
  await btn(p, '进入职场专项').click()
  await expect(p.locator('.switcher')).toContainText('博百家职场', { timeout: 25000 })
  const metric = (label: string) => p.locator('.wb-metrics button').filter({ hasText: label })
  for (const [label, n] of Object.entries({
    全部问题: 1000,
    规则去重后: 1000,
    高价值候选: 300,
    首批重点: 150,
    已确认: 0,
    文章选题: 100,
    排期天数: 30,
    计划采样格: 600,
    有效探索采样: 0,
  })) {
    await expect(metric(label).locator('strong')).toHaveText(String(n))
  }
  await fits(p)
  await metric('首批重点').click()
  await expect(p.locator('.wb-list h2')).toContainText('150 条')
  const download = p.waitForEvent('download')
  await btn(p, '导出 CSV').click()
  const list = parse(readFileSync(await (await download).path()), { bom: true })
  expect(list.length).toBe(151)
  expect(new Set(list.slice(1).map((r: string[]) => r[0])).size).toBe(150)
  await metric('排期天数').click()
  const dialog = p.getByRole('dialog')
  await expect(dialog).toContainText('内容排期 · 30')
  await dialog.getByRole('button', { name: '1', exact: true }).click()
  await expect(dialog).toContainText('第 1 天选题 · 4')
  await expect(dialog).toContainText('百度百家号')
  await btn(p, '关闭').click()
  await metric('计划采样格').click()
  await expect(dialog).toContainText('探索采样计划 · 600')
  await expect(dialog).toContainText('待核实')
  await btn(p, '关闭').click()
  await p.locator('.wb-report summary').click()
  await metric('已生成文章').click()
  await expect(dialog).toContainText('暂无符合条件的记录')
  await btn(p, '关闭').click()
  await btn(p, '按选题建立生产批次').click()
  await expect(dialog).toContainText('新建生产批次')
  await expect(dialog.locator('[name="channel"]')).toHaveValue('百度百家号')
  expect(errors).toEqual([])
})

test('批量词库 · Excel 导出与导入、自动归并、批量编辑和版本', async ({ page: p }, info) => {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await createOrg(p, '词库流程演练 ' + info.project.name)
  await openPage(p, '批量词库')
  await btn(p, '批量拓词').click()
  const dialog = p.getByRole('dialog')
  await dialog.locator('[name="size"]').selectOption('100')
  await dialog.locator('[name="product"]').fill('检索工具')
  await btn(p, '生成候选').click()
  await expect(dialog).toHaveCount(0)
  await expect(p.locator('.wb-summary')).toContainText('100')
  await expect(p.locator('.wb-table tbody tr')).toHaveCount(25)
  await fits(p)
  await p.getByLabel('问题状态').selectOption('candidate')
  await p.getByLabel('选择本页').check()
  await btn(p, '批量修改').click()
  await dialog.getByLabel('新主题').fill('产品选型复核')
  await dialog.getByLabel('修改原因').fill('合成资料的主题调整')
  await btn(p, '保存修改').click()
  await expect(p.locator('.wb-list h2')).toContainText('V2')
  await expect(p.locator('.wb-table tbody tr').first()).toContainText('产品选型复核')
  const download = p.waitForEvent('download')
  await btn(p, '导出 Excel').click()
  const file = await download
  const buffer = readFileSync(await file.path())
  const csv = await readWordbook(Uint8Array.from(buffer).buffer)
  expect(parse(csv, { bom: true }).length).toBe(26)
  await btn(p, '批量导入').click()
  await dialog.locator('input[type=file]').setInputFiles({
    name: '词单.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  })
  await btn(p, '开始导入').click()
  await expect(p.locator('.wb-list')).toContainText('跳过 25 条')
  await btn(p, '批量导入').click()
  await dialog.locator('input[type=file]').setInputFiles({
    name: '样本.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('问题ID,标准问句\nJ001,如何写简历？\nJ002,简历怎么写？'),
  })
  await btn(p, '开始导入').click()
  await expect(p.locator('.wb-list')).toContainText('同义变体 1 条')
  await btn(p, '版本记录').click()
  await expect(dialog.locator('.list-row')).toHaveCount(4)
  await btn(p, '关闭').click()
  await btn(p, 'J001').click()
  await expect(dialog).toContainText('不计数的变体')
  await fits(p)
  expect(errors).toEqual([])
})

test('询盘原文到独立签认 · 运营核验和客户签认分开操作', async ({ page: p }, info) => {
  await createOrg(p, '独立签认演练 ' + info.project.name, '2')
  await switchTo(p, '运营')
  await openPage(p, '市场调研')
  await btn(p, '录入资料').first().click()
  const dialog = p.getByRole('dialog')
  await dialog.locator('[name="kind"]').selectOption('demand')
  await dialog.locator('input[name="bulk"]').check()
  for (const [name, v] of Object.entries({
    locator: '合成咨询记录',
    unit: '独立会话',
    dedup: '按问题去重',
    permission: '合成测试',
    content: '项目交付时如何核验技术文档？\n申请报价时需要准备哪些资料？',
  }))
    await dialog.locator('[name="' + name + '"]').fill(v)
  await dialog.locator('input[name="agreed"]').check()
  await btn(p, '保存资料').click()
  await expect(dialog).toHaveCount(0)
  await openPage(p, '批量词库')
  await btn(p, '提取询盘').click()
  await expect(dialog.locator('.wb-proof')).toHaveCount(2)
  await dialog.getByRole('button', { name: '选择本页' }).click()
  await dialog.locator('input[name="consent"]').check()
  await btn(p, '提取所选询盘').click()
  await expect(dialog).toHaveCount(0)
  await expect(p.locator('.wb-table tbody tr')).toHaveCount(2)
  await p.getByLabel('选择本页').check()
  await btn(p, '去重复核').click()
  await dialog.locator('[name="reason"]').fill('一个是交付验收，一个是报价准备')
  await dialog.getByRole('checkbox').check()
  await btn(p, '提交客户复核').click()
  await expect(dialog).toHaveCount(0)
  await expect(p.locator('.wb-table tbody')).toContainText('待客户选择')
  await openPage(p, '智能词库')
  await expect(btn(p, '批量签认')).toHaveCount(0)
  await switchTo(p, '客户')
  await btn(p, '批量签认').click()
  await expect(dialog).toContainText('合成咨询记录')
  await dialog.getByRole('button', { name: '选择本页' }).click()
  await dialog.locator('input[name="consent"]').check()
  await btn(p, '确认所选问题').click()
  await expect(dialog).toHaveCount(0)
  await expect(p.locator('.page-title')).toContainText('已纳入 2 / 2')
  await fits(p)
})
