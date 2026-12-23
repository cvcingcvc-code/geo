import { platformNames } from './coverage'
import { listCSV } from './production-files'

export const expenseChannels = {
  ...platformNames,
  generation: '模型辅助',
  unknown: '平台待核实',
  other: '其他服务',
}
export type ExpenseChannel = keyof typeof expenseChannels
export const expenseStates = {
  all: '全部核账状态',
  settled: '已核账',
  pending: '待核账',
  overrun: '实付超预占',
}
export type ExpenseEntry = {
  created: number
  channel: ExpenseChannel
  roundNo: number | null
  reservedCents: number
  actualCents: number | null
  settledAt: number | null
}
export const beijingOffset = 8 * 3600_000
export const beijingTime = (ms: number) =>
  new Date(ms + beijingOffset).toISOString().slice(0, 19).replace('T', ' ')
export function serviceName(channel: ExpenseChannel) {
  return channel === 'generation' || channel === 'other'
    ? expenseChannels[channel]
    : '官方 API · ' + expenseChannels[channel]
}
export function expenseStatus(row: ExpenseEntry) {
  return row.actualCents === null
    ? '待核账'
    : row.actualCents > row.reservedCents
      ? '已核账 · 超预占'
      : '已核账'
}
export function expenseCSV(rows: ExpenseEntry[]) {
  return listCSV([
    [
      '预占时间（北京时间）',
      '服务与平台',
      '轮次',
      '原预占（元）',
      '已核账实付（元）',
      '核账状态',
      '核账时间（北京时间）',
    ],
    ...rows.map((r) => [
      beijingTime(r.created),
      serviceName(r.channel),
      r.roundNo ?? '',
      (r.reservedCents / 100).toFixed(2),
      r.actualCents === null ? '' : (r.actualCents / 100).toFixed(2),
      expenseStatus(r),
      r.settledAt === null ? '' : beijingTime(r.settledAt),
    ]),
  ])
}
