import { unzipSync, strFromU8 } from 'fflate'
import { parse } from 'csv-parse/sync'
import { ensure, sha } from '../db'
import {
  platforms,
  platformNames,
  verdicts,
  changes,
  results,
  resultOf,
  validCount,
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
    return { cells, change }
  })
  const summary = summarize(samples, m.summary.target)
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
