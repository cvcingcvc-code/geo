import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { parse } from 'csv-parse/sync'
import { btn, createOrg, openPage, switchTo, fits } from './browser'
test('Q011 · 从客户询盘到交付', async ({ page: p }, info) => {
  test.setTimeout(180000)
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await createOrg(
    p,
    '晴桥咨询 · ' + (info.project.name === 'desktop' ? '签认与复测演练' : '移动端复测演练'),
  )
  await switchTo(p, '运营')
  await openPage(p, '智能词库')
  for (let i = 0; i < 2; i++) {
    await btn(p, '导入候选').click()
    await p.locator('input[type=file]').setInputFiles('public/GEO_template.csv')
    await btn(p, '导入 CSV').click()
    await expect(p.locator('.question')).toHaveCount(1)
    await expect(p.locator('dialog')).toHaveCount(0)
  }
  await btn(p, '手工建题').click()
  await p.getByLabel('自然问句').fill('相同意思换个说法要多付费吗')
  await p.getByLabel('主题', { exact: false }).last().fill('报价与计费')
  await btn(p, '添加候选').click()
  await expect(p.getByText('归入 Q011', { exact: false })).toBeVisible()
  await btn(p, '关闭').click()
  await p.locator('.question').filter({ hasText: 'Q011' }).click()
  await expect(p.locator('dialog')).toContainText('待验证')
  await btn(p, '补充需求依据').click()
  const modal = p.locator('dialog').last()
  for (const [k, v] of Object.entries({
    locator: '模拟咨询单 11',
    unit: '独立咨询',
    dedup: '每个会话只统计一次',
    content: '同义问法要不要重复付费？',
    permission: '合成演示，允许项目内展示',
  })) {
    await modal.locator('[name=' + k + ']').fill(v)
  }
  await modal.getByRole('checkbox').check()
  await btn(p, '保存并关联').click()
  await p.getByLabel('人工去重理由').fill('同义改写已合并，关注计价规则')
  await p.getByLabel('已确认需求依据').check()
  await btn(p, '去重通过，提交客户').click()
  await expect(p.locator('dialog')).toContainText('等待客户')
  await btn(p, '关闭').click()
  await switchTo(p, '客户')
  await p.locator('.question').filter({ hasText: 'Q011' }).click()
  await p.getByLabel('已核对需求').check()
  await btn(p, '确认纳入监测').click()
  await expect(p.locator('dialog .tag').first()).toHaveText('已确认')
  await btn(p, '关闭').click()
  await fits(p)
  await switchTo(p, '运营')
  await openPage(p, '检测中心')
  await btn(p, '新建检测').click()
  await p.getByLabel('已核对授权范围').check()
  await btn(p, '冻结词单并发起检测').click()
  await expect(p.getByText('采样清单 · 1 条')).toBeVisible()
  await fits(p)
  for (const platform of ['豆包', '千问', '元宝', 'DeepSeek']) {
    await btn(p, 'Q011 采样 ' + platform).click()
    await p.getByLabel('实际联网依据').fill('模拟检索步骤与结果记录 01')
    await p
      .getByLabel('回答正文')
      .fill('模拟回答：请先明确问题的计价单位，并在合同中说明同义改写的处理方式。')
    await p.getByLabel('实际引用页面').fill('https://guide.example/faq')
    await p.getByLabel('按冻结原问开启').check()
    await p.getByLabel('确认回答完整').check()
    await p.getByLabel('已核实留存权限').check()
    await btn(p, '提交本次记录').click()
    await expect(p.getByText('校验通过')).toBeVisible()
    await btn(p, '关闭').click()
  }
  await switchTo(p, '审核人')
  await btn(p, '封存本轮').click()
  await p.getByLabel('已核查本轮').check()
  await btn(p, '确认封存').click()
  await expect(p.locator('dialog')).toHaveCount(0)
  await openPage(p, '检索概览')
  await expect(p.locator('.legend .NOT_FOUND b')).toHaveText('1')
  await fits(p)
  await switchTo(p, '运营')
  await openPage(p, '市场调研')
  await btn(p, '录入资料').click()
  await p.getByLabel('资料性质').selectOption('supply')
  await p.getByLabel('来源渠道').selectOption('报价页')
  for (const [k, v] of Object.entries({
    locator: 'https://qiao.example/pricing',
    unit: '报价条款',
    dedup: '按生效版本',
    content: '按独立需求计价，同义改写不额外收费。',
    permission: '企业演示专用授权',
  })) {
    await p.locator('dialog [name=' + k + ']').fill(v)
  }
  await p.getByLabel('已核对渠道').check()
  await btn(p, '保存资料').click()
  await btn(p, '新增事实').click()
  await p.getByLabel('事实名称').fill('计价规则')
  await p.getByLabel('事实内容').fill('按独立需求计价，同义改写不额外收费。')
  await p.getByLabel('有效期至').fill('2099-01-01')
  await p.getByLabel('企业已授权').check()
  await btn(p, '提交审核').click()
  await expect(p.locator('dialog')).toHaveCount(0)
  await switchTo(p, '审核人')
  await btn(p, '核实通过').click()
  await expect(p.getByText('已核实', { exact: true })).toBeVisible()
  await switchTo(p, '运营')
  await openPage(p, '优化分析')
  await btn(p, '生成建议').click()
  await expect(p.locator('dialog')).toContainText('四平台均未搜到')
  await p.getByLabel('责任人').fill('演示运营')
  await p.getByLabel('公开资料缺口').fill('尚缺可独立查阅的同义计价问答')
  await p.getByLabel('渠道理由').fill('官网便于采购人员长期核对')
  await p.getByLabel('选题与文章大纲').fill('同义问法的计费边界与合同核对步骤')
  await p.locator('dialog input[name=facts]').check()
  await btn(p, '保存优化决策').click()
  await expect(p.locator('dialog')).toHaveCount(0)
  await openPage(p, '内容生产')
  await btn(p, '按此选题起草').click()
  await btn(p, '生成草稿').click()
  await expect(p.locator('dialog h2').first()).toContainText('文稿详情')
  await expect(p.locator('dialog .prose')).toContainText('按独立需求计价')
  await btn(p, '关闭').click()
  await switchTo(p, '客户')
  await btn(p, '查看文稿').click()
  await p.getByLabel('企业已核对').check()
  await btn(p, '确认企业事实').click()
  await expect(p.locator('dialog')).toContainText('待审核')
  await btn(p, '关闭').click()
  await switchTo(p, '审核人')
  await btn(p, '查看文稿').click()
  await p.getByLabel('已核对原始事实').check()
  await btn(p, '批准文稿').click()
  await expect(p.locator('dialog')).toContainText('已批准')
  await btn(p, '关闭').click()
  await switchTo(p, '运营')
  await btn(p, '查看文稿').click()
  await btn(p, '回填发布记录').click()
  await p.getByLabel('发布网址').fill('https://qiao.example/faq')
  await p.getByLabel('正文位置').fill('同义问法首段')
  await btn(p, '登记人工发布').click()
  await expect(p.getByText('暂无发布后复测计划')).toBeVisible()
  await switchTo(p, '审核人')
  await btn(p, '核验与反查').click()
  await p.getByLabel('核验依据与前后差异').fill('合成页面公开可读，已比对第一段原问及批准版本的所有文字')
  await p.getByLabel('已检查页面').check()
  await p.getByLabel('逐段核对').check()
  await btn(p, '提交页面核验').click()
  await expect(p.getByText(/发布后第 7 天/)).toBeVisible()
  await expect(p.getByText(/发布后第 30 天/)).toBeVisible()
  await fits(p)
  await switchTo(p, '运营')
  await btn(p, '按原配置安排检测').first().click()
  await expect(p.locator('dialog')).toContainText('沿用第 1 轮')
  await expect(p.getByLabel('窗口开始')).toHaveValue(/\d{4}-\d\d-\d\dT\d\d:\d\d/)
  await expect(p.getByLabel('联网策略')).toBeDisabled()
  await btn(p, '取消').click()
  await openPage(p, '检索概览')
  await expect(p.locator('.donut b')).toHaveText('0')
  await openPage(p, '检测中心')
  await btn(p, '新建检测').click()
  await p.getByLabel('已核对授权范围').check()
  await btn(p, '冻结词单并发起检测').click()
  await expect(p.getByText('常规复测', { exact: true })).toBeVisible()
  for (const platform of ['豆包', '千问', '元宝', 'DeepSeek']) {
    await btn(p, 'Q011 采样 ' + platform).click()
    await p.getByLabel('实际联网依据').fill('模拟检索步骤与结果记录 02')
    await p
      .getByLabel('回答正文')
      .fill(
        platform === '千问'
          ? '模拟回答：晴桥服务的说明提到同义改写不另行收费。'
          : '模拟回答：请先明确问题的计价单位。',
      )
    if (platform === '千问') await p.getByLabel('实际引用页面').fill('https://qiao.example/faq')
    await p.getByLabel('按冻结原问开启').check()
    await p.getByLabel('确认回答完整').check()
    await p.getByLabel('已核实留存权限').check()
    await btn(p, '提交本次记录').click()
    await expect(p.getByText('校验通过')).toBeVisible()
    await btn(p, '关闭').click()
  }
  await switchTo(p, '审核人')
  await btn(p, '封存本轮').click()
  await p.getByLabel('已核查本轮').check()
  await btn(p, '确认封存').click()
  await expect(p.locator('dialog')).toHaveCount(0)
  await switchTo(p, '客户')
  await openPage(p, '检索概览')
  await expect(p.locator('.donut b')).toHaveText('1')
  await expect(p.locator('.positive b')).toHaveText('+1')
  await p.reload()
  await expect(p.locator('.positive b')).toHaveText('+1')
  await btn(p, '导出报告').click()
  const wait = p.waitForEvent('download')
  await p.getByRole('button', { name: /中文 PDF/ }).click()
  const file = await wait
  expect(await file.failure()).toBeNull()
  await file.saveAs(info.outputPath('Q011.pdf'))
  const getting = p.waitForEvent('download')
  await p.getByRole('button', { name: /完整交付包/ }).click()
  const packet = await getting
  expect(await packet.failure()).toBeNull()
  await packet.saveAs(info.outputPath('Q011.zip'))
  const files = unzipSync(readFileSync(info.outputPath('Q011.zip')))
  const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']))
  expect(manifest.ids).toEqual(['Q011'])
  expect(manifest.entry).toBe('demo')
  expect(manifest.summary).toMatchObject({ FOUND: 1, valid: 4, net: 1, gap: 149 })
  const rows = (name: string) =>
    parse(files[name + '.csv'], { bom: true, columns: true }) as Record<string, string>[]
  const plans = rows('decisions')
  const dates = new Set(plans.map((x) => x['复测日期']).filter(Boolean))
  expect(dates.size).toBe(2)
  expect(
    plans.some(
      (x) =>
        x['渠道理由'] === '官网便于采购人员长期核对' && x['核验发布链接'] === 'https://qiao.example/faq',
    ),
  ).toBeTruthy()
  expect(rows('evidence').filter((x) => x['状态'] === '搜到')).toMatchObject([
    { 平台: '千问', 引用: 'https://qiao.example/faq' },
  ])
  await btn(p, '关闭').click()
  await openPage(p, '发布与复测')
  await expect(p.getByText(/实际引用 1 格，复测提及 1 条/)).toBeVisible()
  await btn(p, '核验与反查').click()
  await p
    .locator('dialog')
    .getByRole('button', { name: /Q011 · 千问/ })
    .first()
    .click()
  await expect(p.locator('dialog .platform-tabs .active')).toContainText('千问')
  await expect(p.locator('dialog')).toContainText('模拟检索步骤与结果记录 02')
  expect(errors).toEqual([])
})
