import type { Cell, Platform } from '../shared/coverage'
// 仅演示库使用。按格生成原始条件，不预写汇总结果。
export function sample(previous: boolean): Record<Platform, Cell>[] {
  return Array.from({ length: 150 }, (_, index) => {
    const i = index + 1
    const yes = (v: boolean) => (v ? 'HIT' : 'MISS')
    return {
      doubao: yes(previous ? i <= 58 || [69, 70].includes(i) : i <= 40),
      qwen: yes(!previous && (i <= 10 || (i > 40 && i <= 60))),
      yuanbao: i > 130 ? 'UNKNOWN' : yes(!previous && (i <= 12 || (i > 60 && i <= 68))),
      deepseek: yes(!previous && i <= 10),
    }
  })
}
