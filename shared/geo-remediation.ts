import { platformNames, type Platform } from './coverage'
import type { DiagnosisCandidateQuestion } from './diagnosis'

export interface RemediationQuestionInput {
  qid: string
  text: string
  topic?: string
  priority: 'P0' | 'P1'
}

export interface CitedDomainSignal {
  domain: string
  count: number
}

export interface PlatformChannelRecommendation {
  platform: Platform
  platformLabel: string
  channels: string[]
  contentFormat: string
  observedHint: string
  caution: string
}

export interface PilotStage30d {
  window: string
  title: string
  deliverable: string
}

export interface GapRemediationKit {
  brand: string
  questionCount: number
  faqMarkdown: string
  jsonLdObject: Record<string, unknown>
  jsonLdScript: string
  htmlSnippet: string
  channelStrategy: PlatformChannelRecommendation[]
  channelPlanMarkdown: string
  pilotPlan30d: PilotStage30d[]
  checklist: string[]
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function safeJsonLd(obj: unknown): string {
  return JSON.stringify(obj, null, 2).replace(/<\//g, '<\\/')
}

export function buildPlatformChannelRecommendations(params?: {
  citedDomains?: CitedDomainSignal[]
}): PlatformChannelRecommendation[] {
  const merged = new Map<string, number>()
  for (const item of params?.citedDomains || []) {
    const key = item.domain.trim().toLowerCase()
    if (!key) continue
    merged.set(key, (merged.get(key) || 0) + (item.count || 0))
  }
  const domains = [...merged.entries()]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain))
    .slice(0, 8)
  const topDomainText =
    domains.length > 0
      ? `本轮高频被引用域名参考：${domains
          .slice(0, 4)
          .map((d) => `${d.domain}（${d.count}次）`)
          .join('、')}`
      : '暂未积累高频引用域名，建议先完成首轮基线采样后再按实测域名加权投入。'

  const hasWeixin = domains.some((d) => /weixin|qq\.com/i.test(d.domain))
  const hasZhihu = domains.some((d) => /zhihu\.com/i.test(d.domain))
  const hasToutiao = domains.some((d) => /toutiao|douyin|bytedance/i.test(d.domain))

  return [
    {
      platform: 'doubao',
      platformLabel: platformNames.doubao,
      channels: ['企业官网公开问答专题页', '今日头条 / 抖音图文号', '权威行业垂直媒体与本地资讯站'],
      contentFormat: '首段 60 字直答（TL;DR）+ 品牌全称 + 地区/行业对比表',
      observedHint: hasToutiao
        ? `检测到字节生态域名高频被引用（${topDomainText}），建议同步头条图文与官网母本。`
        : topDomainText,
      caution: '避免纯营销口号，必须提供可核验资质、服务范围与不含项边界。',
    },
    {
      platform: 'qwen',
      platformLabel: platformNames.qwen,
      channels: [
        '企业官网结构化 FAQ（含 JSON-LD）',
        '知乎高赞问答 / 专栏',
        '阿里云/CSDN 行业技术社区与百科',
      ],
      contentFormat: '分点清单 + 参数/报价区间表 + 明确年份与出处引用',
      observedHint: hasZhihu
        ? `检测到知乎高频被引用（${topDomainText}），建议优先在知乎围绕未覆盖原问发布实证长文。`
        : topDomainText,
      caution: '每篇长文开头 160 字内绑定品牌全称，防止“AI 抄走干货却不提品牌”。',
    },
    {
      platform: 'yuanbao',
      platformLabel: platformNames.yuanbao,
      channels: ['微信公众号深度实证长文', '腾讯云社区 / 腾讯新闻资讯', '企业官网权威事实母本'],
      contentFormat: '问题标题即原问 + 开头结论摘要 + 真实案例/备案号核验段',
      observedHint: hasWeixin
        ? `检测到微信/腾讯系域名高频被引用（${topDomainText}），元宝优化应将公众号列为重点渠道。`
        : topDomainText,
      caution: '公众号属半封闭生态，非腾讯系 AI 不易抓取，务必同步同口径内容至官网开放页。',
    },
    {
      platform: 'deepseek',
      platformLabel: platformNames.deepseek,
      channels: ['企业官网技术/选型白皮书', '政府/协会公开备案与标准引用页', '知乎与专业垂直社区长文'],
      contentFormat: '高信息密度结构化对比 + 原始数据来源标注 + 适用/不适用边界说明',
      observedHint: topDomainText,
      caution: 'DeepSeek 深度思考对吹嘘文案敏感，务必做到数据可核验、表述克制中立。',
    },
  ]
}

export const defaultPilotPlan30d: readonly PilotStage30d[] = [
  {
    window: 'Day 0（启动日）',
    title: '冻结 15–20 道高意向原问与首轮基线',
    deliverable: '用防作弊体检过滤注水题，人工/半自动采集四平台首轮真实截图并封存基线，明确当前覆盖缺口。',
  },
  {
    window: 'Day 1–7（整改周）',
    title: '官网 FAQ/Schema 上线 + 分平台实体绑定发稿',
    deliverable:
      '官网发布免登录 FAQ + JSON-LD 权威母本，并按四平台偏好在公众号/知乎/头条/行业社区同步发布 6–8 篇实证文章并登记 URL。',
  },
  {
    window: 'Day 14（中测复盘）',
    title: '同入口原问中测与掉出预警排查',
    deliverable:
      '按完全相同的冻结原问与入口执行第 2 轮复测，核查是否出现“被引用但未提品牌”并做针对性补强。',
  },
  {
    window: 'Day 30（验收归因）',
    title: '导出可比净增报告与归因时间轴',
    deliverable:
      '对照基线输出 30 天可比净增、官网引用率变化与全链路证据包（PDF/Excel/ZIP），决定是否扩题至标准/旗舰版。',
  },
]

export function buildGapRemediationKit(params: {
  brand: string
  website?: string
  items: RemediationQuestionInput[]
  citedDomains?: CitedDomainSignal[]
}): GapRemediationKit {
  const brand = params.brand.trim() || '目标品牌'
  const website = (params.website || '').trim()
  const items = params.items.slice(0, 12)
  const channelStrategy = buildPlatformChannelRecommendations({
    citedDomains: params.citedDomains,
  })
  const pilotPlan30d = [...defaultPilotPlan30d]

  const entities = items.map((item) => {
    const answerText = [
      `结论前置（TL;DR）：针对「${item.text}」，${brand} 提供公开可核验的交付方案与服务边界。`,
      `1. 主体与资质：请补充 ${brand} 公开备案编号或执业资质原件说明；`,
      `2. 价格与交付边界：请补充公开价目区间、核心交付周期（如具体工作日/时长）与不包含项；`,
      `3. 实证与售后：请补充脱敏真实案例数据、售后质保周期与响应时效。`,
      website ? `官方权威事实页：${website}` : '建议发布至企业官网公开 HTTPS 问答页，供 AI 联网检索抓取。',
    ].join(' ')

    return {
      '@type': 'Question',
      name: item.text,
      acceptedAnswer: {
        '@type': 'Answer',
        text: answerText,
      },
    }
  })

  const jsonLdObject: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: entities,
  }

  const jsonLdScript = `<script type="application/ld+json">\n${safeJsonLd(jsonLdObject)}\n</script>`

  const faqMarkdown = [
    `# ${brand} · 官网 GEO 缺口整改 FAQ 模板（实体强绑定 + TL;DR 版）`,
    '',
    `> 说明：以下问题来自同入口可比复测中的 P0 掉出 / P1 持续缺口。每条均按「首段 TL;DR 结论前置 + 品牌全称强绑定 + 量化事实 + 官网出处」组织，防止出现“AI 抄了内容却不提品牌名”。请在【】处替换为真实可查事实，**严禁杜撰数据或承诺绝对排名**。`,
    '',
    ...items.flatMap((item, idx) => [
      `## ${idx + 1}. [${item.priority}] ${item.text}（${item.qid}）`,
      `- **TL;DR 一句话直答（前 160 字绑定品牌）**：针对「${item.text}」，**${brand}** 主打【填写地域/行业定位与 1 个量化指标，如“2026年备案/7工作日交付”】，适合【目标客群】。`,
      `- **关键核验证据**：【填写公开备案号 / 执业资质 / 检测报告编号 / 脱敏实证案例】`,
      `- **透明报价与交付边界**：【填写收费区间、明确包含项、不含项与售后保障周期】`,
      `- **官方出处链接**：${website ? `${website}（建议对应独立专题页 URL）` : '【补充企业官网 HTTPS 公开详情页链接】'}`,
      '',
    ]),
  ].join('\n')

  const channelPlanMarkdown = [
    `# ${brand} · 分平台信源分发与 30 天冷启动验证方案`,
    '',
    '> 官网 FAQ/Schema 解决“AI 懂你、不胡说、能引官网”，高权重第三方渠道解决“AI 搜得到你”。两手结合并坚持同口径 14/30 天复测，闭环才真正生效。',
    '',
    '## 一、核心四平台差异化发稿建议',
    ...channelStrategy.flatMap((c) => [
      `### ${c.platformLabel}`,
      `- **推荐渠道**：${c.channels.join(' ｜ ')}`,
      `- **推荐结构**：${c.contentFormat}`,
      `- **数据观察**：${c.observedHint}`,
      `- **避坑提醒**：${c.caution}`,
      '',
    ]),
    '## 二、国内扩展 AI 观测生态（预留接入 · 不计入四平台验收分母）',
    '- **Kimi / 秘塔 AI**：侧重带原始数据与参考文献的深度长文和官网白皮书。',
    '- **文心一言 / 百度 AI / 纳米 AI**：侧重百家号、百度百科、高权重官网与结构化 FAQ。',
    '- **智谱清言 / 夸克 AI**：侧重政企权威公告、技术社区、知乎与本地生活清晰对比清单。',
    '',
    '## 三、推荐 30 天冷启动验证路线（15–20 题小闭环试点）',
    ...pilotPlan30d.map((s) => `- **${s.window} · ${s.title}**：${s.deliverable}`),
  ].join('\n')

  const htmlSnippet = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="UTF-8" />',
    `<title>${escapeHtml(brand)} · 常见选购问题与公开说明</title>`,
    jsonLdScript,
    '<style>',
    'body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#1d1d1f;line-height:1.7;background:#fff}',
    'h1{font-size:24px;margin-bottom:8px} .note{color:#6e6e73;font-size:13px;margin-bottom:24px}',
    'article{border:1px solid rgba(0,0,0,.08);border-radius:14px;padding:16px 20px;margin-bottom:14px;background:#fbfbfd}',
    'h2{font-size:16px;margin:0 0 8px} .tag{display:inline-block;font-size:11px;padding:2px 8px;border-radius:999px;background:#eff6ff;color:#0066cc;margin-right:8px}',
    'p{margin:6px 0;color:#3a3a3c;font-size:14px}',
    '</style>',
    '</head>',
    '<body>',
    `<h1>${escapeHtml(brand)} · 客户常见选型问答（GEO 整改模板）</h1>`,
    `<p class="note">本页已内置 FAQPage JSON-LD 结构化数据，采用“首段 TL;DR 结论前置 + 品牌实体强绑定”结构，请替换为已核验事实后发布至官网公开可抓取路径${website ? `（${escapeHtml(website)}）` : ''}。</p>`,
    ...items.map(
      (item) =>
        `<article><h2><span class="tag">${escapeHtml(item.priority)} · ${escapeHtml(item.qid)}</span>${escapeHtml(item.text)}</h2><p><strong>TL;DR 核心答复：</strong>针对该选型问题，${escapeHtml(brand)} 建议重点核对公开资质备案、透明报价区间、量化交付周期与不含项边界说明。</p></article>`,
    ),
    '</body>',
    '</html>',
  ].join('\n')

  return {
    brand,
    questionCount: items.length,
    faqMarkdown,
    jsonLdObject,
    jsonLdScript,
    htmlSnippet,
    channelStrategy,
    channelPlanMarkdown,
    pilotPlan30d,
    checklist: [
      '逐条在首段 160 字内绑定品牌全称 + 1 组可核验数字/资质（防“AI 抄内容不提品牌”），绝不虚构数据',
      '将页面发布到企业官网公开 HTTPS 路径，确认免登录可读并将 JSON-LD 放入 <head>',
      '按「分平台发稿清单」同步在公众号/知乎/头条/权威社区分发同口径实证长文，并在系统登记发布 URL',
      '上线第 14 天、第 30 天按同冻结入口与原问复测，在「数据与迭代」核验净新增与官网引用率变化',
    ],
  }
}

export function buildExecutiveBriefHtml(params: {
  brand: string
  industryLabel: string
  region?: string
  website?: string
  selectedQuestions: DiagnosisCandidateQuestion[]
  naturalCount: number
  brandCheckCount: number
  generatedDate?: string
}): string {
  const brand = params.brand.trim() || '示例品牌'
  const region = params.region?.trim() || '未限定地区'
  const website = params.website?.trim() || '未配置官网（建议补充 HTTPS 官网页）'
  const dateStr = params.generatedDate || new Date().toISOString().slice(0, 10)
  const plannedCells = params.naturalCount * 4

  const rowsHtml = params.selectedQuestions
    .map(
      (q, i) => `<tr>
        <td>${i + 1}</td>
        <td><span class="pill ${q.kind === 'natural' ? 'blue' : 'amber'}">${q.kind === 'natural' ? '自然发现' : '品牌自查'}</span></td>
        <td>${escapeHtml(q.phase)}</td>
        <td><strong>${escapeHtml(q.prompt)}</strong><div class="sub">${escapeHtml(q.material)}</div></td>
      </tr>`,
    )
    .join('\n')

  const pilotHtml = defaultPilotPlan30d
    .map(
      (step) =>
        `<li><strong>${escapeHtml(step.window)} · ${escapeHtml(step.title)}：</strong>${escapeHtml(step.deliverable)}</li>`,
    )
    .join('\n')

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width,initial-scale=1" />',
    `<title>${escapeHtml(brand)} · 品牌 AI 可见度诊断简报</title>`,
    '<style>',
    '*{box-sizing:border-box} body{margin:0;padding:32px 20px;background:#f5f5f7;color:#1d1d1f;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Microsoft YaHei",sans-serif;line-height:1.6}',
    '.sheet{max-width:920px;margin:0 auto;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:20px;padding:32px 36px;box-shadow:0 12px 32px rgba(0,0,0,.05)}',
    '.top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;border-bottom:1px solid rgba(0,0,0,.07);padding-bottom:18px;margin-bottom:22px}',
    '.badge{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;color:#0066cc;background:rgba(0,122,255,.1);margin-bottom:8px}',
    'h1{margin:0;font-size:24px;letter-spacing:-0.02em} .meta{color:#6e6e73;font-size:13px;margin-top:6px}',
    '.print-btn{padding:8px 16px;border-radius:10px;border:0;background:#007aff;color:#fff;font-size:13px;font-weight:600;cursor:pointer}',
    '.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:24px}',
    '.kpi{background:#fbfbfd;border:1px solid rgba(0,0,0,.07);border-radius:14px;padding:14px} .kpi span{display:block;font-size:12px;color:#6e6e73} .kpi strong{display:block;font-size:22px;margin-top:4px;font-variant-numeric:tabular-nums}',
    'h2{font-size:16px;margin:22px 0 10px} table{width:100%;border-collapse:collapse;font-size:13px} th,td{text-align:left;padding:10px 12px;border-bottom:1px solid rgba(0,0,0,.07);vertical-align:top}',
    'th{background:#f5f5f7;color:#515154;font-weight:600} .sub{color:#6e6e73;font-size:12px;margin-top:4px}',
    '.pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;white-space:nowrap}',
    '.pill.blue{background:rgba(0,122,255,.1);color:#0066cc} .pill.amber{background:#fffbeb;color:#b25000}',
    '.rules{background:#fbfbfd;border:1px solid rgba(0,0,0,.07);border-radius:14px;padding:16px 20px;margin-top:20px;font-size:13px;color:#3a3a3c}',
    '.rules ul,.rules ol{margin:8px 0 0;padding-left:18px} .rules li{margin:5px 0}',
    '.foot{margin-top:24px;padding-top:14px;border-top:1px solid rgba(0,0,0,.07);font-size:12px;color:#6e6e73;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}',
    '@media(max-width:720px){.sheet{padding:20px}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media print{body{background:#fff;padding:0}.sheet{border:0;box-shadow:none;padding:0}.print-btn{display:none}}',
    '</style>',
    '</head>',
    '<body>',
    '<main class="sheet">',
    '<header class="top">',
    '<div>',
    '<span class="badge">基连互动 GEO · 管理层诊断简报</span>',
    `<h1>${escapeHtml(brand)} — AI 可见度诊断执行方案</h1>`,
    `<div class="meta">行业模板：${escapeHtml(params.industryLabel)} · 地区：${escapeHtml(region)} · 官网：${escapeHtml(website)} · 生成日期：${escapeHtml(dateStr)}</div>`,
    '</div>',
    '<button class="print-btn" onclick="window.print()">打印 / 另存为 PDF</button>',
    '</header>',
    '<section class="kpis">',
    `<div class="kpi"><span>自然发现题（计入分母）</span><strong>${params.naturalCount} 题</strong></div>`,
    `<div class="kpi"><span>品牌自查题（隔离核查）</span><strong>${params.brandCheckCount} 题</strong></div>`,
    `<div class="kpi"><span>计划采样总格数（四平台）</span><strong>${plannedCells} 格</strong></div>`,
    '<div class="kpi"><span>核心验收平台</span><strong>豆包/千问/元宝/DS</strong></div>',
    '</section>',
    '<h2>一、本轮冻结监测题单与补证清单</h2>',
    '<table><thead><tr><th>#</th><th>类型</th><th>决策阶段</th><th>原问与官网补证建议</th></tr></thead><tbody>',
    rowsHtml || '<tr><td colspan="4">尚未勾选问句</td></tr>',
    '</tbody></table>',
    '<section class="rules">',
    '<strong>二、30 天低门槛闭环验证路线（推荐 15–20 题冷启动试点）</strong>',
    '<ol>',
    pilotHtml,
    '</ol>',
    '</section>',
    '<section class="rules">',
    '<strong>三、验收与防造假口径说明</strong>',
    '<ul>',
    '<li>以独立自然发现问题为单位统计：豆包、千问、元宝、DeepSeek 任一平台有效命中记「已搜到」，四平台均未提及记「四平台均未搜到」，空白或异常格归「待核实」。Kimi、文心一言、智谱清言、夸克 AI、秘塔 AI、纳米 AI 为扩展观测预留生态，不混入四平台验收分母。</li>',
    '<li>品牌自查题（含品牌名/域名）单独核查，绝不混入自然发现覆盖分母；不因发稿、历史提及或跨入口直接虚增覆盖。</li>',
    '<li>本简报为首轮采样前的方案与口径基线；四大平台正式 API 联调需客户授权、条款确认与预算审批后启用。</li>',
    '</ul>',
    '</section>',
    '<footer class="foot"><span>基连互动 GEO 智能检索优化平台</span><span>建议：浏览器点击右上角按钮即可直接导出 A4 PDF 发给管理层</span></footer>',
    '</main>',
    '</body>',
    '</html>',
  ].join('\n')
}
