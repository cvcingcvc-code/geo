import { useState, type ReactNode } from 'react'
import { ArrowUpRight, CalendarDays } from 'lucide-react'
import { beijingDay, dateWindow, periods, type Period } from '../../shared/cockpit'
import { platformNames, platforms } from '../../shared/coverage'
import type { CockpitData } from '../../server/services/cockpit'
import { fmt, useApp } from '../api'
import { Button, Card, Choice, Tag } from '../components/UI'
import type { Drill } from './CockpitDetail'

type Point = CockpitData['current']
type ChartsProps = { data: CockpitData; open: (view: Drill) => void }
export function percent(value: number, total: number) {
  return total ? (Math.round((value * 1000) / total) / 10).toFixed(1) + '%' : '—'
}

function Bar({
  label,
  value,
  total,
  onClick,
  unit,
  muted = false,
}: {
  label: ReactNode
  value: number
  total: number
  unit?: string
  muted?: boolean
  onClick: () => void
}) {
  return (
    <button className="cp-bar" onClick={onClick}>
      <span>{label}</span>
      <span className="cp-track">
        <i
          className={muted ? 'past' : ''}
          style={{ width: total ? Math.min(100, (value / total) * 100) + '%' : '0' }}
        />
      </span>
      <span>
        <b>{value}</b> / {total}
        {unit} <strong>{percent(value, total)}</strong>
      </span>
    </button>
  )
}

function Chart({
  title,
  extra,
  foot,
  children,
}: {
  title: string
  extra?: ReactNode
  foot: string
  children: ReactNode
}) {
  return (
    <Card title={title} extra={extra} className="cp-chart">
      <div className="cp-plot">{children}</div>
      <small>{foot}</small>
    </Card>
  )
}

function Growth({ points, choose }: { points: Point[]; choose: (t: Point) => void }) {
  if (!points.length) return <p className="muted">所选周期没有检测轮次</p>
  const shown = points.slice(-12)
  const all = shown.map((t) => t.summary.FOUND)
  const max = Math.max(...all, 1)
  const x = (i: number) => ((i + 0.5) * 100) / shown.length
  const y = (v: number) => 90 - (70 * v) / max
  const line = all.map((v, i) => x(i) + ',' + y(v)).join(' ')
  return (
    <div className="cp-growth" style={{ minWidth: Math.max(210, shown.length * 52) }}>
      <svg preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden>
        {[20, 55, 90].map((v) => (
          <line key={v} x1={0} x2={100} y1={v} y2={v} />
        ))}
        {shown.length > 1 && (
          <>
            <polygon points={x(0) + ',90 ' + line + ' ' + x(shown.length - 1) + ',90'} />
            <polyline points={line} />
          </>
        )}
      </svg>
      {shown.map((t, i) => (
        <button
          key={t.id}
          onClick={() => choose(t)}
          style={{ left: x(i) + '%' }}
          aria-label={'查看第 ' + t.no + ' 轮覆盖问题'}
        >
          <b style={{ top: y(t.summary.FOUND) + '%' }}>{t.summary.FOUND}</b>
          <span>第 {t.no} 轮</span>
        </button>
      ))}
    </div>
  )
}

function History({ data, open }: ChartsProps) {
  const { state, select, go } = useApp()
  const [period, change] = useState<Period>('all')
  const [from, to] = dateWindow(period, Date.now())
  const included = (ms: number) => from <= ms && ms < to
  const scope = new Set(data.trend.map((t) => t.id))
  const filtered = data.trend.filter((t) => included(t.sealed || t.created))
  const maximum = Math.max(1, ...filtered.map((t) => Math.max(t.summary.gained, t.summary.lost)))
  const choose = (t: Point) => {
    if (t.id === data.current.id)
      open({ title: '当前覆盖', rows: data.rows.filter((x) => x.result === 'FOUND') })
    else select({ round: t.id, focus: '', page: 'cockpit' })
  }
  const days = new Map<number, { samples: number; tasks: number; approved: number; published: number }>()
  function count(key: 'samples' | 'tasks' | 'approved' | 'published', ms: number, num = 1) {
    if (!included(ms)) return
    const date = beijingDay(ms)
    const row = days.get(date) ?? { samples: 0, tasks: 0, approved: 0, published: 0 }
    row[key] += num
    days.set(date, row)
  }
  data.sampling.forEach((d) => count('samples', d.date, d.valid))
  state.decisions.filter((d) => scope.has(d.rid)).forEach((d) => count('tasks', d.created))
  const submitted = state.articles
    .flatMap((a) => a.versions)
    .filter((v) => v.sections.some((s) => scope.has(s.rid)))
  for (const v of submitted) if (v.approved) count('approved', v.approved)
  const publications = state.releases.filter((l) => l.verified && l.sections.some((s) => scope.has(s.rid)))
  publications.forEach((l) => count('published', l.published))
  const timeline = publications
    .flatMap((l) => {
      const name = submitted.find((v) => v.id === l.versionId)?.title || l.channel
      return [
        { ms: l.published, label: '核验发布', name, dest: '' },
        ...state.reminders
          .filter((r) => r.release === l.id && scope.has(r.rid))
          .map((r) => {
            const retest = state.rounds.find(
              (t) => t.id === r.completedRound && t.entry === state.round?.entry,
            )
            return {
              ms: retest?.sealed || retest?.created || r.due,
              label: retest ? '第 ' + retest.no + ' 轮复测' : r.days + ' 天复测提醒',
              name,
              dest: retest?.id ?? '',
            }
          }),
      ]
    })
    .filter((e) => included(e.ms) || period === 'all')
    .sort((a, b) => b.ms - a.ms)
  const workload = [...days].sort(([a], [b]) => b - a)
  const limit = Math.max(1, ...workload.map(([, d]) => d.samples))
  return (
    <>
      <div className="cp-caption">
        <div>
          <h2>历史趋势与服务记录</h2>
          <small>
            {periods[period]} · 北京时间，按封存日或进行中轮次创建日筛选。上方本轮指标保持不变。
          </small>
        </div>
        <Choice
          label="统计周期"
          value={period}
          options={periods}
          icon={<CalendarDays />}
          change={(s) => change(s as Period)}
        />
      </div>
      <div className="cp-charts">
        <Chart
          title="覆盖问题增长趋势"
          extra={<Tag>{filtered.length} 轮</Tag>}
          foot="单位为独立问题。展示所选周期最近 12 轮，选择历史节点可切换轮次。"
        >
          <Growth points={filtered} choose={choose} />
        </Chart>
        <Chart
          title="新增与丢失趋势"
          extra={
            <span className="cp-legend">
              <i /> 新增 <i /> 丢失
            </span>
          }
          foot="对比同一入口上次已封存数据。未满足完整性与可比条件的轮次显示为不可比。"
        >
          {!filtered.length && <p className="muted">所选周期没有检测轮次</p>}
          {filtered.map((t) => {
            const s = t.summary
            return (
              <button
                className="cp-change"
                key={t.id}
                onClick={() => {
                  if (t.id !== data.current.id) choose(t)
                  else
                    open({
                      title: '本轮新增与丢失',
                      rows: data.rows.filter((x) => x.change === 'gained' || x.change === 'lost'),
                    })
                }}
              >
                <span>第 {t.no} 轮</span>
                {s.comparable ? (
                  <>
                    <span className="cp-pair">
                      <i style={{ width: (s.gained / maximum) * 100 + '%' }} />
                      <i style={{ width: (s.lost / maximum) * 100 + '%' }} />
                    </span>
                    <span>
                      <b>+{s.gained}</b> / <em>−{s.lost}</em>
                    </span>
                  </>
                ) : (
                  <small>{t.id === data.trend[0].id ? '暂无上轮' : '不可比'}</small>
                )}
              </button>
            )
          })}
        </Chart>
        <Chart
          title="每日运营工作量"
          extra={<Tag>{workload.length} 天有记录</Tag>}
          foot="横条按当日有效采样计数。展开可查看关联本入口所选轮次及此前正式轮次的工作记录。"
        >
          {workload.length === 0 && <p className="muted">所选周期没有工作记录</p>}
          {workload.map(([ms, d]) => (
            <details key={ms}>
              <summary>
                <span>{fmt(ms)}</span>
                <span className="cp-track">
                  <i style={{ width: (d.samples / limit) * 100 + '%' }} />
                </span>
                <b>{d.samples} 次</b>
              </summary>
              <div className="row">
                <Button className="link" onClick={() => go('analysis')}>
                  优化决策 {d.tasks}
                </Button>
                <Button className="link" onClick={() => go('content')}>
                  审过版本 {d.approved}
                </Button>
                <Button className="link" onClick={() => go('publication')}>
                  核验发布 {d.published}
                </Button>
              </div>
            </details>
          ))}
        </Chart>
        <Chart
          title="内容发布与复测时间轴"
          extra={
            <Button className="link" onClick={() => go('publication')}>
              查看计划
              <ArrowUpRight />
            </Button>
          }
          foot="仅列核验发布及其复测。提醒时间不代表平台已执行检测。"
        >
          {!timeline.length && <p className="muted">所选周期暂无核验发布与复测记录</p>}
          {timeline.map((item, i) => (
            <button
              className="cp-event"
              key={i}
              onClick={() =>
                item.dest ? select({ page: 'monitor', round: item.dest, focus: '' }) : go('publication')
              }
            >
              <span>{fmt(item.ms)}</span>
              <span>
                <b>{item.label}</b> · {item.name}
              </span>
            </button>
          ))}
        </Chart>
      </div>
    </>
  )
}

export function CockpitCharts({ data, open }: ChartsProps) {
  const [dimension, set] = useState('topic')
  const { rows, baseline, current } = data
  const s = current.summary
  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const name =
      (dimension === 'keyword' ? row.keyword : dimension === 'kind' ? row.kind : row.topic) || '未登记'
    const group = groups.get(name) ?? []
    group.push(row)
    groups.set(name, group)
  }
  const found = rows.filter((x) => x.result === 'FOUND')
  return (
    <>
      <div className="cp-caption">
        <div>
          <h2>本轮覆盖分析</h2>
          <small>选择图表中的数据，查看对应原问。</small>
        </div>
      </div>
      <div className="cp-charts">
        <Chart
          title="优化前后对比"
          extra={<Tag>独立问题</Tag>}
          foot="分别按当轮题库计算覆盖率。题库数量和可比范围可能变化，不能用两轮总数之差代替净新增。"
        >
          {baseline ? (
            <Bar
              label="服务前"
              value={baseline.summary.FOUND}
              total={baseline.summary.total}
              muted
              onClick={() =>
                open({ title: '初始覆盖', rows: data.baselineRows.filter((x) => x.result === 'FOUND') })
              }
            />
          ) : (
            <small>尚未记录服务前基线</small>
          )}
          <Bar
            label="本轮"
            value={s.FOUND}
            total={s.total}
            onClick={() => open({ title: '当前覆盖', rows: found })}
          />
        </Chart>
        <Chart title="四平台覆盖率对比" foot="分母为本轮全部独立问题，分子为该平台正文有效提及的问题数。">
          {platforms.map((p) => {
            const hits = rows.filter((x) => x.cells[p] === 'HIT')
            return (
              <Bar
                key={p}
                label={platformNames[p]}
                value={hits.length}
                total={s.total}
                onClick={() => open({ title: platformNames[p] + '提及', rows: hits, platform: p })}
              />
            )
          })}
        </Chart>
        <Chart
          title="关键词覆盖情况"
          extra={
            <Choice
              label="分类维度"
              value={dimension}
              options={{ topic: '按主题', kind: '按类型', keyword: '按关键词' }}
              change={set}
            />
          }
          foot="各组分别按原问去重。选择一组可查看该组已覆盖和未覆盖的问题。"
        >
          {[...groups].map(([label, items]) => (
            <Bar
              key={label}
              label={label}
              value={items.filter((x) => x.result === 'FOUND').length}
              total={items.length}
              onClick={() => open({ title: label, rows: items })}
            />
          ))}
        </Chart>
        <Chart title="服务目标完成进度" foot="对照本轮合同问题数和四平台采样计划。不以文章数量推算覆盖。">
          <Bar
            label="纳入题库"
            value={s.total}
            total={s.target}
            onClick={() => open({ title: '合同问题', rows })}
          />
          <Bar
            label="有效采样"
            value={s.valid}
            total={s.planned}
            onClick={() =>
              open({
                title: '有效采样',
                rows: rows.filter((x) => platforms.some((p) => x.cells[p] !== 'UNKNOWN')),
              })
            }
          />
          <Bar
            label="四平台齐全"
            value={rows.filter((x) => platforms.every((p) => x.cells[p] !== 'UNKNOWN')).length}
            total={s.total}
            onClick={() =>
              open({
                title: '四平台齐全',
                rows: rows.filter((x) => platforms.every((p) => x.cells[p] !== 'UNKNOWN')),
              })
            }
          />
        </Chart>
      </div>
      <History data={data} open={open} />
    </>
  )
}
