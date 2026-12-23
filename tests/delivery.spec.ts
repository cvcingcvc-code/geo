import { test, expect, type Download } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { readSheet } from 'read-excel-file/node'
import { btn, gotoWorkspace, openPage, fits } from './browser'
async function bytes(download: Download) {
  const path = await download.path()
  expect(await download.failure()).toBeNull()
  return readFile(path!)
}
test('检测中心与本轮交付一致，下载工作簿及服务周期全包并读回', async ({ page }) => {
  await gotoWorkspace(page)
  await openPage(page, '检测中心')
  await expect(page.locator('.sp-metrics')).toContainText('580 / 600')
  await expect(page.getByRole('progressbar')).toHaveCount(4)
  await fits(page)
  await openPage(page, '客户交付')
  await btn(page, '导出报告').click()
  const d = page.getByRole('dialog')
  await d.getByLabel('交付周期').selectOption('service')
  const grab = async (name: RegExp) => {
    const p = page.waitForEvent('download', { timeout: 60000 })
    await d.getByRole('button', { name }).click()
    return bytes(await p)
  }
  const xlsx = await grab(/^Excel 工作簿/)
  expect((await readSheet(xlsx, '逐题覆盖')).length).toBe(151)
  const files = unzipSync(await grab(/^一键交付/))
  expect(strFromU8(files['report.pdf'].slice(0, 5))).toBe('%PDF-')
  expect(strFromU8(files['gained.csv']).trim().split('\n')).toHaveLength(11)
  expect(strFromU8(files['lost.csv']).trim().split('\n')).toHaveLength(3)
  expect((await readSheet(Buffer.from(files['report.xlsx']), '逐题覆盖'))[150][0]).toBe('S150')
  await fits(page)
})
