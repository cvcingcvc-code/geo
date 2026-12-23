import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parse } from 'csv-parse/sync'
import { browserRequest, btn, gotoWorkspace, openPage, fits, switchTo } from './browser'

test('多客户跟进表按名称与覆盖流失筛选，客户无导出权限', async ({ page: p }) => {
  await gotoWorkspace(p)
  await openPage(p, '企业管理')
  await btn(p, '多客户运营总览').click()
  await p.getByPlaceholder('搜索企业名称').fill('青岚')
  await p.getByLabel('风险筛选').selectOption('loss')
  await expect(p.locator('.pf-project')).toHaveCount(1)
  const task = p.waitForEvent('download')
  await btn(p, '导出跟进表').click()
  const file = await task
  expect(file.suggestedFilename()).toMatch(/运营跟进-.+-1家\.csv/)
  const rows = parse(await readFile(await file.path()), { columns: true, bom: true }) as Record<
    string,
    string
  >[]
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({
    企业: '青岚数字科技',
    检测入口: '模拟演示',
    已覆盖: '68',
    累计净新增: '8',
    累计丢失: '2',
  })
  expect(rows[0]['建议行动']).toContain('抽查丢失问题')
  await p.getByLabel('风险筛选').selectOption('delivery')
  await expect(btn(p, '导出跟进表')).toBeDisabled()
  await fits(p)
  await switchTo(p, '客户')
  const id = rows[0]['企业编号']
  const result = await browserRequest(p, '/api/projects/' + id + '/portfolio/demo', {
    method: 'POST',
    headers: { 'X-Geo-Request': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [id], filter: 'loss', term: '青岚' }),
  })
  expect(result.status).toBe(403)
})
