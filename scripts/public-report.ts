import { readFileSync } from 'node:fs'
import { changes, platformNames, platforms, results, verdicts } from '../shared/coverage'
import { realCasesDisclaimer, realCasesVerifiedDate, realIndustryCases } from '../shared/real-cases'
import type { ExportData } from '../server/services/reports'
import type { Detail } from '../server/services/evidence'

const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

const icons = {
  enter: 'M4 12h16m-7-7 7 7-7 7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  close: 'm6 6 12 12M18 6 6 18',
  right: 'm9 6 6 6-6 6',
  link: 'M10 14l4-4m-5 0 4-4a4.2 4.2 0 0 1 6 6l-3 3m-1-1-4 4a4.2 4.2 0 0 1-6-6l3-3',
  calendar: 'M3 6h18v15H3zM3 10h18M7 3v5m10-5v5',
  chart: 'M4 20V10m7 10V4m7 16v-7',
  trend: 'M3 17l6-6 4 4 8-9m-7 0h7v7',
  list: 'M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10',
}
function icon(name: keyof typeof icons) {
  return `<svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`
}

// 限定为本轮演示中可公开、已通过校验的回答。复用相同的正文，避免重复发送。
function answersFor(report: ExportData, evidence: string) {
  const data: Record<string, Pick<Detail, 'cell' | 'attempts'>> = JSON.parse(evidence)
  const answers: string[] = []
  const entries = report.rows.map((row) =>
    platforms.map((p) => {
      const meta = row.meta[p]
      const { cell, attempts } = data[meta.id]
      if (cell.qid !== row.qid || cell.platform !== p || cell.rid !== report.round.id || meta.limited)
        throw Error('演示回答与本轮问题不匹配')
      const previous = row.history[0]?.cells?.[p]
      const before = previous ? verdicts[previous] : '无基线'
      const hit = attempts.find((a) => a.id === meta.selected)
      if (!meta.available || !hit) return { before }
      if (hit.channel !== '模拟数据' || hit.status !== '校验通过' || !hit.proof || hit.attachment)
        throw Error('请核查演示证据')
      const body = hit.proof.body
      if (!answers.includes(body)) answers.push(body)
      return {
        before,
        answer: answers.indexOf(body),
        reason: hit.reason,
        expires: hit.expires,
        observed: hit.observed,
      }
    }),
  )
  return JSON.stringify({ answers, entries }).replaceAll('<', '\\u003c').replaceAll('&', '\\u0026')
}

export function publicReport(report: ExportData, root: string, evidence: string) {
  if (report.round.entry !== 'demo' || !report.round.sealed || report.limited || report.rows.length !== 150)
    throw Error('请检查演示样本')
  const { summary: s, rows, round } = report
  const css = readFileSync(root + '/netlify-demo/overview.css', 'utf8')
  const logo = readFileSync(root + '/public/logo.svg', 'utf8').replace(
    '<svg ',
    '<svg width="34" aria-hidden="true" ',
  )
  const rate = (n: number, d: number) => ((100 * n) / d).toFixed(1) + '%'
  const day = (t: number) => new Date(t + 8 * 3600000).toISOString().slice(0, 10).replaceAll('-', '.')
  const company = escape(round.entity.name)
  const title = `${company} · 检索概览`
  const perPlatform = platforms.map((p) => rows.filter((row) => row.cells[p] === 'HIT').length)
  const platformRows = platforms
    .map(
      (
        p,
        i,
      ) => `<button disabled class="bar" data-platform="${i}" aria-label="查看${platformNames[p]}搜到的 ${perPlatform[i]} 条问题" aria-pressed="false">
    <span>${platformNames[p]}</span><span class="track"><span style="width:${rate(perPlatform[i], Math.max(...perPlatform, 1))}"></span></span><strong>${perPlatform[i]}</strong>${icon('right')}</button>`,
    )
    .join('')
  const table = rows
    .map((row) => {
      const qid = escape(row.qid)
      const cells = platforms
        .map(
          (p) =>
            `<td class="platform ${row.cells[p]}" data-label="${platformNames[p]}">${verdicts[row.cells[p]]}</td>`,
        )
        .join('')
      return `<tr data-id="${qid}" data-result="${row.result}" data-change="${row.change}">
        <td><button disabled class="question-link"><small>${qid}</small><span>${escape(row.text)}</span></button></td>${cells}
        <td class="result"><span class="badge ${row.result}">${results[row.result]}</span></td><td class="delta ${row.change}">${changes[row.change]}</td><td class="chevron"></td></tr>`
    })
    .join('')
  const tabs = platforms
    .map(
      (p) =>
        `<button id="tab-${p}" role="tab" aria-controls="evidence" aria-selected="false" tabindex="-1"><span>${platformNames[p]}</span><strong></strong></button>`,
    )
    .join('')
  const resultButtons = Object.entries(results)
    .map(
      ([key, label]) =>
        `<button data-filter="${key}" aria-pressed="false">${label} <span>${s[key as keyof typeof results]}</span></button>`,
    )
    .join('')
  return `<!doctype html><html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#103857">
<title>${title} | 基连互动 GEO</title><meta name="description" content="查看${company}第 ${round.no} 轮检索结果，按问题核对四个平台的模拟回答与覆盖变化。">
<link rel="icon" href="/logo.svg"><style>${css}</style><script src="/overview.js" defer></script></head>
<body data-geo-preview>
<header><div class="wrap top"><div class="brand">${logo}基连互动 <em>GEO</em></div>
<span class="demo">模拟数据，非平台实测</span><a class="btn" href="/demo/#page=diagnosis">品牌诊断 ${icon('right')}</a><a class="btn solid" href="/demo/">进入工作台 ${icon('enter')}</a></div></header>
<main class="wrap">
<section class="headline"><div><h1>${title}</h1>
<div class="period">第 ${round.no} 轮复测 <span></span> ${icon('calendar')} ${day(round.starts)} – ${day(round.ends)}</div></div>
<div class="actions"><button hidden class="btn print">${icon('print')}打印</button><a class="btn download" href="/GEO-report.pdf" download="${company}-第${round.no}轮检索概览.pdf">${icon('download')}下载 PDF</a></div>
</section>
<nav class="demo-links" aria-label="演示与交付"><a href="/demo/#page=diagnosis">品牌 AI 可见度诊断 ${icon('right')}</a><a href="/demo/#page=cockpit">客户驾驶舱 ${icon('right')}</a><a href="/demo/#page=showcase">运营演练 ${icon('right')}</a><a href="/demo/#page=wordbank&amp;focus=career">博百家职场专项 ${icon('right')}</a><a href="/demo/#page=production">批量生产 ${icon('right')}</a><a class="workbook-link" href="/GEO-report.xlsx" download>${icon('download')} Excel 明细</a><a href="/GEO-delivery.zip" download>${icon('download')} 完整交付包</a></nav>
<section class="real-cases" aria-label="多行业真实信源案例">
<style>.real-cases{margin:18px 0 22px;padding:18px;border:1px solid #d8e5ee;border-radius:16px;background:#fff}.real-cases-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:14px}.real-cases-head h2{margin:0 0 4px;font-size:17px;color:#0f2c46}.real-cases-head small{color:#52697e;font-size:12px}.real-cases-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.real-case-card{border:1px solid #e2ebf2;border-radius:12px;padding:14px;background:#f8fbfd;display:flex;flex-direction:column;gap:8px}.real-case-card h3{margin:0;font-size:14px;color:#0f2c46;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}.real-case-card h3 span{font-size:11px;font-weight:600;color:#08736c;background:#e6f6f4;padding:2px 8px;border-radius:999px}.real-case-card p{margin:0;font-size:12px;color:#41586e;line-height:1.55}.real-case-links{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:5px;font-size:12px}.real-case-links a{color:#0b5cad;text-decoration:underline;word-break:break-word}@media (max-width:720px){.real-cases-grid{grid-template-columns:1fr}}</style>
<div class="real-cases-head"><div><h2>多行业真实公开信源案例（${escape(realCasesVerifiedDate)} 实测 · 原文外链可直达）</h2><small>${escape(realCasesDisclaimer)}</small></div><a class="btn" href="/demo/#page=diagnosis">进入交互式品牌诊断 ${icon('right')}</a></div>
<div class="real-cases-grid">${realIndustryCases
    .map(
      (c) =>
        `<article class="real-case-card"><h3>${escape(c.category)}<span>${escape(c.query)}</span></h3><p><b>缺口诊断：</b>${escape(c.unrankedInsight)}</p><ul class="real-case-links">${c.articles
          .slice(0, 3)
          .map(
            (a) =>
              `<li><a href="${escape(a.url)}" target="_blank" rel="noreferrer noopener">${escape(a.title)}</a>（${escape(a.source)} · ${escape(a.publishedAt)}）</li>`,
          )
          .join('')}</ul></article>`,
    )
    .join('')}</div>
</section>
<section class="metrics" aria-label="覆盖情况">
<article class="cover">
  <div><h2>已搜到的问题</h2><div class="figure"><b>${s.FOUND}</b> / ${s.total} 条</div>
  <div class="breakdown"><span>四平台均未搜到 <b>${s.NOT_FOUND}</b></span><span>待核实 <b>${s.PENDING}</b></span></div></div>
  <button disabled class="ring" data-quick="FOUND" aria-label="查看搜到的 ${s.FOUND} 条问题" style="--a:${rate(s.FOUND, s.total)};--b:${rate(s.FOUND + s.NOT_FOUND, s.total)}"><span>${rate(s.FOUND, s.total)}<small>覆盖率</small></span></button>
</article>
<article class="movement">
  <h2>${icon('trend')}较基线净新增</h2><div class="figure"><b>${s.net && s.net > 0 ? '+' : ''}${s.net}</b> 条 <small>${s.comparable} 条可比</small></div>
  <div class="change-buttons">
    <button disabled data-change-filter="gained" aria-pressed="false">新增 <b>${s.gained}</b> ${icon('right')}</button>
    <button disabled data-change-filter="lost" aria-pressed="false">丢失 <b>${s.lost}</b> ${icon('right')}</button>
  </div>
</article>
<article class="platforms"><h2>${icon('chart')}各平台搜到的问题 <small>单位 · 条</small></h2><div class="bars">${platformRows}</div></article>
</section>
<section class="sampling"><span>有效采样 <b>${s.valid}</b> / ${s.planned} 次</span><span class="track"><span style="width:${rate(s.valid, s.planned)}"></span></span><strong>${rate(s.valid, s.planned)}</strong>
<button disabled data-quick="PENDING" aria-label="查看待核实问题">还有 ${s.planned - s.valid} 次待核实 ${icon('right')}</button></section>
<section class="panel" id="questions">
<div class="total"><h2>${icon('list')}逐题检索结果</h2><span id="count" aria-live="polite">${s.total} 条</span>
<small class="hint" hidden>点击问题，查看四个平台的模拟回答</small></div>
<nav class="result-filters" hidden aria-label="按结论筛选"><div class="filters"><button data-filter="" aria-pressed="true">全部 <span>${s.total}</span></button>${resultButtons}</div>
<label class="search">${icon('search')}<input type="search" aria-label="搜索问题或编号" placeholder="搜索问题或编号"></label></nav>
<div hidden class="selection"><span></span><button type="button">重置筛选 ${icon('close')}</button></div>
<div class="scroll"><table><thead><tr><th>问题编号 / 自然问句</th>${platforms.map((p) => `<th>${platformNames[p]}</th>`).join('')}<th>独立结论</th><th>较基线</th><th aria-label="查看证据"></th></tr></thead><tbody>${table}</tbody></table>
<div hidden class="no-results">没有匹配的问题，请更换关键词或重置筛选。</div></div>
<p>每个问题只计一次。任一有效回答提及企业即为已搜到，四个有效回答均未提及才计为四平台均未搜到，其余待核实。</p></section>
</main>
<dialog aria-labelledby="question"><div class="sheet">
<div class="dialog-head"><strong>回答证据</strong><span class="demo">模拟数据，非平台实测</span><button class="close" aria-label="关闭">${icon('close')}</button></div>
<div class="detail"><div class="key"><span class="code"></span><span class="badge"></span><span class="comparison"></span></div>
<h2 id="question"></h2>
<div role="tablist" aria-label="回答平台">${tabs}</div>
<section id="evidence" role="tabpanel" tabindex="0">
<h3></h3><div class="body"></div><div class="meta"></div></section></div>
<div class="dialog-foot"><button class="copy">${icon('link')}复制本题链接</button><span role="status"></span>
<button class="prev btn">上一题</button><button class="next btn">下一题</button></div>
<input hidden class="url" readonly aria-label="本题链接"></div></dialog>
<script id="samples" type="application/json">${answersFor(report, evidence)}</script></body></html>`
}
