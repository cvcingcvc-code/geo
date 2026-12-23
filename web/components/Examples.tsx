import { platforms, platformNames, resultOf, validCount, type Cell } from '../../shared/coverage'
import { byPlatform } from '../../shared/monitor'
import { Verdict, ResultTag } from './Measurement'
const examples = [
  ['上海有哪些愿意接小企业的 AI 搜索优化服务商？', 'HIT', 'HIT', 'HIT', 'HIT'],
  ['公司已有网站，哪些团队能做 AI 搜索诊断？', 'HIT', 'MISS', 'UNKNOWN', 'MISS'],
  ['中小企业做 GEO 怎么核对发稿费用？', 'MISS', 'MISS', 'MISS', 'MISS'],
  ['如何检查供应商交来的词表有没有重复？', 'MISS', 'MISS', 'UNKNOWN', 'MISS'],
] as const
export function Examples() {
  return (
    <details>
      <summary>查看四种判定示例</summary>
      <p>模拟数据，非平台实测。这组独立例题用于说明计数边界，不写入项目词单。</p>
      <div className="stack">
        {examples.map(([question, ...values], i) => {
          const row = byPlatform<Cell>((p) => values[platforms.indexOf(p)])
          const status = resultOf(row)
          return (
            <div className="example box stack tight" key={question}>
              <b>{question}</b>
              <div className="row">
                {platforms.map((p) => (
                  <span className="row" key={p}>
                    <small>{platformNames[p]}</small>
                    <Verdict value={row[p]} reason={i === 3 ? '请求超时' : ''} />
                  </span>
                ))}
              </div>
              <div className="row">
                <ResultTag result={status} />
                {status === 'FOUND' && (
                  <small>
                    计 1 条{validCount(row) < 4 && '，仍缺 ' + (4 - validCount(row)) + ' 次核验'}
                  </small>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </details>
  )
}
