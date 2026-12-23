import { useState } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Filter as FilterIcon,
  RotateCcw,
  Search,
  TriangleAlert,
} from 'lucide-react'
import { changes, platforms, results, platformNames, verdicts, type Platform } from '../../shared/coverage'
import type { MatrixRow } from '../../server/services/rounds'
import { activeFilter, emptyFilter, type Filter } from '../../shared/filter'
import { useApp } from '../api'
import { Button, Choice, Empty } from './UI'
import { PlatformName, Verdict, ResultTag, Delta } from './Measurement'
import { Evidence } from './Evidence'
export function Matrix({
  data,
  filters,
  change,
}: {
  data: MatrixRow[]
  filters: Filter
  change: (f: Filter) => void
}) {
  const {
    state: { rows, draws },
  } = useApp()
  const [panel, set] = useState<{ id: string; p: Platform } | null>(null),
    [more, show] = useState(false),
    [page, jump] = useState(1),
    [size, resize] = useState(15)
  const [expanded, expand] = useState('')
  const max = Math.max(1, Math.ceil(data.length / size)),
    n = Math.min(page, max)
  const visible = data.slice((n - 1) * size, n * size)
  const topics = Object.fromEntries([...new Set(rows.map((r) => r.topic))].map((t) => [t, t]))
  const current = rows.find((r) => r.qid === panel?.id)
  const sample = draws.find((x) => x.id === filters.draw)
  function update(diff: Partial<Filter>) {
    jump(1)
    change({ ...filters, ...diff })
  }
  function open(row: MatrixRow, p: Platform = platforms.find((p) => row.cells[p] === 'HIT') || 'doubao') {
    set({ id: row.qid, p })
  }
  const any = activeFilter(filters)
  const extra = filters.change || filters.evidence || filters.risk || filters.value
  return (
    <section className="card matrix" id="matrix">
      <div className="matrix-top">
        <div className="row">
          <h2>词条检测矩阵</h2>
          <span className="number">{rows.length}</span>
        </div>
        <div className="matrix-filters">
          <label className="search">
            <Search />
            <input
              aria-label="搜索问题"
              value={filters.search}
              placeholder="搜索问题或编号"
              onChange={(e) => update({ search: e.target.value })}
            />
          </label>
          <Choice
            label="按主题筛选"
            options={{ '': '全部主题', ...topics }}
            value={filters.topic}
            change={(topic) => update({ topic })}
          />
          <Choice
            label="按状态筛选"
            options={{ '': '全部状态', ...results }}
            value={filters.verdict}
            change={(verdict) => update({ verdict })}
          />
          <Choice
            label="按平台筛选"
            options={{ '': '全部平台', ...platformNames }}
            value={filters.platform}
            change={(platform) => update({ platform })}
          />
          <Button
            aria-label="更多筛选"
            title="更多筛选"
            className={'more-filter ' + (extra || more ? 'soft' : '')}
            onClick={() => show(!more)}
          >
            <FilterIcon />
            <span>筛选</span>
          </Button>
        </div>
      </div>
      {more && (
        <div className="more-filter-row row">
          <Choice
            label="平台结果"
            value={filters.value}
            change={(value) => update({ value })}
            options={{ '': '指定平台默认筛命中', ...verdicts }}
          />
          <Choice
            label="覆盖变化"
            value={filters.change}
            change={(change) => update({ change })}
            options={{ '': '全部变化', ...changes }}
          />
          <Choice
            label="证据可查性"
            value={filters.evidence}
            change={(evidence) => update({ evidence })}
            options={{ '': '全部证据', yes: '有可查证据', no: '暂无可查证据' }}
          />
          <Choice
            label="风险筛选"
            value={filters.risk}
            change={(risk) => update({ risk })}
            options={{ '': '全部风险', yes: '负面或事实风险' }}
          />
        </div>
      )}
      {any && (
        <div className="filter-summary row">
          <span>
            当前筛选 {data.length} 条 / 本期 {rows.length} 条
          </span>
          {filters.baseline && <span>服务前已搜到</span>}
          {filters.gap && <span>缺有效采样</span>}
          {filters.change && <span>{changes[filters.change as keyof typeof changes]}</span>}
          {sample && <span className="sample-seed">随机抽查 · 种子 {sample.seed}</span>}
          {filters.platform && !filters.value && <span>该平台搜到</span>}
          <Button className="link" onClick={() => update(emptyFilter)}>
            <RotateCcw />
            重置筛选
          </Button>
        </div>
      )}
      {visible.length ? (
        <>
          <div className="matrix-table">
            <table>
              <thead>
                <tr>
                  <th>问题编号 / 自然问句</th>
                  {platforms.map((p) => (
                    <th key={p}>
                      <PlatformName p={p} />
                    </th>
                  ))}
                  <th>词条结论</th>
                  <th>本期变化</th>
                  <th aria-label="详情" />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.qid}>
                    <td>
                      <button className="q-open" onClick={() => open(row)}>
                        <span className="q-code">{row.qid}</span>
                        <span>
                          {row.text}
                          {row.risk && (
                            <TriangleAlert className="danger" size={15} aria-label="存在负面或事实风险" />
                          )}
                        </span>
                      </button>
                    </td>
                    {platforms.map((p) => (
                      <td key={p}>
                        <button
                          className="cell-open"
                          aria-label={row.qid + ' ' + platformNames[p] + ' ' + verdicts[row.cells[p]]}
                          onClick={() => open(row, p)}
                        >
                          <Verdict value={row.cells[p]} reason={row.meta[p].reason} />
                        </button>
                      </td>
                    ))}
                    <td>
                      <button onClick={() => open(row)}>
                        <ResultTag result={row.result} short />
                        {row.missing > 0 && row.result === 'FOUND' && <small>仍缺 {row.missing} 次</small>}
                      </button>
                    </td>
                    <td>
                      <Delta value={row.change} />
                    </td>
                    <td>
                      <Button className="icon" onClick={() => open(row)} aria-label={row.qid + ' 详情'}>
                        <ChevronRight />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="matrix-mobile">
            {visible.map((row) => (
              <div className="mobile-item" key={row.qid}>
                <button
                  onClick={() => expand(expanded === row.qid ? '' : row.qid)}
                  aria-expanded={expanded === row.qid}
                >
                  <div className="row">
                    <small>
                      {row.qid} · {row.topic}
                    </small>
                    <span className="spacer" />
                    <ResultTag result={row.result} short />
                    <ChevronRight size={15} />
                  </div>
                  <p>{row.text}</p>
                </button>
                {expanded === row.qid && (
                  <div className="mobile-cells">
                    {platforms.map((p) => (
                      <button
                        key={p}
                        aria-label={row.qid + ' ' + platformNames[p] + ' ' + verdicts[row.cells[p]]}
                        onClick={() => open(row, p)}
                      >
                        <PlatformName p={p} />
                        <Verdict value={row.cells[p]} />
                      </button>
                    ))}
                    <div className="row">
                      <Delta value={row.change} />
                      <small>缺 {row.missing} 次</small>
                      <span className="spacer" />
                      <Button className="link" onClick={() => open(row)}>
                        查看证据
                        <ArrowRight />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="pager row">
            <small>共 {data.length} 条</small>
            <Choice
              value={String(size)}
              label="每页条数"
              options={{ 15: '15 条 / 页', 30: '30 条 / 页', 50: '50 条 / 页', 150: '150 条 / 页' }}
              change={(s) => {
                resize(+s)
                jump(1)
              }}
            />
            <span className="spacer" />
            <Button aria-label="上一页" disabled={n === 1} className="small" onClick={() => jump(n - 1)}>
              <ChevronLeft />
            </Button>
            <span>
              {n} / {max}
            </span>
            <Button aria-label="下一页" disabled={n >= max} className="small" onClick={() => jump(n + 1)}>
              <ChevronRight />
            </Button>
          </div>
        </>
      ) : (
        <Empty title="没有匹配的词条" info="请更换筛选条件。">
          <Button onClick={() => update(emptyFilter)}>查看全部</Button>
        </Empty>
      )}
      {panel && current && <Evidence row={current} platform={panel.p} close={() => set(null)} />}
    </section>
  )
}
