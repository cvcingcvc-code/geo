import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Download, ReceiptText, RefreshCcw } from 'lucide-react'
import type { ExpenseAnalysisData } from '../../server/services/expenses'
import { beijingTime, expenseCSV, expenseStates, expenseStatus, serviceName } from '../../shared/expenses'
import { amount, errorText, request, useApp } from '../api'
import { Action, Alert, Button, Card, Choice, Empty, Tag } from './UI'
import './expenses.css'

const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })
const money = (cents: number) => currency.format(cents / 100)
const windows = { '1': '今日', '7': '近 7 天', '30': '近 30 天' }
const emptyFilter = { state: 'all', channel: 'all', date: '' }

function DownloadExpenses({ path, data }: { path: string; data: ExpenseAnalysisData }) {
  const [cursor, setCursor] = useState(data.firstCursor)
  const [done, setDone] = useState(0)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const download = async () => {
    const batch = await request<ExpenseAnalysisData>(
      path + '&limit=1000&cursor=' + encodeURIComponent(cursor),
    )
    if (!active.current) return
    if (batch.matched !== data.matched || batch.offset !== done || !batch.rows.length)
      throw Error('明细有更新，请刷新后重新导出。')
    const url = URL.createObjectURL(new Blob([expenseCSV(batch.rows)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    const end = done + batch.rows.length
    a.download = `GEO-成本明细-${batch.start}-${done + 1}-${end}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    setCursor(batch.nextCursor ?? data.firstCursor)
    setDone(batch.nextCursor ? end : 0)
  }
  return (
    <div className="actions">
      <Action className="small" run={download}>
        <Download /> 导出脱敏 CSV
        {data.matched > 1000 ? ` · ${done + 1}–${Math.min(done + 1000, data.matched)} 条` : ''}
      </Action>
      {data.matched > 1000 && <small>每批最多 1,000 条，请逐批下载。</small>}
    </div>
  )
}

function Details({ data }: { data: ExpenseAnalysisData }) {
  return (
    <div className="scroller">
      <table className="expense-table" aria-label="本企业费用明细">
        <thead>
          <tr>
            <th>预占时间</th>
            <th>服务与平台</th>
            <th>原预占</th>
            <th>已核账实付</th>
            <th>核账状态</th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => (
            <tr key={data.offset + i}>
              <td>{beijingTime(r.created)}</td>
              <td>
                {serviceName(r.channel)}
                {r.roundNo !== null && <small> · 第 {r.roundNo} 轮</small>}
              </td>
              <td data-label="原预占">{money(r.reservedCents)}</td>
              <td data-label="已核账实付">
                <strong>{r.actualCents === null ? '—' : money(r.actualCents)}</strong>
              </td>
              <td>
                <Tag tone={r.actualCents === null || r.actualCents > r.reservedCents ? 'warn' : 'good'}>
                  {expenseStatus(r)}
                </Tag>
                {r.settledAt !== null && <small>{beijingTime(r.settledAt)}</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Breakdown({ pid }: { pid: string }) {
  const [period, choosePeriod] = useState('7')
  const [filter, select] = useState(emptyFilter)
  const [history, pages] = useState<string[]>([])
  const [revision, refresh] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: ExpenseAnalysisData; error?: string }>()
  const params = new URLSearchParams({ state: filter.state, channel: filter.channel })
  if (filter.date) params.set('date', filter.date)
  const path = `/projects/${pid}/expenses/${period}?${params}`
  const cursor = history.at(-1)
  const url = path + '&limit=20' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')
  const key = revision + url
  useEffect(() => {
    let live = true
    request<ExpenseAnalysisData>(url)
      .then((data) => {
        if (live) setResult({ key, data })
      })
      .catch((e) => {
        if (live) setResult({ key, error: errorText(e) })
      })
    return () => {
      live = false
    }
  }, [url, key])
  const update = (fields: Partial<typeof filter>) => {
    pages([])
    select({ ...filter, ...fields })
  }
  const reset = () => {
    update(emptyFilter)
    refresh((r) => r + 1)
  }
  const current = result?.key === key ? result : undefined
  const data = current?.data
  return (
    <div className="stack">
      <div className="actions">
        <Choice
          label="费用统计周期"
          options={windows}
          value={period}
          change={(p) => {
            choosePeriod(p)
            reset()
          }}
        />
        <Button className="small" onClick={reset}>
          <RefreshCcw />
          刷新成本明细
        </Button>
        {data && (
          <small>
            {data.start} 至 {beijingTime(data.asOf)} · 北京时间
          </small>
        )}
      </div>
      {current?.error ? (
        <Alert>
          {current.error}{' '}
          <Button className="small" onClick={reset}>
            重新查询
          </Button>
        </Alert>
      ) : !data ? (
        <small role="status">正在统计费用…</small>
      ) : (
        <>
          <div className="expense-totals">
            <div>
              <small>已核账实付</small>
              <b>{money(data.summary.actualCents)}</b>
              <small>{amount(data.summary.settled)} 笔已核账</small>
            </div>
            <div>
              <small>待核账预占</small>
              <b>{money(data.summary.pendingCents)}</b>
              <small>{amount(data.summary.pending)} 笔待核账</small>
            </div>
            <div>
              <small>计费记录</small>
              <b>{amount(data.summary.calls)} 次</b>
              <small>按预占记录计次</small>
            </div>
            <div>
              <small>实付超预占</small>
              <b>{amount(data.summary.overruns)} 笔</b>
              {data.summary.overruns > 0 ? (
                <Button className="link small" onClick={() => update({ ...emptyFilter, state: 'overrun' })}>
                  查看超额明细
                </Button>
              ) : (
                <small>仅统计已核账</small>
              )}
            </div>
          </div>
          {!data.summary.calls ? (
            <Empty title="本期没有计费记录" info="演示和本地任务不产生外部费用。" />
          ) : (
            <>
              <div className="expense-channels">
                {data.byChannel.map((c) => (
                  <button
                    key={c.channel}
                    type="button"
                    aria-pressed={filter.channel === c.channel}
                    onClick={() => update({ channel: filter.channel === c.channel ? 'all' : c.channel })}
                  >
                    <strong>
                      {serviceName(c.channel)} · {amount(c.calls)} 次
                    </strong>
                    <span>
                      实付 {money(c.actualCents)} · {amount(c.settled)} 笔
                    </span>
                    <small>
                      待核账预占 {money(c.pendingCents)} · {amount(c.pending)} 笔
                    </small>
                  </button>
                ))}
              </div>
              <small>上方为本期全量统计。选择服务、日期或核账状态，可筛选明细和导出范围。</small>
              <div className="actions">
                <Choice
                  label="筛选费用日期"
                  value={filter.date}
                  options={{
                    '': '全部日期',
                    ...Object.fromEntries(
                      data.byDay.map((d) => [d.date, d.date + ' · ' + amount(d.calls) + ' 次']),
                    ),
                  }}
                  change={(date) => update({ date })}
                />
                <Choice
                  label="筛选核账状态"
                  options={expenseStates}
                  value={filter.state}
                  change={(state) => update({ state })}
                />
                <Button className="small" onClick={() => update(emptyFilter)}>
                  清空筛选
                </Button>
              </div>
              <div className="row">
                <strong className="spacer">
                  {filter.channel === 'all'
                    ? '全部服务'
                    : serviceName(
                        data.byChannel.find((c) => c.channel === filter.channel)?.channel ?? 'other',
                      )}{' '}
                  · {amount(data.matched)} 条
                </strong>
                {!!data.matched && <DownloadExpenses key={data.firstCursor} path={path} data={data} />}
              </div>
              {!data.matched ? (
                <Empty title="没有符合条件的明细" />
              ) : (
                <>
                  <Details data={data} />
                  <div className="actions">
                    <small className="spacer">
                      第 {amount(data.offset + 1)}–{amount(data.offset + data.rows.length)} 条，共{' '}
                      {amount(data.matched)} 条
                    </small>
                    <Button
                      className="small"
                      disabled={!data.offset}
                      onClick={() => pages(history.slice(0, -1))}
                    >
                      上一页
                    </Button>
                    <Button
                      className="small"
                      disabled={!data.nextCursor}
                      onClick={() => {
                        if (data.nextCursor)
                          pages([...(history.length ? history : [data.firstCursor]), data.nextCursor])
                      }}
                    >
                      下一页
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}

export function ExpenseAnalysis() {
  const { ops, ready, route } = useApp()
  const [open, setOpen] = useState(false)
  if (!ops) return null
  return (
    <Card
      title={
        <>
          <ReceiptText />
          成本分析
        </>
      }
      extra={
        <Button className="small" aria-expanded={open} disabled={!ready} onClick={() => setOpen(!open)}>
          {open ? <ChevronUp /> : <ChevronDown />}
          {open ? '收起成本明细' : '展开成本明细'}
        </Button>
      }
    >
      <small>
        本企业按北京时间预占日统计，核账后实付计回原日。待核账预占是预估上限，实际扣费以平台账单为准。
      </small>
      {ready && open && <Breakdown key={route.pid} pid={route.pid} />}
    </Card>
  )
}
