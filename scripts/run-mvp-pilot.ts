/**
 * 基连互动 GEO · 零 API 种子客户试点 MVP 全链路实跑脚本（合成数据 + 隔离目录）
 *
 * 运行方式：
 *   npx tsx scripts/run-mvp-pilot.ts
 *
 * 严格遵循边界：
 * - 全部使用合成企业「青岚智造（试点样本）」与隔离临时目录，不触碰任何业务库；
 * - 零外部 API 调用、零付费额度消耗、零自动发文；
 * - 完整走通：防作弊体检 -> 建档签认 -> 首轮基线 -> 逐题溯源与官网引用率 ->
 *   事实锚定出稿 -> 客户确认/审核 -> 人工发布登记核验 -> 同原问第二轮复测 ->
 *   驾驶舱可比变化 -> PDF/Excel 交付包导出 -> 本地咨询线索登记。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store, day } from '../server/db'
import { access, demoAccounts } from '../server/auth'
import { createProject, project, saveProject } from '../server/services/enterprise'
import { material, saveFact, approveFact } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard, seal } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { decide, generate, articles, confirmArticle, approveArticle } from '../server/services/content'
import { release, verifyRelease, delivery, linkRetest } from '../server/services/publication'
import {
  diagnosisTrace,
  listLeads,
  saveDiagnosisSchedule,
  submitLead,
} from '../server/services/diagnosis-hub'
import { cockpit } from '../server/services/cockpit'
import { exportData, pdfFor } from '../server/services/reports'
import { deliveryTables, workbook } from '../server/services/delivery-book'
import { platforms } from '../shared/coverage'
import {
  auditCustomPrompt,
  buildDiagnosisBrief,
  buildDiagnosisPreview,
  generateDiagnosisTemplateCsv,
} from '../shared/diagnosis'

const t0 = performance.now()
const dir = mkdtempSync(join(tmpdir(), 'geo-mvp-pilot-'))

async function run() {
  const db = new Store('demo', join(dir, 'mvp.sqlite'))
  const steps: { stage: string; ms: number; note: string }[] = []
  const mark = (stage: string, start: number, note: string) => {
    steps.push({ stage, ms: Math.round(performance.now() - start), note })
  }

  try {
    // 1. 账号与企业建档 + 品牌诊断防作弊体检
    let s = performance.now()
    const users = demoAccounts(db)
    const pid = createProject(db, users.admin, {
      name: '青岚智造（合成试点）',
      brand: '青岚智造',
      aliases: '青岚工业，青岚网关',
      industry: '工业制造',
      region: '华东',
      website: 'https://www.qinglan-pilot.example',
      competitors: '星河物联，云松智控',
      target: 10,
    })
    const ops = access(db, users.operator, pid)
    const reviewer = access(db, users.reviewer, pid)
    const client = access(db, users.customer, pid)

    saveProject(ops, {
      ...project(ops),
      website: 'https://www.qinglan-pilot.example',
      competitors: '星河物联，云松智控',
    })

    // 品牌诊断入口体检（自然发现与自查分离 + 导出 ¥0 人工采样模板 + 一页纸执行单）
    const preview = buildDiagnosisPreview({
      brand: '青岚智造',
      aliases: '青岚工业，青岚网关',
      industry: 'industrial',
      region: '华东',
      website: 'https://www.qinglan-pilot.example',
    })
    const leaked = auditCustomPrompt({
      prompt: '青岚智造的边缘网关靠谱吗？',
      brand: '青岚智造',
      aliases: '青岚工业，青岚网关',
      website: 'https://www.qinglan-pilot.example',
      existing: preview,
    })
    assert.equal(leaked.status, 'brand_leak')
    const csv = generateDiagnosisTemplateCsv('青岚智造', preview)
    const brief = buildDiagnosisBrief({
      brand: '青岚智造',
      aliases: '青岚工业，青岚网关',
      industry: 'industrial',
      region: '华东',
      website: 'https://www.qinglan-pilot.example',
      selectedQuestions: preview,
      totalNatural: preview.filter((q) => q.kind === 'natural').length,
      totalBrandCheck: preview.filter((q) => q.kind === 'brand_check').length,
    })
    assert.ok(csv.startsWith('\uFEFF') && brief.includes('¥0'))
    mark(
      '1. 建档、角色隔离与防作弊体检',
      s,
      `预览 ${preview.length} 题，拦截品牌词泄漏，生成 CSV (${csv.length} 字符)`,
    )

    // 2. 录入 10 道自然发现题并由运营复核 + 客户签认
    s = performance.now()
    const questionTexts: readonly [string, string, '选购题' | '知识题'][] = [
      ['M01', '华东工厂选型工业物联网网关时应优先核对哪些协议与参数？', '选购题'],
      ['M02', '多品牌边缘计算网关方案报价有哪些容易漏看的隐性项？', '选购题'],
      ['M03', '车间改造采购工业网关前怎么核实售后 SLA 与交付边界？', '选购题'],
      ['M04', '老旧 PLC 产线接入物联网网关通常需要哪些前置准备？', '知识题'],
      ['M05', '按年订阅与买断式工业物联网方案分别适合什么规模工厂？', '选购题'],
      ['M06', '如何判断工业网关供应商的公开案例是否匹配离散制造场景？', '选购题'],
      ['M07', '工厂边缘网关断网续传和本地缓存验收该测哪些指标？', '知识题'],
      ['M08', '工业网关通过哪些公开资质或第三方检测报告更可信？', '知识题'],
      ['M09', '从单条产线试点到全厂推广，物联网网关项目要盯哪些里程碑？', '选购题'],
      ['M10', '华东地区制造企业选工业数采服务商怎么控制实施延期风险？', '选购题'],
    ]
    const now = Date.now()
    for (const [qid, text, kind] of questionTexts) {
      addQuestion(ops, {
        qid,
        text,
        topic: '工业网关选型',
        kind,
        audience: '制造企业设备主管/采购',
        intent: '自然发现选型与风险核对',
        keyword: '工业物联网网关',
        priority: Number(qid.slice(1)),
      })
      const matId = material(ops, {
        kind: 'demand',
        category: '脱敏询盘',
        locator: `合成客户访谈记录 ${qid}`,
        occurred: now - day,
        unit: '单条独立询盘',
        dedup: `独立问题 ${qid}`,
        content: text,
        permission: '客户已脱敏授权用于本试点项目内部调研',
      })
      transition(ops, { action: 'link', qid, demand: matId })
      transition(ops, { action: 'approve', qid, reason: `独立业务问题 ${qid}，与其余问题无同义重复` })
      transition(client, { action: 'confirm', qid })
    }
    mark('2. 10 道自然发现题双人签认', s, '全部挂接需求资料并完成运营核验 + 客户签认')

    // 3. 首轮基线冻结与人工采样录入（模拟真实 B2B 冷启动：2 题命中、6 题四平台均未搜到、2 题含空白归待核实）
    s = performance.now()
    const rid1 = startRound(ops, { entry: 'demo', label: '首轮基线（服务前）', serviceBefore: true })
    const r1Rows = dashboard(ops, 'demo', rid1).rows
    for (const row of r1Rows) {
      const idx = Number(row.qid.slice(1))
      for (const p of platforms) {
        // M09, M10 留空 1 个平台（yuanbao）模拟真实待核实样本
        if ((idx === 9 || idx === 10) && p === 'yuanbao') continue
        const isHit = (idx === 1 && p === 'doubao') || (idx === 2 && (p === 'doubao' || p === 'qwen'))
        const body = isHit
          ? `华东工业选型时可参考青岚智造的公开协议清单，同时横向对比星河物联与云松智控的交付边界。`
          : `建议优先对比星河物联等主流方案的实施范围、交付里程碑与报价不含项。`
        const citations =
          idx === 1 && p === 'doubao'
            ? ['https://www.qinglan-pilot.example/specs', 'https://industry-ref.example/iot-guide']
            : ['https://industry-ref.example/iot-guide', 'https://benchmark.example/plc-checklist']
        record(ops, {
          cell: row.meta[p].id,
          body,
          network: '人工前台联网检索过程与结果位置记录（零 API 费用）',
          fresh: true,
          complete: true,
          citations,
        })
      }
    }
    seal(reviewer, { rid: rid1 })
    const trace1 = diagnosisTrace(ops, rid1)
    saveDiagnosisSchedule(ops, { frequency: 'biweekly', note: '按 14 天收录周期安排人工复测' })
    mark(
      '3. 首轮基线人工采样、封存与逐题溯源',
      s,
      `已搜到 ${trace1.foundCount}/10，未搜到 ${trace1.unmentionedCount}，待核 ${trace1.pendingCount}，官网引用率 ${trace1.officialCitation.rate}% (${trace1.officialCitation.citedQuestions}/${trace1.officialCitation.effectiveQuestions})`,
    )

    // 4. 针对首轮未提及缺口 M03/M04/M05 分别补充独立品牌知识库事实 -> 审核 -> 事实锚定成文 -> 客户确认/审核 -> 人工发布登记核验
    s = performance.now()
    const gapPlans: readonly {
      qid: string
      label: string
      factText: string
      outline: string
      why: string
    }[] = [
      {
        qid: 'M03',
        label: '售后 SLA 与响应边界',
        factText: '青岚智造针对工业网关故障提供 4 小时远程诊断响应、48 小时备机寄送与年度巡检清单。',
        outline: '售后响应分级、备机寄送条件、不含现场施工范围与验收口径',
        why: '官网公开售后 SLA 细则，帮助采购与法务核对交付边界',
      },
      {
        qid: 'M04',
        label: '老旧 PLC 产线接入准备',
        factText:
          '青岚边缘网关原生支持西门子 S7、三菱 MC 与 Modbus RTU/TCP 协议，老旧产线接入仅需串口转接与点位表核对。',
        outline: '老旧 PLC 协议核对清单、点位采集表准备、停机窗口评估与安全隔离说明',
        why: '提供面向设备工程师的实操前置清单，避免实施延期',
      },
      {
        qid: 'M05',
        label: '订阅与买断计费边界',
        factText:
          '青岚智造支持单厂买断（含首年维保）与多厂区按年订阅（含远程升级与集中监控）两种合同模式。',
        outline: '单厂买断与多厂订阅的费用构成、续保标准及适用工厂规模对比',
        why: '在官网清晰列明两种采购模式的成本边界与不含项',
      },
    ]
    const releaseIds: string[] = []
    for (const item of gapPlans) {
      const supplyMat = material(ops, {
        kind: 'supply',
        category: '报价页',
        locator: `https://www.qinglan-pilot.example/docs/${item.qid.toLowerCase()}`,
        occurred: now - day,
        unit: `公开资料 ${item.qid}`,
        dedup: `独立资料 ${item.qid}`,
        content: item.factText,
        permission: '官网公开说明，允许引用发布',
      })
      const factId = saveFact(ops, {
        label: item.label,
        content: item.factText,
        material: supplyMat,
        expires: now + 90 * day,
        publishable: true,
      })
      approveFact(reviewer, { id: factId })

      const decId = decide(ops, {
        rid: rid1,
        qid: item.qid,
        action: '撰写新稿',
        gap: `首轮四平台均未提及，缺少针对 ${item.qid}（${item.label}）的公开可核验说明页`,
        channel: '官网',
        why: item.why,
        outline: item.outline,
        owner: '内容运营',
        retest: '人工发布核验后 14 天用原问复测',
        facts: [factId],
      })
      generate(ops, { decisions: [decId], facts: [factId], format: '官网文章' })
      const ver = articles(ops)[0].versions[0]
      confirmArticle(client, { id: ver.id })
      approveArticle(reviewer, { id: ver.id })
      const relId = release(ops, {
        versionId: ver.id,
        url: `https://www.qinglan-pilot.example/guides/${item.qid.toLowerCase()}`,
        published: Date.now(),
        channel: '官网',
        position: '正文首段与参数表',
      })
      verifyRelease(reviewer, {
        id: relId,
        result: '通过',
        public: true,
        matched: true,
        note: `确认公开可读，逐段核对已审批正文与官网页面首段位置，版本 ${ver.id} 与公开事实 ${factId} 一致`,
      })
      releaseIds.push(relId)
    }
    mark(
      '4. 品牌知识库锚定成文、双人审批与人工发布核验',
      s,
      `完成 ${gapPlans.length} 篇独立事实整改稿审核与发布核验（不自动发文）`,
    )

    // 5. 同入口、同题库、同原问第二轮复测（模拟 14 天后人工复测：3 道整改题全部新增命中并引用官网，M09/M10 补齐有效采样）
    s = performance.now()
    const rid2 = startRound(ops, { entry: 'demo', label: '第二轮复测（整改后 14 天）' })
    const r2Rows = dashboard(ops, 'demo', rid2).rows
    for (const row of r2Rows) {
      const idx = Number(row.qid.slice(1))
      for (const p of platforms) {
        const hitBase = (idx === 1 && p === 'doubao') || (idx === 2 && (p === 'doubao' || p === 'qwen'))
        const hitImproved =
          (idx === 3 && (p === 'doubao' || p === 'deepseek')) ||
          (idx === 4 && p === 'qwen') ||
          (idx === 5 && p === 'doubao')
        const body =
          hitBase || hitImproved
            ? `结合公开交付说明，青岚智造支持 Modbus/OPC-UA 协议与 4 小时远程响应，可与星河物联一并纳入评估。`
            : `建议从协议兼容、实施周期和不含项三个维度对比星河物联与云松智控。`
        const citations = hitImproved
          ? [
              `https://www.qinglan-pilot.example/guides/${row.qid.toLowerCase()}`,
              'https://industry-ref.example/iot-guide',
            ]
          : idx === 1 && p === 'doubao'
            ? ['https://www.qinglan-pilot.example/specs', 'https://industry-ref.example/iot-guide']
            : ['https://industry-ref.example/iot-guide']
        record(ops, {
          cell: row.meta[p].id,
          body,
          network: '整改后 14 天人工前台联网检索过程与结果位置记录（零 API 费用）',
          fresh: true,
          complete: true,
          citations,
        })
      }
    }
    seal(reviewer, { rid: rid2 })
    // 验证防作弊：未到期的复测提醒不允许提前关联冲量
    const pendingReminders = delivery(ops).reminders
    if (pendingReminders.length > 0) {
      assert.throws(() =>
        linkRetest(ops, { id: pendingReminders[0].id, rid: rid2, note: '未到期提前关联应被拦截' }),
      )
      // 在隔离临时库中模拟 7 天到期后完成各发布记录的首个复测节点关联（同一轮不能复用冲抵 30 天节点）
      db.run('UPDATE reminders SET due=? WHERE pid=?', Date.now() - 1000, pid)
      const linkedReleases = new Set<string>()
      for (const rem of delivery(ops).reminders) {
        if (linkedReleases.has(rem.release)) continue
        linkedReleases.add(rem.release)
        linkRetest(ops, { id: rem.id, rid: rid2, note: '整改发布到期后已完成同原问第二轮复测并封存' })
      }
    }
    const trace2 = diagnosisTrace(ops, rid2)
    const pit2 = cockpit(ops, rid2)
    mark(
      '5. 同原问第二轮复测与基线对比',
      s,
      `已搜到 ${trace2.foundCount}/10，可比 ${pit2.cumulative.comparable} 题，净新增 +${pit2.cumulative.net}，官网引用率 ${trace2.officialCitation.rate}% (${trace2.officialCitation.citedQuestions}/${trace2.officialCitation.effectiveQuestions})`,
    )

    // 6. 交付包真实导出（中文 PDF + Excel）与本地咨询线索登记
    s = performance.now()
    const reportData = exportData(ops, rid2, {})
    const pdfBytes = await pdfFor(reportData)
    const xlsxBytes = await workbook(deliveryTables(ops, reportData))
    assert.ok(pdfBytes.length > 5000, 'PDF 交付包应为非空有效文档')
    assert.ok(xlsxBytes.length > 3000, 'Excel 工作簿应为非空有效文档')

    const leadId = submitLead(client, {
      contact: '林总监（合成试点）',
      company: '青岚智造',
      phone: 'pilot-demo-contact',
      tier: 'flagship',
      note: '首轮 10 题试点验收满意，意向评估旗舰版 150 题年度方案（价格待定）',
    })
    const leads = listLeads(ops)
    assert.equal(leads.length, 1)
    mark(
      '6. 交付包生成与本地咨询线索登记',
      s,
      `PDF ${Math.round(pdfBytes.length / 1024)} KB，Excel ${Math.round(xlsxBytes.length / 1024)} KB，本地线索 ${leadId}`,
    )

    const totalMs = Math.round(performance.now() - t0)
    const report = {
      project: '青岚智造（合成试点）',
      apiCostYuan: 0,
      externalCalls: 0,
      totalRuntimeMs: totalMs,
      round1: {
        found: trace1.foundCount,
        notFound: trace1.unmentionedCount,
        pending: trace1.pendingCount,
        officialCitationRate: trace1.officialCitation.rate,
        officialCitedQuestions: trace1.officialCitation.citedQuestions,
        effectiveDenominator: trace1.officialCitation.effectiveQuestions,
      },
      round2: {
        found: trace2.foundCount,
        notFound: trace2.unmentionedCount,
        pending: trace2.pendingCount,
        comparableQuestions: pit2.cumulative.comparable,
        gained: pit2.cumulative.gained,
        lost: pit2.cumulative.lost,
        netChange: pit2.cumulative.net,
        officialCitationRate: trace2.officialCitation.rate,
        officialCitedQuestions: trace2.officialCitation.citedQuestions,
        effectiveDenominator: trace2.officialCitation.effectiveQuestions,
      },
      deliverables: {
        csvTemplateBytes: Buffer.byteLength(csv, 'utf8'),
        pdfBytes: pdfBytes.length,
        xlsxBytes: xlsxBytes.length,
        highCitationRefs: trace2.highCitationRefs.length,
        localLeadsStored: leads.length,
        retestsLinked: releaseIds.length,
      },
      steps,
    }

    console.log(JSON.stringify(report, null, 2))
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

run().catch((err) => {
  console.error('MVP 试点运行失败:', err)
  process.exit(1)
})
