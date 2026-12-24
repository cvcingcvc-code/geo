import type { DiagnosisCandidateQuestion } from './diagnosis'

export interface RemediationQuestionInput {
  qid: string
  text: string
  topic?: string
  priority: 'P0' | 'P1'
}

export interface GapRemediationKit {
  brand: string
  questionCount: number
  faqMarkdown: string
  jsonLdObject: Record<string, unknown>
  jsonLdScript: string
  htmlSnippet: string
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

export function buildGapRemediationKit(params: {
  brand: string
  website?: string
  items: RemediationQuestionInput[]
}): GapRemediationKit {
  const brand = params.brand.trim() || '目标品牌'
  const website = (params.website || '').trim()
  const items = params.items.slice(0, 12)

  const entities = items.map((item) => {
    const answerText = [
      `针对「${item.text}」，${brand} 建议按以下已核验公开维度对比：`,
      `1. 资质与主体：请补充 ${brand} 公开备案编号或执业资质原件说明；`,
      `2. 价格与交付边界：请补充公开价目区间、核心交付项与不包含项；`,
      `3. 案例与售后承诺：请补充真实可查的服务案例、售后周期与响应时效。`,
      website ? `详情可核对官方说明页：${website}` : '建议发布至企业官网公开问答页，供 AI 联网检索抓取。',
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
    `# ${brand} · 官网 GEO 缺口整改 FAQ 模板`,
    '',
    `> 说明：以下问题来自同入口可比复测中的 P0 掉出 / P1 持续缺口。请在「待核验占位」处填入企业真实可查的资质、价格与案例事实，**严禁杜撰数据或夸大承诺**。`,
    '',
    ...items.flatMap((item, idx) => [
      `## ${idx + 1}. [${item.priority}] ${item.text}（${item.qid}）`,
      `- **一句话直答**：【请用 1 句话概括 ${brand} 在该场景的适用范围与核心优势】`,
      `- **关键核验证据**：【填写公开备案号 / 执业资质 / 检测报告 / 真实服务流程】`,
      `- **透明报价与边界**：【填写收费构成、不含项与售后保障周期】`,
      `- **官方出处链接**：${website ? `${website}（建议对应独立专题页 URL）` : '【补充企业官网 HTTPS 公开详情页链接】'}`,
      '',
    ]),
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
    `<p class="note">本页已内置 FAQPage JSON-LD 结构化数据，请将占位信息替换为已核验事实后发布至官网公开可抓取路径${website ? `（${escapeHtml(website)}）` : ''}。</p>`,
    ...items.map(
      (item) =>
        `<article><h2><span class="tag">${escapeHtml(item.priority)} · ${escapeHtml(item.qid)}</span>${escapeHtml(item.text)}</h2><p><strong>核心答复：</strong>请补充 ${escapeHtml(brand)} 针对该问题的公开资质、透明报价范围、典型案例与售后保障说明。</p></article>`,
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
    checklist: [
      '逐条将占位内容替换为企业已审核的公开事实（备案号、价格区间、案例与售后边界），不虚构数据',
      '将页面发布到企业官网公开 HTTPS 路径，并确认 robots.txt 与页面无需登录即可抓取',
      '把 JSON-LD 脚本放入对应页面 <head>，同步在 1–2 个行业高权重第三方渠道发布同口径公开说明',
      '上线 7–14 天后在「检测中心」按同冻结入口新建下一轮复测，核验净新增上榜结果',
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
    '.rules ul{margin:8px 0 0;padding-left:18px} .rules li{margin:4px 0}',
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
    '<div class="kpi"><span>覆盖平台</span><strong>豆包/千问/元宝/DS</strong></div>',
    '</section>',
    '<h2>一、本轮冻结监测题单与补证清单</h2>',
    '<table><thead><tr><th>#</th><th>类型</th><th>决策阶段</th><th>原问与官网补证建议</th></tr></thead><tbody>',
    rowsHtml || '<tr><td colspan="4">尚未勾选问句</td></tr>',
    '</tbody></table>',
    '<section class="rules">',
    '<strong>二、验收与防造假口径说明</strong>',
    '<ul>',
    '<li>以独立自然发现问题为单位统计：豆包、千问、元宝、DeepSeek 任一平台有效命中记「已搜到」，四平台均未提及记「四平台均未搜到」，空白或异常格归「待核实」。</li>',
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
