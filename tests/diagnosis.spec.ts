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

  // 验证四步导航、静态功能演示和首月试点计划
  await expect(
    page.getByRole('heading', { name: '看清现状 → 规划选题 → 创作内容 → 分发登记与复测' }),
  ).toBeVisible()
  await page.getByRole('tab', { name: '智能选题规划' }).click()
  await expect(page.getByText('将诊断中「未提及」的独立问题转为候选选题')).toBeVisible()
  await page.getByRole('tab', { name: 'GEO 内容创作' }).click()
  await expect(page.getByText('基于品牌知识库中已审核事实生成结构化草稿')).toBeVisible()
  const plan = page.getByRole('region', { name: '首月试点计划' })
  await expect(plan.locator('article')).toHaveCount(4)
  await expect(plan).toContainText('暂停扩量')
  await expect(page.locator('.diag-lab-compare')).toContainText('无法推算实际访客数')

  // 验证多行业真实公开信源案例（4 大类实时切换 + 真实可点击外链）
  await expect(page.getByText('上海长宁泰尼汉托育有限公司')).toBeVisible()
  await page.getByRole('tab', { name: 'B2B 企业财税' }).click()
  await expect(page.getByText('上海财税公司哪家好？代理记账怎么选不踩坑')).toBeVisible()
  await fits(page)

  // 验证 P2：逐题溯源与官网引用率、竞品深度对比与口碑倾向
  await page.getByRole('tab', { name: '逐题溯源' }).click()
  await expect(page.getByRole('heading', { name: '逐题溯源与未被提及定位' })).toBeVisible()
  await expect(page.getByText('官网引用率（独立指标）')).toBeVisible()
  await expect(page.getByText('竞品深度对比与品牌口碑倾向')).toBeVisible()
  const iteration = page.locator('.diag-iter-kpis')
  await expect(iteration.locator('.diag-iter-kpi-val')).toHaveText(['+8', '+10', '2', '60'])
  await expect(iteration).not.toContainText('净新增上榜')
  await page.getByRole('button', { name: /一键生成整改 FAQ/ }).click()
  await page.getByRole('tab', { name: /分平台实证稿包/ }).click()
  await expect(page.locator('.diag-draft-score')).toContainText('待补事实')
  await fits(page)

  // 验证核心交付提效与持久化：采样半自动解析草稿 + 官网 GEO 离线自检
  await page.getByRole('tab', { name: '提效与自检' }).click()
  await expect(page.getByRole('heading', { name: /交付提效工具与官网 GEO 自检/ })).toBeVisible()
  await page
    .getByLabel('粘贴原始 AI 回答')
    .fill('华东选型时推荐优先考虑青岚数字科技，详见 https://example.com/guide')
  await expect(page.locator('.diag-parse-preview')).toContainText('建议三态')
  await page.getByRole('button', { name: '保存采样草稿' }).click()
  await expect(page.getByText('已持久化采样草稿')).toBeVisible()

  await page.getByLabel('官网体检页面地址').fill('https://www.example.com/specs')
  await page
    .getByLabel('粘贴官网页面正文')
    .fill('<h2>青岚数字科技产品规格清单</h2><p>包含适用边界、交付验收 SLA 与 2026 公开案例资质说明。</p>')
  await expect(page.locator('.diag-audit-preview')).toContainText('通过')
  await page.getByRole('button', { name: '保存官网体检记录' }).click()
  await expect(page.getByText('历次官网 GEO 自检记录')).toBeVisible()
  await fits(page)

  // 验证 P3：知识库与高引用参考
  await page.getByRole('tab', { name: '知识库与参考' }).click()
  await expect(page.getByRole('heading', { name: '品牌知识库与高引用参考' })).toBeVisible()
  await fits(page)

  // 验证 P4：会员与支付（价格待定、创建对公订单、运营核销开通会员）、本地咨询线索与跟进状态更新
  await page.getByRole('tab', { name: '会员与支付' }).click()
  await expect(page.getByRole('heading', { name: /服务规格对比（价格待定）与会员支付核销/ })).toBeVisible()
  await page.getByLabel('订单开通档位').selectOption('standard')
  await page.getByLabel('订单服务周期').selectOption('3')
  await page.getByLabel('合同金额').fill('3980')
  await page.getByRole('button', { name: '创建对公核销订单' }).click()
  await expect(page.getByText('待核销收款').first()).toBeVisible()
  await page.locator('input[placeholder*="合同编号"]').first().fill('HT-2026-DEMO-01')
  await page.getByRole('button', { name: '确认收款并开通' }).first().click()
  await expect(page.getByText('已收款生效').first()).toBeVisible()
  await expect(page.locator('.diag-trace-kpi.highlight')).toContainText('标准版')

  await page.getByLabel('联系人姓名').fill('测试联系人')
  await page.getByLabel('企业或品牌名称').fill('青岚合成示例')
  await page.getByLabel('联系方式（电话 / 微信 / 邮箱）').fill('demo-contact-99')
  await page.getByRole('button', { name: '保存本地咨询记录' }).click()
  await expect(page.getByText('已保存到本地咨询记录')).toBeVisible()
  await page.getByLabel('跟进状态 青岚合成示例').first().selectOption('pilot')
  await page.getByLabel('跟进备注 青岚合成示例').first().fill('已确认 30 题首轮试点')
  await page.getByRole('button', { name: '保存跟进' }).first().click()
  await expect(page.locator('.diag-lead-row').last()).toContainText('试点中')
  await fits(page)

  // 回到可见度诊断入口
  await page.getByRole('tab', { name: '可见度诊断' }).click()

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

  // 等待文件实际写入，确认移动端滚动完成后可切换记录。
  expect(await download.failure()).toBeNull()
  const records = page.getByRole('button', { name: '查看诊断记录' })
  await records.scrollIntoViewIfNeeded()
  await records.click()
  await expect(page.getByRole('heading', { name: '诊断记录' })).toBeVisible()
  await fits(page)

  await expect(page.locator('.diag-records-list')).toContainText('还没有这份草稿的检测结果')
  await expect(page.getByRole('button', { name: '查看本轮结果' })).toHaveCount(0)
  // 返回入口并点击报告样例回到检索概览
  await page.getByRole('button', { name: '返回诊断入口' }).click()
  await page.getByRole('button', { name: '报告样例' }).click()
  await expect(page.getByText('本轮覆盖情况')).toBeVisible()
})

test('演示账号下拉菜单左对齐且在品牌诊断页可连续切换角色', async ({ page }) => {
  await page.goto('/demo')
  await openPage(page, '品牌诊断')

  await page.getByRole('button', { name: '账号与角色' }).click()
  const iconXs = await page
    .locator('.dropdown.right button svg:first-child')
    .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().x)))
  expect(iconXs.length).toBeGreaterThanOrEqual(5)
  expect(Math.max(...iconXs) - Math.min(...iconXs)).toBeLessThanOrEqual(2)

  for (const nextRole of ['运营', '审核人', '客户', '管理员']) {
    if (nextRole !== '运营') await page.getByRole('button', { name: '账号与角色' }).click()
    await page.getByRole('button', { name: '切换为' + nextRole }).click()
    await expect(page.locator('.account b')).toHaveText(nextRole)
    await expect(page.locator('.toast')).toContainText(`已切换为「${nextRole}」视角`)
    expect(page.url()).toContain('page=diagnosis')
  }
})
