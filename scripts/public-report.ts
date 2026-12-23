import { readFileSync } from 'node:fs'
import { changes, platformNames, platforms, results, verdicts } from '../shared/coverage'
import type { ExportData } from '../server/services/reports'

const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export function publicReport(report: ExportData, root: string) {
  if (report.round.entry !== 'demo' || !report.round.sealed || report.limited || report.rows.length !== 150)
    throw Error('请检查演示样本')
  const { summary: s, rows, round } = report
  const css = readFileSync(root + '/netlify-demo/overview.css', 'utf8')
  const logo = readFileSync(root + '/public/logo.svg', 'utf8').replace(
    '<svg ',
    '<svg width="34" aria-hidden="true" ',
  )
  const rate = (n: number, d: number) => ((100 * n) / d).toFixed(1) + '%'
  const table = rows
    .map((row) => {
      const cell = (label: string, text: string, tone: string) =>
        `<td data-label="${label}" class="${tone}">${text}</td>`
      return `<tr data-result="${row.result}"><td><small>${escape(row.qid)}</small>${escape(row.text)}</td>${platforms.map((p) => cell(platformNames[p], verdicts[row.cells[p]], row.cells[p] === 'HIT' ? 'yes' : row.cells[p] === 'UNKNOWN' ? 'wait' : '')).join('')}${cell('结论', results[row.result], row.result === 'FOUND' ? 'yes' : row.result === 'PENDING' ? 'wait' : '')}${cell('较基线', changes[row.change], row.change === 'gained' ? 'yes' : '')}</tr>`
    })
    .join('')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#103857"><title>${escape(round.entity.name)} · 检索概览 | 基连互动 GEO</title><link rel="icon" href="/logo.svg"><style>${css}</style><script src="/overview.js" defer></script></head>
<body data-geo-preview><header><section>${logo} 基连互动 <em>GEO</em><small>模拟数据，非平台实测</small></section></header>
<main><div class="headline"><div><h1>${escape(round.entity.name)} · 检索概览</h1><small>第 ${round.no} 轮复测　/　${s.total} 个独立问题　/　4 个问答平台</small></div><a class="action" href="/demo">进入工作台 <span aria-hidden="true">→</span></a></div>
<article><aside class="row"><div>已搜到的问题<b>${s.FOUND} <small>/ ${s.total} 条</small></b><small>四平台均未搜到 ${s.NOT_FOUND} · 待核实 ${s.PENDING}</small></div><i style="background:conic-gradient(#17c6ae ${rate(s.FOUND, s.total)},#8aa6c3 0 ${rate(s.FOUND + s.NOT_FOUND, s.total)},#ffbd59 0)"><span>${rate(s.FOUND, s.total)}</span></i></aside>
<aside>有效采样<b>${s.valid} <small>/ ${s.planned} 次</small></b><progress aria-label="采样进度" value="${s.valid}" max="${s.planned}"></progress><br><small>采样进度 ${rate(s.valid, s.planned)}</small></aside>
<aside>较基线净新增<b class="yes">${s.net && s.net > 0 ? '+' : ''}${s.net} <small>条</small></b><small>${s.comparable} 条可比 · 新增 ${s.gained} · 丢失 ${s.lost}</small></aside></article>
<footer><div class="total"><h2>逐题检索结果</h2><small id="count" aria-live="polite">${s.total} 条</small><button hidden class="print">打印报告</button></div>
<nav hidden aria-label="按结论筛选"><button class="active" data-filter="" aria-pressed="true">全部</button>${Object.entries(
    results,
  )
    .map(([key, label]) => `<button data-filter="${key}" aria-pressed="false">${label}</button>`)
    .join('')}<input type="search" aria-label="搜索问题或编号" placeholder="搜索问题或编号"></nav>
<div class="scroll"><table><thead><tr><th>问题编号 / 自然问句</th><th>豆包</th><th>千问</th><th>元宝</th><th>DeepSeek</th><th>独立结论</th><th>较基线</th></tr></thead><tbody>${table}</tbody></table><div hidden class="no-results">没有匹配的问题，请更换关键词或筛选条件。</div></div>
<p><small>同一问题跨平台只计一次。至少一个有效回答提及企业，计为已搜到。四个有效回答均未提及，计为四平台均未搜到。其余待核实。</small></p></footer></main></body></html>`
}
