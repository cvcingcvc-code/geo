import { useState } from 'react'
import { CalendarClock, CheckCircle2, Download } from 'lucide-react'
import { outcomeChange } from '../../shared/cockpit'
import { listCSV } from '../../shared/production-files'
import { fmt, useApp } from '../api'
import { Alert, Button, Card, Field, Form, Modal, Tag } from '../components/UI'

const metrics = { visits: 'AI 引荐访问', inquiries: '有效询盘', deals: '其中成交' }
const keys = Object.keys(metrics) as Array<keyof typeof metrics>
const sources = { analytics: '站点统计', crm: '销售记录', both: '站点统计和销售记录' }
const day = 86_400_000
type Period = 'before' | 'current'

function nextStep(change: number | null, deals: number | null) {
  if (change === null) return '请用同一来源和去重规则核对两期有效询盘。两期都满 30 天后再看变化。'
  if (change <= 0)
    return '有效询盘未增加。先暂停扩量，抽查采购类原问、落地页的报价与服务范围，再实测咨询入口。'
  if (deals === null) return '有效询盘增加了。请向销售核对跟进记录，补齐成交结果和未成交原因。'
  if (deals <= 0) return '有效询盘增加，成交未增加。先核对线索质量、报价和跟进周期，再决定是否扩大投入。'
  return '有效询盘和成交均增加。请逐笔抽查来源并复核季节、促销等影响，下期按相同口径复测。'
}

export function PilotReview() {
  const { state, client, ops, session, go, act } = useApp()
  const [editing, edit] = useState<Period>()
  const { start, started, days, before, current } = state.customerOutcomes
  const first = Date.parse(start + 'T00:00:00+08:00')
  if (!started)
    return (
      <Card title="首月经营复盘" className="cp-pilot">
        <div className="row">
          <span>
            {start ? '服务将于 ' + start + ' 开始。' : '请先在企业档案中登记服务开始日期。'}
            与客户约定如何识别 AI 来源并去重询盘，留存服务前 30 天的记录。
          </span>
          {ops && !start && <Button onClick={() => go('company')}>查看企业档案</Button>}
        </div>
      </Card>
    )
  const confirmedDays = current?.days ?? 0
  const change = (metric: keyof typeof metrics) =>
    outcomeChange(before?.[metric] ?? null, current?.[metric] ?? null, confirmedDays)
  const priorWindow = fmt(first - 30 * day) + ' 至 ' + fmt(first - day)
  const windowLabel = (n: number) =>
    n ? start + ' 至 ' + fmt(first + (n - 1) * day) : '服务首日，明天可核对'
  const last = editing ? state.customerOutcomes[editing] : null
  const editingDays = editing === 'before' ? 30 : days
  const stale = current && confirmedDays < days
  const asCount = (v: string) => (v.trim() === '' ? null : Number(v))
  const advice = nextStep(change('inquiries'), change('deals'))
  const scope = '仅比较客户确认的两个完整 30 天。同期变化不能单独证明服务效果。'
  function downloadReview() {
    const csv = listCSV([
      [session.demo ? '合成演练 · 首月经营复盘' : '首月经营复盘', state.project.name],
      ['指标', '服务前 30 天', current ? '首月前 ' + confirmedDays + ' 天' : '首月累计', '变化'],
      ...keys.map((metric) => {
        const delta = change(metric)
        const label =
          delta === null ? '不可比' : delta === 0 ? '持平' : delta > 0 ? '增加 ' + delta : '减少 ' + -delta
        return [metrics[metric], before?.[metric] ?? '未核实', current?.[metric] ?? '未核实', label]
      }),
      ['周期（北京时间）', priorWindow, current ? windowLabel(confirmedDays) : '未核实'],
      [
        '数据来源',
        before ? sources[before.source] : '未核实',
        current ? sources[current.source] : '未核实',
      ],
      ['客户确认时间', fmt(before?.created, true), fmt(current?.created, true)],
      ['下一步', advice],
      ['说明', scope, 'AI 引荐访问剔除爬虫，询盘按客户去重，成交仅计这些询盘中的签约客户。'],
    ])
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = (session.demo ? '合成演练-' : '') + '首月经营复盘-' + start + '.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
  return (
    <Card
      className="cp-pilot"
      title="首月经营复盘"
      extra={
        <Tag tone={confirmedDays === 30 ? 'ok' : 'info'}>
          <CalendarClock size={13} /> 已过 {days} / 30 天
        </Tag>
      }
    >
      <div className="cp-pilot-layout">
        <div>
          <table aria-label="客户确认的经营实绩">
            <thead>
              <tr>
                <th>指标</th>
                <th>服务前 30 天</th>
                <th>{current ? '首月前 ' + confirmedDays + ' 天' : '首月累计'}</th>
                <th>变化</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((metric) => {
                const delta = change(metric)
                return (
                  <tr key={metric}>
                    <th scope="row">{metrics[metric]}</th>
                    <td>{before?.[metric] ?? '未核实'}</td>
                    <td>{current?.[metric] ?? '未核实'}</td>
                    <td>{delta === null ? '—' : delta > 0 ? '+' + delta : delta}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <small>项目整体数据，独立于检测轮次。{scope}</small>
        </div>
        <div className="cp-pilot-next">
          <strong>{session.demo ? '合成演练 · ' : ''}下一步</strong>
          <p>{advice}</p>
          <small>
            服务前 · {priorWindow}
            {before && ' · ' + sources[before.source] + ' · 客户已确认'}
          </small>
          <small>
            首月 · {windowLabel(confirmedDays || days)}
            {current && ' · ' + sources[current.source] + ' · 客户已确认'}
          </small>
          {stale && <small>本次还可补充至第 {days} 天，请按累计值更新。</small>}
          {client ? (
            <div className="actions">
              <Button className="small" onClick={() => edit('before')}>
                核对服务前实绩
              </Button>
              <Button className="small primary" disabled={!days} onClick={() => edit('current')}>
                核对首月实绩
              </Button>
              {(before || current) && (
                <Button className="small" onClick={downloadReview}>
                  <Download size={14} /> 下载复盘表
                </Button>
              )}
            </div>
          ) : (
            <small>由项目客户登录后填写或更正。</small>
          )}
        </div>
      </div>
      {editing && client && (
        <Modal
          title={editing === 'before' ? '核对服务前 30 天' : '核对首月累计'}
          close={() => edit(undefined)}
        >
          <strong>{editing === 'before' ? priorWindow : windowLabel(days)}（北京时间）</strong>
          <p>
            仅填写能追溯到 AI
            来源的汇总数。访问剔除爬虫，询盘按同一客户去重，成交只算这些询盘中已签约的客户。未知留空，已核实为零填
            0。
          </p>
          {session.demo && <Alert kind="info">演示空间仅使用合成数据。</Alert>}
          {last && (
            <small>
              上次确认于 {fmt(last.created, true)}，覆盖 {last.days} 天。请填整个期间的累计数。
            </small>
          )}
          <Form
            label="确认实绩"
            cancel={() => edit(undefined)}
            submit={async (v) => {
              const visits = asCount(v.visits)
              const inquiries = asCount(v.inquiries)
              const deals = asCount(v.deals)
              if (visits === null && inquiries === null) throw Error('请至少填写访问或询盘中的一项。')
              if (deals !== null && (inquiries === null || deals > inquiries))
                throw Error('请填写有效询盘数，成交不能超过询盘。')
              await act(
                '确认首月实绩',
                {
                  period: editing,
                  previousId: last?.id ?? null,
                  start,
                  days: editingDays,
                  visits,
                  inquiries,
                  deals,
                  source: visits === null ? 'crm' : inquiries === null ? 'analytics' : 'both',
                },
                '已保存客户确认的实绩',
              )
              edit(undefined)
            }}
          >
            {keys.map((metric) => (
              <Field
                name={metric}
                key={metric}
                label={metrics[metric]}
                type="number"
                min={0}
                defaultValue={last?.days === editingDays ? last[metric] : null}
                hint={metric === 'visits' ? '来源为站点统计' : '来源为客户销售记录'}
              />
            ))}
            <small>
              <CheckCircle2 size={14} /> 确认后，本项目成员可见汇总数。更正时保留历史记录。
            </small>
          </Form>
        </Modal>
      )}
    </Card>
  )
}
