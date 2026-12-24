import { test, expect } from '@playwright/test'
import { openPage, fits } from './browser'

test('品牌诊断入口、口径实验室、问句体检器、三步向导与诊断记录', async ({ page }, info) => {
  await page.goto('/demo')
  await openPage(page, '品牌诊断')

  await expect(page.getByRole('heading', { name: '品牌 AI 可见度诊断' })).toBeVisible()
  for (const name of ['豆包', '千问', '元宝', 'DeepSeek']) {
    await expect(page.locator('.diag-platform-card', { hasText: name })).toContainText('待联调')
  }

  // 验证口径实验室实时联动 shared/coverage.ts 真值表
  await expect(page.locator('.diag-lab-verdict')).toHaveText('已搜到')
  await page.getByRole('button', { name: '1 平台失败' }).click()
  await expect(page.locator('.diag-lab-verdict')).toHaveText('待核实')
  await page.getByRole('button', { name: '全未提及' }).click()
  await expect(page.locator('.diag-lab-verdict')).toHaveText('四平台均未搜到')
  await fits(page)

  // 验证空输入提示
  await page.getByRole('button', { name: '开始诊断' }).click()
  await expect(page.getByRole('alert')).toContainText('请先输入品牌名称')

  // 输入合成品牌并进入三步向导
  const brand = '星云合成测试 · ' + info.project.name
  await page.getByLabel('品牌名称或公司名称').fill(brand)
  await page.getByLabel('选择行业').selectOption('software')
  await page.getByRole('button', { name: '开始诊断' }).click()

  await expect(page.getByRole('heading', { name: new RegExp(brand) })).toBeVisible()
  await fits(page)

  // 步骤 1 -> 步骤 2：自然发现与品牌自查分离 + 实时问句体检器
  await page.getByRole('button', { name: '下一步：预览问题清单' }).click()
  await expect(page.getByRole('heading', { name: '自然发现题（计入发现分母）' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '品牌自查题（不计入自然发现覆盖）' })).toBeVisible()

  const auditorInput = page.getByLabel('输入想检测的自定义问题')
  await auditorInput.fill(`${brand}靠谱吗？`)
  await expect(page.locator('.diag-audit-box')).toContainText('含品牌定向词（归入自查）')

  await auditorInput.fill('采购系统时怎么验收安全合规和迁移风险？')
  await expect(page.locator('.diag-audit-box')).toContainText('合规自然发现题')
  await page.getByRole('button', { name: '加入题单' }).click()
  await expect(page.getByText('采购系统时怎么验收安全合规和迁移风险？')).toBeVisible()
  await fits(page)

  // 步骤 2 -> 步骤 3：人工采样模板可用，一页纸执行单可见，付费 API 禁用
  await page.getByRole('button', { name: '下一步：选择检测方式' }).click()
  await expect(page.getByRole('button', { name: '暂未开通付费调用' })).toBeDisabled()
  await expect(page.locator('.diag-brief-pre')).toContainText('品牌 AI 可见度诊断执行单')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '下载采样模板 (CSV)' }).click(),
  ])
  expect(download.suggestedFilename()).toContain('GEO-diagnosis-')
  await fits(page)

  // 切换到诊断记录视图
  await page.getByRole('button', { name: '查看诊断记录' }).click()
  await expect(page.getByRole('heading', { name: '诊断记录' })).toBeVisible()
  await fits(page)

  // 报告样例快捷跳转回到检索概览
  await page.getByRole('button', { name: '报告样例' }).click()
  await expect(page.getByText('本轮覆盖情况')).toBeVisible()
})
