import { useEffect, useState } from 'react'
import { entries, platforms, platformNames, type Platform } from '../../shared/coverage'
import { percent } from '../../shared/cockpit'
import type { PlatformMetricsData } from '../../server/services/platform-metrics'
import { downloadFile, errorText, fmt, request, useApp } from '../api'
import { Alert, Button, Card, Tag } from './UI'

const rates = {
  valid: '检测有效率',
  mention: '自然提及率',
  recommended: '明确推荐率',
  official: '官网引用率',
  external: '第三方引用率',
  competitor: '竞品提及率',
}
function cost(cents: number | null) {
  return cents === null ? '—' : '¥' + (cents / 100).toFixed(2)
}

function Metrics({ path }: { path: string }) {
  const {
    state: { role, round },
  } = useApp()
  const [data, setData] = useState<PlatformMetricsData>()
  const [error, setError] = useState('')
  const [attempt, refresh] = useState(0)
  useEffect(() => {
    let alive = true
    request<PlatformMetricsData>(path).then(
      (value) => {
        if (alive) setData(value)
      },
      (e) => {
        if (alive) setError(errorText(e))
      },
    )
    return () => {
      alive = false
    }
  }, [path, attempt])
  const reload = () => {
    setError('')
    setData(undefined)
    refresh((n) => n + 1)
  }
  if (error)
    return (
      <Alert>
        {error} <Button onClick={reload}>重新读取</Button>
      </Alert>
    )
  if (!data) return <p role="status">正在核对授权与证据…</p>
  const { billing, delta, tone } = data
  return (
    <div className="stack" aria-live="polite">
      <div className="row">
        <Tag>
          第 {data.no} 轮 · {entries[data.entry]}
        </Tag>
        <Tag>
          {data.scope === 'formal' ? '正式题库' : '探索题库'}第 {data.version} 版
        </Tag>
        <Tag>
          {data.region} · {data.strategy}
        </Tag>
        <Button onClick={reload}>更新统计</Button>
        {round?.sealed && role !== 'reviewer' && data.scope === 'formal' && data.valid > 0 && (
          <Button
            onClick={() =>
              void downloadFile('/api' + path + '&format=csv').catch((e) => setError(errorText(e)))
            }
          >
            导出所选平台补充报告
          </Button>
        )}
      </div>
      <div className="muted" style={{ overflowWrap: 'anywhere' }}>
        登记模型 {data.models || '版本待核实'} · 计划 {fmt(data.starts, true)} 至 {fmt(data.ends, true)}
        （北京时间）
        {data.valid > 0 && (
          <div>
            有效采样 {fmt(data.earliest, true)} 至 {fmt(data.latest, true)}
          </div>
        )}
      </div>
      <div className="grid4">
        {[
          ['计划检测', data.planned],
          ['可核实的实际检测', data.actual],
          ['有效回答', data.valid],
          ['待核实或未采样', data.pending],
        ].map(([label, value]) => (
          <div key={label} className="box">
            <div className="muted">{label}</div>
            <strong>{value}</strong> 次
          </div>
        ))}
      </div>
      <p>
        有效未提及 {data.misses ?? '—'} 次 · 待核实或未采样中，明确请求失败 {data.failures ?? '—'} 次
      </p>
      {!data.valid && <Alert>暂无可用于效果分析的回答。请核对检测进度、授权和证据有效期。</Alert>}
      {data.actual > 0 && (
        <>
          <div className="grid2">
            {(Object.keys(rates) as (keyof typeof rates)[]).map((key) => {
              const rate = data.rates[key]
              const label = rates[key]
              return (
                <div key={key}>
                  <div className="row">
                    <span>{label}</span>
                    {rate.numerator === null || !rate.denominator ? (
                      <span className="muted">—</span>
                    ) : (
                      <>
                        <strong>{percent(rate.numerator, rate.denominator)}</strong>
                        <span className="muted">
                          {rate.numerator} / {rate.denominator}
                        </span>
                      </>
                    )}
                  </div>
                  {rate.ratio !== null && (
                    <progress aria-label={label} value={rate.ratio} max={1} style={{ width: '100%' }} />
                  )}
                </div>
              )
            })}
          </div>
          {!!data.valid && (
            <div>
              品牌提及中的明确态度 · 推荐 {tone.positive} 答 · 反对 {tone.negative} 答 · 未判定{' '}
              {tone.unclassified} 答
            </div>
          )}
        </>
      )}
      <div className="box">
        <b>{delta.previous === null ? '覆盖变化' : '与同入口第 ' + delta.previous + ' 轮比较'}</b>
        <p>
          可比 {delta.comparable} 题 · 不可比 {delta.incomparable} 题
        </p>
        {delta.reason ? (
          <div className="muted">{delta.reason}，暂无可比变化。</div>
        ) : (
          <div>
            新增 {delta.gained} 题 · 丢失 {delta.lost} 题 · 净增 {delta.net} 题
          </div>
        )}
      </div>
      {billing && (
        <div>
          检测费用 {cost(billing.actualCents)} · 每份有效报告 {cost(billing.perReportCents)}
          <div className="muted">
            共 {billing.calls} 笔预占，待核账 {billing.pending}{' '}
            笔。所选样本全部有效且正式报告封存后计算单份成本。
          </div>
        </div>
      )}
      <details>
        <summary>统计口径与缺失值</summary>
        <p>
          明确请求失败仅含超时、限流、响应中断和调用失败。每题每平台计一次。失败和未完成不计入品牌未提及。检测有效率按有证据的实际检测计算，其他比例以适用的有效回答为分母。官网与第三方可同答引用。
        </p>
        <p>
          两轮所选平台都有效且采样条件一致时，至少一个平台提及就算该题覆盖。数据不足、未授权或未核账显示“—”。品牌曝光变化不能证明成交变化。
        </p>
      </details>
    </div>
  )
}

function Selector() {
  const {
    state: { rows, round, queue },
    route: { pid },
  } = useApp()
  const observed = platforms.filter((p) =>
    rows.some((row) => row.meta[p].count > 0 && !row.meta[p].limited),
  )
  const available = platforms.filter(
    (p) => round?.entry !== 'api' || observed.includes(p) || queue.connections[p].bound,
  )
  const [selection, choose] = useState<Platform[] | null>(null)
  const selected = available.filter((p) =>
    (selection ?? (observed.length ? observed : available)).includes(p),
  )
  if (!round) return null
  const path =
    '/projects/' +
    encodeURIComponent(pid) +
    '/metrics/' +
    encodeURIComponent(round.id) +
    '?platforms=' +
    selected.join(',')
  const version = rows
    .map((row) =>
      selected
        .map((p) => row.meta[p].selected + ':' + row.cells[p] + ':' + row.meta[p].available)
        .join(','),
    )
    .join('|')
  return (
    <Card title="按平台查看检测效果" extra={<Tag>独立统计</Tag>}>
      <p className="muted">本页按所选平台计算，四平台正式验收结果保持原口径。</p>
      <div className="row" role="group" aria-label="选择要统计的平台">
        {platforms.map((p) => (
          <label key={p} className="check">
            <input
              type="checkbox"
              disabled={!available.includes(p)}
              checked={selected.includes(p)}
              onChange={(e) =>
                choose(e.target.checked ? [...selected, p] : selected.filter((x) => x !== p))
              }
            />
            {platformNames[p]}
            {!available.includes(p) && '（暂无样本）'}
          </label>
        ))}
      </div>
      {selected.length ? (
        <Metrics key={path + ':' + version + ':' + round.sealed} path={path} />
      ) : (
        <p role="status">
          {available.length ? '请勾选至少一个平台。' : '暂无可统计的平台，请核对授权和模型配置。'}
        </p>
      )}
    </Card>
  )
}

export default function PlatformMetrics() {
  const {
    ready,
    client,
    route,
    state: { role, round },
  } = useApp()
  if (import.meta.env.MODE === 'netlify' || !ready || !round || !route.pid || round.pid !== route.pid)
    return null
  if (client && (!round.sealed || round.scope !== 'formal')) return null
  return <Selector key={[route.pid, round.id, role].join(':')} />
}
