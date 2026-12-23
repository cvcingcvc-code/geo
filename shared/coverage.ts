export const platforms = ['doubao', 'qwen', 'yuanbao', 'deepseek'] as const
export type Platform = (typeof platforms)[number]
export const platformNames = { doubao: '豆包', qwen: '千问', yuanbao: '元宝', deepseek: 'DeepSeek' }
export const entries = { app: 'App 实测', web: '网页实测', api: '官方 API 检测', demo: '模拟演示' }
export type Entry = keyof typeof entries
export const verdicts = { HIT: '搜到', MISS: '未提及', UNKNOWN: '待核实' }
export const results = { FOUND: '已搜到', NOT_FOUND: '四平台均未搜到', PENDING: '待核实' }
export const changes = {
  gained: '新增',
  kept: '保持',
  lost: '丢失',
  missed: '持续未搜到',
  incomparable: '不可比',
}
export type Cell = keyof typeof verdicts
export type Result = keyof typeof results
export type Change = keyof typeof changes
export type Cells = Partial<Record<Platform, Cell>>
export const resultOf = (row: Cells): Result => {
  const cells = platforms.map((p) => row[p] ?? 'UNKNOWN')
  if (cells.includes('HIT')) return 'FOUND'
  if (cells.every((v) => v === 'MISS')) return 'NOT_FOUND'
  return 'PENDING'
}
export const validCount = (row: Cells) => platforms.filter((p) => row[p] && row[p] !== 'UNKNOWN').length
export function compare(cells: Cells, before?: Cells, same = true): Change {
  if (!same || !before || validCount(cells) !== 4 || validCount(before) !== 4) return 'incomparable'
  const prev = resultOf(before) === 'FOUND',
    now = resultOf(cells) === 'FOUND'
  return prev ? (now ? 'kept' : 'lost') : now ? 'gained' : 'missed'
}
export function summarize(rows: { cells: Cells; change: Change }[], target: number) {
  const n = {
    FOUND: 0,
    NOT_FOUND: 0,
    PENDING: 0,
    gained: 0,
    lost: 0,
    kept: 0,
    missed: 0,
    incomparable: 0,
    valid: 0,
    hits: 0,
  }
  for (const row of rows) {
    n[resultOf(row.cells)]++
    n[row.change]++
    n.valid += validCount(row.cells)
    n.hits += platforms.filter((p) => row.cells[p] === 'HIT').length
  }
  const total = rows.length,
    comparable = total - n.incomparable
  return {
    ...n,
    total,
    target,
    gap: Math.max(0, target - total),
    planned: total * 4,
    comparable,
    net: comparable ? n.gained - n.lost : null,
  }
}
