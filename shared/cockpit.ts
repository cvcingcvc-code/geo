import { cleanBody } from './monitor'

const day = 86_400_000
const offset = 8 * 3_600_000
export function outcomeChange(before: number | null, current: number | null, confirmedDays: number) {
  if (confirmedDays !== 30 || before === null || current === null) return null
  return current - before
}
// 先按整数千分比取整，防止浮点数误差使 23 / 80 的显示值变成 28.7%。
export function percent(value: number, total: number, empty = '—') {
  return total ? (Math.round((value * 1000) / total) / 10).toFixed(1) + '%' : empty
}
export const periods = {
  today: '今天',
  yesterday: '昨天',
  week: '近 7 天',
  month: '近 30 天',
  calendar: '本月',
  all: '服务全周期',
} as const
export type Period = keyof typeof periods
export const beijingDay = (ms: number) => Math.floor((ms + offset) / day) * day - offset
// [含, 不含)，不用运行机器或访问者所在时区切日。
export function dateWindow(period: Period, now: number): [number, number] {
  const midnight = beijingDay(now)
  if (period === 'yesterday') return [midnight - day, midnight]
  const start = {
    today: midnight,
    week: midnight - 6 * day,
    month: midnight - 29 * day,
    calendar: midnight - (new Date(midnight + offset).getUTCDate() - 1) * day,
    all: 0,
  }
  return [start[period], midnight + day]
}

// 仅识别正文里直接指向已命中实体的明确推荐。未识别、负向及疑问句均不作推荐。
// 平台提及、明确推荐、排在第一位分别计算，不能从正文首次出现位置推断推荐顺序。
export function recommendation(body: string, match: string) {
  if (!match) return null
  const text = cleanBody(body).toLowerCase()
  if (/不推荐|不宜|不建议|勿选|慎重|谨慎|投诉|欺诈|风险|负面|违规|骗局|存疑|无法推荐|并非推荐/.test(text))
    return null
  const entity = match.normalize('NFKC').trim().toLowerCase()
  if (!entity) return null
  let found = false
  for (const sentence of text.split(/[\n。！!；;]/)) {
    const prefix = sentence
      .trim()
      .match(/^(首选|首推|第一推荐|第一位推荐|优先推荐|明确推荐|推荐|我推荐|建议选择)\s*[:：]?\s*/)
    if (!prefix || /[?？]/.test(sentence)) continue
    const rest = sentence.trim().slice(prefix[0].length)
    if (!rest.startsWith(entity) || !/^(?:$|[\s,，、:：()（）])/.test(rest.slice(entity.length))) continue
    if (/^(首选|首推|第一推荐|第一位推荐)$/.test(prefix[1])) return 'first' as const
    found = true
  }
  return found ? ('recommended' as const) : null
}
