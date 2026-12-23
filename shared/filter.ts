import type { MatrixRow } from '../server/services/rounds'
import { platforms, type Platform } from './coverage'
export const emptyFilter = {
  search: '',
  topic: '',
  verdict: '',
  platform: '',
  value: '',
  change: '',
  evidence: '',
  draw: '',
  risk: '',
  gap: '',
  baseline: '',
}
export type Filter = typeof emptyFilter
export function filterRows(rows: MatrixRow[], filters: Filter, sample?: string[]) {
  const { search, topic, verdict, platform, value, change, evidence, draw, risk, gap } = filters
  return rows.filter((row) => {
    if (
      search &&
      !(row.qid + ' ' + row.text + ' ' + row.topic).toLowerCase().includes(search.trim().toLowerCase())
    )
      return false
    if (
      (topic && topic !== row.topic) ||
      (verdict && row.result !== verdict) ||
      (change && row.change !== change)
    )
      return false
    if (filters.baseline && row.baseline !== 'FOUND') return false
    if ((draw && !sample?.includes(row.qid)) || (risk && !row.risk) || (gap && !row.missing)) return false
    const candidate = platform ? platforms.filter((p) => p === platform) : platforms
    if (value || platform) {
      if (!candidate.some((p) => row.cells[p] === (value || 'HIT'))) return false
    }
    if (evidence) {
      const check = (p: Platform) =>
        row.result === 'FOUND' ? row.cells[p] === 'HIT' && row.meta[p].available : row.meta[p].available
      const ok = candidate.some(check)
      if ((evidence === 'yes' && !ok) || (evidence === 'no' && ok)) return false
    }
    return true
  })
}
export function activeFilter(f: Filter) {
  return Object.values(f).some(Boolean)
}
