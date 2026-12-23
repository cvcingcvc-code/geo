import { unzipSync, strFromU8 } from 'fflate'
import { parse } from 'csv-parse/sync'
import { ensure, sha } from '../db'
import { percent } from '../../shared/cockpit'
import {
  platforms,
  platformNames,
  verdicts,
  changes,
  results,
  resultOf,
  validCount,
  compare,
  summarize,
  type Platform,
  type Cell,
} from '../../shared/coverage'

const tables = [
  'summary',
  'coverage',
  'gained',
  'lost',
  'uncovered',
  'pending',
  'evidence',
  'articles',
  'published',
  'next',
  'trend',
]
const names = new Set(['report.pdf', 'report.xlsx', ...tables.map((x) => x + '.csv')])
export const packetEntries = [...names, 'manifest.json']

// 封装前后分别检查。此处只信文件本身并重算明细，封存指纹另由服务器比对。
export function reviewDelivery(files: Record<string, Uint8Array>) {
  ensure(
    Object.keys(files).length === packetEntries.length &&
      packetEntries.every((n) => Object.hasOwn(files, n)),
    '交付包缺少文件或包含未登记内容',
  )
  const m = JSON.parse(strFromU8(files['manifest.json']))
  ensure(m.version === 2 && Array.isArray(m.files) && m.files.length === names.size, '版本或文件清单不一致')
  const expected = new Set(names)
  for (const item of m.files) {
    ensure(
      expected.delete(item.name) &&
        item.bytes === files[item.name].length &&
        sha(Buffer.from(files[item.name])) === item.sha256,
      '明细文件长度或摘要不一致',
    )
  }
  ensure(
    strFromU8(files['report.pdf'].slice(0, 5)) === '%PDF-' &&
      strFromU8(files['report.pdf'].slice(-50)).includes('%%EOF'),
    '报告损坏',
  )
  let total = 0
  const workbook = unzipSync(files['report.xlsx'], {
    filter: (f) => {
      total += f.originalSize
      ensure(total <= 128 * 1024 * 1024, '工作簿体积超出核验范围')
      return f.name === 'xl/workbook.xml'
    },
  })['xl/workbook.xml']
  ensure(
    workbook && (strFromU8(workbook).match(/<sheet\s/g) || []).length === tables.length,
    '工作表数量不一致',
  )
  const records = (table: string) =>
    parse(strFromU8(files[table + '.csv']), { columns: true, bom: true }) as Record<string, string>[]
  const coverage = records('coverage'),
    evidence = records('evidence')
  ensure(
    coverage.length <= 2000 &&
      new Set(coverage.map((row) => row['问题ID'])).size === coverage.length &&
      evidence.length === 4 * coverage.length,
    '独立题数或计划格数不一致',
  )
  const samples = coverage.map((row, i) => {
    const cells = {} as Record<Platform, Cell>
    for (const [idx, p] of platforms.entries()) {
      const proof = evidence[i * 4 + idx]
      const name = platformNames[p]
      const result = (Object.keys(verdicts) as Cell[]).find((v) => verdicts[v] === row[name])
      ensure(
        result &&
          proof['问题ID'] === row['问题ID'] &&
          proof['平台'] === name &&
          proof['状态'] === row[name],
        '平台证据与逐题结论不符',
      )
      cells[p] = result
    }
    const change = (Object.keys(changes) as (keyof typeof changes)[]).find(
      (v) => changes[v] === row['较上轮'],
    )
    ensure(
      change &&
        results[resultOf(cells)] === row['本轮结论'] &&
        4 - validCount(cells) === Number(row['待核实格数']),
      '判定或待核数量不一致',
    )
    const cumulativeChange = (Object.keys(changes) as (keyof typeof changes)[]).find(
      (k) => changes[k] === row['较基线'],
    )
    ensure(cumulativeChange, '缺少基线比较状态')
    // 条件不可比时即使两边齐全，也不能离线改判为增长。筛选包可能不带历史格。
    for (const [key, delta] of [
      ['上轮状态', change],
      ['基线状态', cumulativeChange],
    ] as const) {
      if (delta === 'incomparable') continue
      ensure(validCount(cells) === 4, '缺测问题不能计入可比变化')
      const prior: Partial<Record<Platform, Cell>> = {}
      for (const [idx, p] of platforms.entries()) {
        const status = evidence[i * 4 + idx][key]
        if (status === '—') continue
        const cell = (Object.keys(verdicts) as Cell[]).find((v) => verdicts[v] === status)
        ensure(cell, '历史状态无效')
        prior[p] = cell
      }
      if (Object.keys(prior).length) ensure(compare(cells, prior) === delta, '历史证据与逐题变化不符')
    }
    return { cells, change, cumulativeChange }
  })
  const summary = summarize(samples, m.summary.target)
  const cumulative = summarize(
    samples.map((s) => ({ ...s, change: s.cumulativeChange })),
    m.cumulative.target,
  )
  for (const key of Object.keys(cumulative) as (keyof typeof cumulative)[])
    ensure(cumulative[key] === m.cumulative[key], '累计口径与逐题复算不符 ' + key)
  const table = parse(strFromU8(files['summary.csv']), { bom: true }) as [string, string][]
  const data = new Map(table)
  const signed = (n: number | null) =>
    n === null ? '无可比项' : n > 0 ? "'+" + n : n < 0 ? "'" + n : String(n)
  // 旧版归档直接对浮点百分数执行 toFixed，继续按生成时的算法核验。
  const currentRounding = m.rounding === 'half-up'
  const expectedSummary: Record<string, string | number> = {
    服务前已覆盖: m.baseline ?? '无明确基线',
    本轮独立问题: summary.total,
    当前覆盖: summary.FOUND,
    上轮可比问题: summary.comparable,
    本轮新增: summary.gained,
    本轮丢失: summary.lost,
    本轮净新增: signed(summary.net),
    累计净新增: signed(cumulative.net),
    持续覆盖: summary.kept,
    持续未覆盖: summary.missed,
    未覆盖: summary.NOT_FOUND,
    待核实: summary.PENDING,
    计划格数: summary.planned,
    有效采样: summary.valid,
    平台提及次数: summary.hits,
    覆盖率: currentRounding
      ? percent(summary.FOUND, summary.total, '无可用问题')
      : summary.total
        ? ((summary.FOUND * 100) / summary.total).toFixed(1) + '%'
        : '无可用问题',
    有效采样率: currentRounding
      ? percent(summary.valid, summary.planned, '无样本')
      : summary.planned
        ? ((summary.valid / summary.planned) * 100).toFixed(1) + '%'
        : '无样本',
  }
  ensure(data.size === table.length, '客户摘要字段重复')
  for (const [k, v] of Object.entries(expectedSummary))
    ensure(data.get(k) === String(v), '客户摘要与逐题复算不符 ' + k)
  for (const k of Object.keys(summary) as (keyof typeof summary)[]) {
    if (k !== 'gap') ensure(summary[k] === m.summary[k], '汇总与逐题复算不符 ' + k)
  }
  for (const [table, key, mark] of [
    ['gained', '较上轮', changes.gained],
    ['lost', '较上轮', changes.lost],
    ['uncovered', '本轮结论', results.NOT_FOUND],
    ['pending', '本轮结论', results.PENDING],
  ]) {
    ensure(
      JSON.stringify(records(table)) === JSON.stringify(coverage.filter((r) => r[key] === mark)),
      '分项清单与覆盖表不符 ' + table,
    )
  }
  return m
}
