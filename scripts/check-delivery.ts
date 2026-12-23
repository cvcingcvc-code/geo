// 本地离线复算本系统导出的 ZIP，不读取业务库，也不将内容解压到磁盘。
import { packetEntries, reviewDelivery } from '../server/services/validate-delivery'
import { readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { unzipSync } from 'fflate'
import { parse } from 'csv-parse/sync'
import { z } from 'zod'
import {
  changes,
  platforms,
  platformNames,
  results,
  verdicts,
  resultOf,
  summarize,
  validCount,
  type Platform,
  type Cell,
} from '../shared/coverage'

function check(value: unknown, reason: string): asserts value {
  if (!value) throw new Error(reason)
}
const descriptor = z.object({
  version: z.literal(1),
  id: z.string().min(1),
  stamp: z.string().min(1),
  ids: z.array(z.string()).max(2000),
  summary: z.record(z.string(), z.number().nullable()),
  contract: z.object({ included: z.number(), target: z.number(), gap: z.number() }).nullable(),
  files: z
    .array(
      z.object({
        name: z.string(),
        bytes: z.number().positive(),
        sha256: z.string().regex(/^[a-f\d]{64}$/),
      }),
    )
    .length(5),
})
const zip = process.argv[2]
check(zip && zip.endsWith('.zip'), '请传入本系统生成的完整 ZIP 路径')
check(statSync(zip).size <= 64 * 1024 * 1024, '压缩包超过本机预检上限 64 MB')
const legacy = new Set([
  'manifest.json',
  'matrix.csv',
  'evidence.csv',
  'attempts.csv',
  'decisions.csv',
  'report.pdf',
])
const expected = new Set([...legacy, ...packetEntries])
let volume = 0
const parts = unzipSync(readFileSync(zip), {
  filter: (file) => {
    check(expected.delete(file.name), '文件组成与交付包不一致')
    volume += file.originalSize
    check(volume <= 128 * 1024 * 1024, '文件总量超过本机预检上限 128 MB')
    return true
  },
})
if (parts['coverage.csv']) {
  const m = reviewDelivery(parts)
  console.info(
    '交付包内部一致性通过。问题',
    m.summary.total,
    '计划格',
    m.summary.planned,
    '有效',
    m.summary.valid,
    '新增',
    m.summary.gained,
    '丢失',
    m.summary.lost,
  )
  process.exit(0)
}
check(
  Object.keys(parts).length === legacy.size && [...legacy].every((n) => Object.hasOwn(parts, n)),
  '缺少文件',
)
const decode = (name: string) => new TextDecoder('utf-8', { fatal: true }).decode(parts[name])
const m = descriptor.parse(JSON.parse(decode('manifest.json')))
check(new Set(m.files.map((f) => f.name)).size === 5, '清单包含重复文件')
for (const f of m.files) {
  check(f.name !== 'manifest.json' && Object.hasOwn(parts, f.name), '清单文件不匹配')
  check(
    parts[f.name].length === f.bytes &&
      createHash('sha256').update(parts[f.name]).digest('hex') === f.sha256,
    '文件长度或摘要错误，需重新获取交付包',
  )
}
check(Buffer.from(parts['report.pdf'].subarray(0, 4)).toString() === '%PDF', 'PDF 签名头异常')
const records = (name: string) =>
  parse(decode(name + '.csv'), { columns: true, bom: true }) as Record<string, string>[]
const getId = (row: Record<string, string>) => row['问题ID'].replace(/^'-/, '-')
const questions = records('matrix'),
  proofs = records('evidence'),
  attempts = records('attempts'),
  docs = records('decisions')
const ids = new Set(m.ids)
check(
  ids.size === m.ids.length && m.ids.length === questions.length && proofs.length === questions.length * 4,
  '题单数量不一致',
)
check(
  [...attempts, ...docs].every((x) => ids.has(getId(x))),
  '检测记录或决策超出导出题单范围',
)
check(
  [...attempts, ...proofs, ...docs, ...questions].every((row) => row['报告范围'] === m.stamp),
  '记录与报告标注的范围不一致',
)
const known = new Set<string>()
const perCell = new Map<string, Record<string, string>[]>()
for (const log of attempts) {
  const id = log['记录ID']
  check(id && !known.has(id), '采样尝试编号为空或重复')
  known.add(id)
  const key = getId(log) + '|' + log['平台']
  const list = perCell.get(key) ?? []
  check(Number(log['尝试序号']) === list.length + 1, '尝试序号不连续')
  check(['是', '否'].includes(log['当前选中']), '采样选中标记无效')
  list.push(log)
  perCell.set(key, list)
}
const docIds = new Set(docs.map(getId))
check(docIds.size === ids.size, '选题记录缺失')
const samples = questions.map((row, i) => {
  const qid = getId(row)
  check(qid === m.ids[i], '矩阵与清单的问题编号或顺序不符')
  check(row['采样编号'] === m.id, '采样轮次不一致')
  const cells = {} as Record<Platform, Cell>
  for (const [j, p] of platforms.entries()) {
    const key = platformNames[p],
      e = proofs[i * 4 + j]
    check(
      getId(e) === qid && e['平台'] === key && e['状态'] === row[key],
      '第 ' + (i + 1) + ' 题的证据目录与矩阵不符',
    )
    const ref = qid + '|' + key
    const list = perCell.get(ref) ?? []
    const selected = list.filter((x) => x['当前选中'] === '是')
    check(list.length === Number(e['尝试次数']), '采样次数与证据目录不一致')
    check(
      list.length
        ? selected.length === 1 &&
            selected[0]['记录ID'] === e['记录ID'] &&
            selected[0]['采样时间'] === e['采样时间']
        : !e['记录ID'],
      '采样尝试与证据选择不一致',
    )
    perCell.delete(ref)
    const match = (Object.keys(verdicts) as Cell[]).find((k) => verdicts[k] === row[key])
    check(match, '不能识别平台结果')
    check(list.length || match === 'UNKNOWN', '缺测不能算作有效采样')
    cells[p] = match
  }
  const change = (Object.keys(changes) as (keyof typeof changes)[]).find((k) => changes[k] === row['变化'])
  check(
    change &&
      results[resultOf(cells)] === row['独立结论'] &&
      Number(row['待核次数']) === 4 - validCount(cells),
    '独立结论、待核次数或变化标记异常',
  )
  return { cells, change }
})
check(!perCell.size, '存在不属于任何计划格的采样尝试')
const c = m.contract
check(!c || (c.included >= ids.size && c.gap === Math.max(0, c.target - c.included)), '合同进度不符')
const summary = { ...summarize(samples, c?.target || Number(m.summary.target)), gap: c?.gap ?? 0 }
for (const key of Object.keys(summary) as (keyof typeof summary)[])
  check(summary[key] === m.summary[key], '汇总不一致，字段 ' + key)
console.info('交付包内部一致性通过。问题', ids.size, '计划格', proofs.length, '可导出尝试', attempts.length)
console.info(
  '已搜到',
  summary.FOUND,
  '四平台均未搜到',
  summary.NOT_FOUND,
  '待核实',
  summary.PENDING,
  '有效采样',
  summary.valid,
)
console.info('变化按包内标记汇总。来源真实性及前轮原始证据须另行核对。')
