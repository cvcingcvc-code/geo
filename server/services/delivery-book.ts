import { reviewDelivery } from './validate-delivery'
import { zipSync, strToU8, unzipSync } from 'fflate'
import { changes, platformNames, platforms, results, verdicts } from '../../shared/coverage'
import type { Ctx } from '../auth'
import { ensure, sha } from '../db'
import { formatDate, pdfFor, safeCSV, type ExportData } from './reports'
import { cockpit } from './cockpit'
import { percent } from '../../shared/cockpit'

type Table = { sheet: string; file: string; data: (string | number)[][] }
const sign = (n: number | null) => (n === null ? '无可比项' : n > 0 ? '+' + n : String(n))
export const excelMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function deliveryTables(ctx: Ctx, d: ExportData): Table[] {
  ensure(d.round.pid === ctx.pid, '报告与企业不匹配', 403)
  const { summary: s, brief: b } = d
  const full =
    d.round.scope === 'formal' && !d.filtered ? cockpit(ctx, d.round.id, 'export', b.until) : null
  const history = new Map(full?.rows.map((row) => [row.qid, row]))
  const signals = full?.signals
  const analyzed = (count: number) => (signals?.eligible ? count : '无可分析样本')
  // 定时归档只存统计和索引，逐条回答引用在手动导出时按当时授权重新读取。
  const signalByCell = new Map(
    (d.scheduled ? [] : (signals?.items ?? [])).map((item) => [
      JSON.stringify([item.qid, item.platform]),
      item,
    ]),
  )
  const linked = new Map<string, string[]>()
  if (b.articles.length || b.posts.length) {
    const sections = ctx.db.all<{ article: string; version: number; qid: string }>(
      `SELECT DISTINCT v.article,v.version,d.qid FROM versions v
    JOIN sections s ON s.versionId=v.id JOIN decisions d ON d.id=s.decision AND d.pid=v.pid
    WHERE v.pid=? AND v.created<? AND d.created<? ORDER BY d.qid`,
      ctx.pid,
      b.until,
      b.until,
    )
    for (const s of sections) {
      const k = s.article + '/' + s.version
      const list = linked.get(k) ?? []
      list.push(s.qid)
      linked.set(k, list)
    }
  }
  const linkedQuestions = (x: { article: string; version: number }) =>
    linked.get(x.article + '/' + x.version)?.join('、') ?? ''
  const overview: Table['data'] = [
    ['基连互动 GEO', d.title],
    ['报告范围', d.stamp],
    ['检测条件', d.context],
    ['期间', b.scope],
    ['本期工作', b.work],
    ['前后变化', b.summary],
    ['服务前已覆盖', b.baseline ?? '无明确基线'],
    ['合同问题数', d.contract?.target ?? '探索批次'],
    ['本轮独立问题', s.total],
    ['当前覆盖', s.FOUND],
    ['覆盖率', b.rate],
    ['上轮可比问题', s.comparable],
    ['本轮新增', s.gained],
    ['本轮丢失', s.lost],
    ['本轮净新增', sign(s.net)],
    ['累计净新增', sign(b.cumulative.net)],
    ['持续覆盖', s.kept],
    ['持续未覆盖', s.missed],
    ['未覆盖', s.NOT_FOUND],
    ['待核实', s.PENDING],
    ['计划格数', s.planned],
    ['有效采样', s.valid],
    ['平台提及次数', s.hits],
    ['有效采样率', percent(s.valid, s.planned, '无样本')],
    ...(signals
      ? [
          ['可分析回答', signals.eligible],
          ['明确推荐', analyzed(signals.recommended)],
          ['明确首推', analyzed(signals.first)],
          ['正式引用次数', analyzed(signals.citations)],
          ['去重来源', analyzed(signals.sources)],
          ['已核验发布链接获引用', analyzed(signals.verified)],
          ['发布核验口径', '采样不早于发布，且交付截止前该发布的最后一次核验通过。'],
        ]
      : []),
    [
      '证据范围',
      d.scheduled
        ? '定时包保留索引。请登录并按当前授权核对回答来源。'
        : '引用仅含可分析、可导出且仍在留存期的回答。空白不表示平台未引用。',
    ],
    ['下一步', b.next],
    ['解释', '四个平台命中同一问题仅计一条。采样前后变化不能证明文章导致了变化。'],
  ]
  const header = [
    '问题ID',
    '客户原问',
    '核心关键词',
    '所属主题',
    '类别',
    ...platforms.map((p) => platformNames[p]),
    '本轮结论',
    '较上轮',
    '较基线',
    '首次发现时间',
    '待核实格数',
    '已复核格数',
  ]
  const matrix = d.rows.map((x, i) => {
    const past = history.get(x.qid)
    return [
      x.qid,
      x.text,
      past?.keyword || '',
      x.topic,
      x.kind,
      ...platforms.map((p) => verdicts[x.cells[p]]),
      results[x.result],
      changes[x.change],
      changes[b.comparison[i].change],
      formatDate(past?.firstSeen ?? null),
      x.missing,
      platforms.filter((p) => !x.meta[p].limited && x.meta[p].reviewed).length,
    ]
  })
  const part = (
    sheet: string,
    file: string,
    condition: (x: ExportData['rows'][number]) => boolean,
  ): Table => ({ sheet, file, data: [header, ...matrix.filter((_, i) => condition(d.rows[i]))] })
  const evidence: Table['data'] = [
    [
      '问题ID',
      '平台',
      '采样时间',
      '状态',
      '理由',
      '记录编号',
      '审核',
      '可回放',
      '基线状态',
      '上轮状态',
      '推荐位置',
      '回答引用',
      '引用已核验发布链接',
    ],
  ]
  for (const row of d.rows)
    for (const p of platforms) {
      const m = row.meta[p],
        past = history.get(row.qid),
        signal = signalByCell.get(JSON.stringify([row.qid, p]))
      evidence.push([
        row.qid,
        platformNames[p],
        formatDate(m.observed),
        verdicts[row.cells[p]],
        m.reason,
        m.selected ?? '',
        m.limited ? '受限' : m.reviewed ? '已复核' : '未复核',
        m.available ? '是' : '否',
        past?.baseline ? verdicts[past.baseline.cells[p]] : '—',
        past?.previous ? verdicts[past.previous.cells[p]] : '—',
        signal?.position === 'first' ? '第一推荐' : signal?.position === 'recommended' ? '推荐' : '',
        signal?.citations.join(' ') ?? '',
        signal?.verified.join(' ') ?? '',
      ])
    }
  const plan: Table['data'] = [['问题ID', '问题', '处理顺序', '下一步']]
  for (const row of d.rows) {
    if (row.missing)
      plan.push([
        row.qid,
        row.text,
        '1 · 检查证据',
        `核对 ${row.missing} 个缺测或受限格，先检查授权，再按原条件复测。`,
      ])
    else if (row.change === 'lost')
      plan.push([row.qid, row.text, '2 · 复核丢失', '对照两轮回答，核对近期页面改动、来源与品牌别名。'])
    else if (row.result === 'NOT_FOUND')
      plan.push([row.qid, row.text, '3 · 补全资料', '核对公开资料与客户原问，补充已核实的事实并送审。'])
  }
  return [
    { sheet: '客户摘要', file: 'summary', data: overview },
    part('逐题覆盖', 'coverage', () => true),
    part('本轮新增', 'gained', (x) => x.change === 'gained'),
    part('本轮丢失', 'lost', (x) => x.change === 'lost'),
    part('未覆盖', 'uncovered', (x) => x.result === 'NOT_FOUND'),
    part('待核实', 'pending', (x) => x.result === 'PENDING'),
    { sheet: '证据索引', file: 'evidence', data: evidence },
    {
      sheet: '文章生产',
      file: 'articles',
      data: [
        ['文章ID', '当前版本', '渠道', '已审核标题', '创建时间', '审批时间', '关联问题'],
        ...b.articles.map((x) => [
          x.article,
          x.version,
          x.channel,
          x.title,
          formatDate(x.created),
          formatDate(x.approved),
          linkedQuestions(x),
        ]),
      ],
    },
    {
      sheet: '发布回填',
      file: 'published',
      data: [
        ['文章ID', '版本', '渠道', '已核验链接', '发布时间', '核验时间', '关联问题', '截止时核验结果'],
        ...b.posts.map((x) => [
          x.article,
          x.version,
          x.channel,
          x.url || '—',
          formatDate(x.published),
          formatDate(x.verified),
          linkedQuestions(x),
          x.status,
        ]),
      ],
    },
    { sheet: '下阶段计划', file: 'next', data: plan },
    {
      sheet: '各轮趋势',
      file: 'trend',
      data: [
        ['轮次', '版本', '封存时间', '问题数', '已搜到', '未覆盖', '待核实', '新增', '丢失', '净新增'],
        ...d.trend.map((t) => [
          t.no,
          t.version,
          formatDate(t.created),
          t.total,
          t.FOUND,
          t.NOT_FOUND,
          t.PENDING,
          t.gained,
          t.lost,
          sign(t.net),
        ]),
      ],
    },
  ]
}

export async function workbook(tables: Table[]) {
  const { default: write } = await import('write-excel-file/universal-single-thread')
  return Buffer.from(
    await write(
      tables.map(({ sheet, data }) => ({
        sheet,
        stickyRowsCount: 1,
        stickyColumnsCount: 1,
        columns: data[0].map((_, i) => ({
          width: i === 1 ? (sheet === '客户摘要' ? 94 : 52) : i === 0 ? 23 : 21,
        })),
        data: data.map((cells, i) =>
          cells.map((value) =>
            i === 0
              ? {
                  value: String(value),
                  type: String,
                  fontWeight: 'bold' as const,
                  color: '#FFFFFF',
                  backgroundColor: '#10405C',
                }
              : typeof value === 'number'
                ? value
                : {
                    type: String,
                    value: value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').slice(0, 32767),
                  },
          ),
        ),
      })),
    ).toArrayBuffer(),
  )
}

// 在首个异步操作前固定每个表的内容，不夹入并行编辑和权限变更。
export async function deliveryPackage(ctx: Ctx, d: ExportData) {
  return renderDelivery(d, deliveryTables(ctx, d))
}
export async function renderDelivery(d: ExportData, tables: ReturnType<typeof deliveryTables>) {
  const files: Record<string, Uint8Array> = {}
  for (const table of tables) files[table.file + '.csv'] = strToU8(safeCSV(table.data))
  files['report.xlsx'] = await workbook(tables)
  files['report.pdf'] = await pdfFor(d)
  const manifest = {
    version: 2,
    rounding: 'half-up',
    company: d.round.entity.name,
    entry: d.round.entry,
    period: d.brief.period,
    range: d.brief.range,
    round: d.round.id,
    seal: d.sealDigest,
    scope: d.stamp,
    summary: d.summary,
    baseline: d.brief.baseline,
    cumulative: d.brief.cumulative,
    files: Object.entries(files).map(([name, bytes]) => ({
      name,
      bytes: bytes.length,
      sha256: sha(Buffer.from(bytes)),
    })),
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2))
  return Buffer.from(zipSync(files, { level: 3 }))
}
export function verifyPackage(bytes: Uint8Array, d: ExportData) {
  const files = unzipSync(bytes)
  const manifest = reviewDelivery(files)
  ensure(
    manifest.round === d.round.id &&
      manifest.seal === d.sealDigest &&
      JSON.stringify(manifest.summary) === JSON.stringify(d.summary),
    '验收失败，报告与封存口径不匹配',
  )

  return manifest
}
