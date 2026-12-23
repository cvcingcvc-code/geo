import { useState } from 'react'
import { ArrowUpRight, CalendarRange, ListChecks, Send } from 'lucide-react'
import { fmt, useApp } from '../api'
import { Card, Empty, Modal, Tag, Button } from '../components/UI'
import { platformNames, verdicts, results } from '../../shared/coverage'
import { planSheet } from '../../shared/wordbank'
import { Exports } from './WordbankForms'

type Breakdown = {
  title: string
  rows: string[][]
  note: string
  showRow?: (row: string[]) => void
  showActual?: (row: string[]) => void
  download?: boolean
}
export function Pager({
  page,
  total,
  size,
  change,
}: {
  page: number
  total: number
  size: number
  change: (n: number) => void
}) {
  const pages = Math.ceil(total / size)
  if (pages < 2) return null
  return (
    <div className="actions wb-pager">
      <Button className="small" disabled={page <= 0} onClick={() => change(page - 1)}>
        上一页
      </Button>
      <span>
        {page + 1} / {pages}
      </span>
      <Button className="small" disabled={page + 1 >= pages} onClick={() => change(page + 1)}>
        下一页
      </Button>
    </div>
  )
}
function BreakdownList({ data, close }: { data: Breakdown; close: () => void }) {
  const [page, setPage] = useState(0)
  const {
    title,
    note,
    rows: [header, ...rows],
    showRow,
    download = true,
  } = data
  const size = 25
  return (
    <Modal title={title + ' · ' + rows.length} wide close={close}>
      <small>{note}</small>
      {rows.length ? (
        <>
          <div className="actions">
            {download && <Exports name={title} rows={() => data.rows} />}
            <Pager page={page} total={rows.length} size={size} change={setPage} />
          </div>
          <div className="wb-scroll">
            <table>
              <thead>
                <tr>
                  {header.map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(page * size, (page + 1) * size).map((row, i) => (
                  <tr key={i}>
                    {row.map((v, j) => (
                      <td key={j}>
                        {j === 0 && showRow ? (
                          <Button className="link" onClick={() => showRow(row)}>
                            {v}
                          </Button>
                        ) : j === 4 && data.showActual ? (
                          <Button
                            className="link"
                            aria-label={'第' + row[0] + '天实际首发' + v + '篇'}
                            onClick={() => data.showActual?.(row)}
                          >
                            {v}
                          </Button>
                        ) : (
                          v
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <Empty title="暂无符合条件的记录" />
      )}
    </Modal>
  )
}

type Metric = { title: string; n: number; onClick: () => void }
export function MetricStrip({ metrics, current }: { metrics: Metric[]; current?: string }) {
  return (
    <div className="wb-metrics">
      {metrics.map((m) => (
        <button
          key={m.title}
          type="button"
          className={m.title === current ? 'wb-current' : ''}
          onClick={m.onClick}
        >
          <span>
            {m.title}
            <ArrowUpRight size={14} />
          </span>
          <strong>{m.n}</strong>
        </button>
      ))}
    </div>
  )
}

export function CareerReport() {
  const { state, go, select } = useApp()
  const { wordbank: bank, articles, releases } = state
  const [open, view] = useState<Breakdown>()
  const byId = new Map(state.questions.map((q) => [q.qid, q]))
  const formal = state.round?.scope === 'formal' && state.round.sealed ? state.rows : []
  const valid = bank.sampling.filter((c) => c.selected)
  const byDate = (n: number) => fmt(bank.started + (n - 1) * 86400000)
  const articleOf = new Map(articles.flatMap((a) => a.versions.map((v) => [v.id, a.id] as const)))
  const published = releases.filter((r) => articleOf.has(r.versionId) && r.checks[0]?.result === '通过')
  const firstRelease = new Map(
    [...published].sort((a, b) => b.published - a.published).map((r) => [articleOf.get(r.versionId)!, r]),
  )
  const posts = [...firstRelease.values()]
  const today = posts.filter((r) => fmt(r.published) === fmt(Date.now()))
  const citations = new Map(
    published.flatMap((r) =>
      r.citations.map(
        (c) =>
          [
            c.attempt + '@' + r.url,
            [c.qid, platformNames[c.platform], r.url, c.attempt, fmt(c.observed, true)],
          ] as const,
      ),
    ),
  )
  const link = (row: string[]) => go('questions', row[0])
  const plans = bank.plans
  const days = [...new Set(plans.map((t) => t.day))]
  const agenda = (n?: number): Breakdown => ({
    title: n ? '第 ' + n + ' 天选题' : '选题清单',
    note: '点击第一列查看对应原问。排期仅供准备，进入生产前还要核实需求、企业事实与发布渠道。',
    rows: planSheet(n ? plans.filter((x) => x.day === n) : plans),
    showRow: (row) => go('questions', row[2]),
  })
  const schedule: Breakdown = {
    title: '内容排期',
    note: '按北京时间排期。点击计划日查看原始选题，点击最后一列核对当天首发的文章和链接。实绩统计整个项目，与计划选题不一定对应。',
    rows: [
      ['计划日', '日期', '计划数', '目标问题', '项目当日首发'],
      ...days.map((n) => {
        const group = plans.filter((p) => p.day === n)
        return [
          String(n),
          byDate(n),
          String(group.length),
          group.map((p) => p.qid).join('、'),
          String(posts.filter((p) => fmt(p.published) === byDate(n)).length),
        ]
      }),
    ],
    showRow: (row) => view(agenda(Number(row[0]))),
    showActual: (row) =>
      view(
        posted(
          posts.filter((p) => fmt(p.published) === row[1]),
          '第 ' + row[0] + ' 天项目首发',
        ),
      ),
  }
  const samples = (items: typeof valid): Breakdown => ({
    title: items === valid ? '已采样清单' : '探索采样计划',
    rows: [
      ['问题ID', '自然问句', '计划平台', '进度'],
      ...items.map((s) => [
        s.qid,
        byId.get(s.qid)?.text || '',
        platformNames[s.platform],
        s.selected ? verdicts[s.verdict] : '待核实',
      ]),
    ],
    note: '每个问题对应四个平台。点击问题 ID 进入该轮检测，探索采样不计入正式成果。',
    showRow: (row) => select({ page: 'monitor', round: bank.rid, focus: row[0] }),
    download: items.every(
      (s) =>
        state.rules[s.platform].export &&
        state.rounds.find((r) => r.id === bank.rid)?.config.rules[s.platform].export,
    ),
  })
  const drafts = (items: typeof articles, title: string): Breakdown => ({
    title,
    note: '按独立文章的最新版本统计，仅有选题或资料缺口不计入成稿。',
    rows: [
      ['文章编号', '标题', '目标问题', '版本', '审核时间'],
      ...items.map((a) => {
        const v = a.versions[0]
        return [
          a.id,
          v.title,
          v.sections.map((x) => x.qid).join('、'),
          String(v.version),
          fmt(v.approved, true),
        ]
      }),
    ],
    showRow: (r) => go('content', r[0]),
  })
  const posted = (items: typeof posts, title: string): Breakdown => ({
    title,
    note: '仅计最新页面核验通过的链接。同篇文章发布多次只取其中最早一条。时间为北京时间。',
    rows: [
      ['文章编号', '发布地址', '发布时间', '核验时间'],
      ...items.map((r) => [
        articleOf.get(r.versionId) || '',
        r.url,
        fmt(r.published, true),
        fmt(r.checks[0]?.created, true),
      ]),
    ],
    showRow: (r) => go('content', r[0]),
  })
  const official = (items: typeof formal, title: string): Breakdown => ({
    title,
    rows: [['问题ID', '冻结原问', '判定'], ...items.map((r) => [r.qid, r.text, results[r.result]])],
    note: '仅统计所选已封存正式轮次。已检测以四平台采样有效为准，新增覆盖还需前后可比。',
    download: false,
    showRow: (r) => select({ page: 'monitor', round: state.round!.id, focus: r[0] }),
  })
  const from = (title: string, data: Breakdown): Metric => ({
    title,
    n: data.rows.length - 1,
    onClick: () => view(data),
  })
  const prepared = articles.filter((a) => a.versions.length)
  return (
    <Card
      className="wb-report"
      title={
        <>
          <CalendarRange />
          职场项目进度<Tag tone="info">模拟演示</Tag>
        </>
      }
      extra={
        <>
          <Button className="small" onClick={() => select({ page: 'monitor', round: bank.rid, focus: '' })}>
            <ListChecks />
            查看探索轮次
          </Button>
          <Button className="small primary" onClick={() => go('production', 'career')}>
            <Send />
            按选题建立生产批次
          </Button>
        </>
      }
    >
      <MetricStrip
        metrics={[
          from('文章选题', agenda()),
          from('排期天数', schedule),
          from('计划采样格', samples(bank.sampling)),
          from('有效探索采样', samples(valid)),
        ]}
      />
      <div className="wb-progress">
        <span>
          探索进度 {valid.length} / {bank.sampling.length} 格
        </span>
        <progress value={valid.length} max={bank.sampling.length || 1} />
        <small>演示品牌与业务待确认，点击数字查看原始清单</small>
      </div>
      <details>
        <summary>数量统计中心 · 成稿、审核、发布与正式成效</summary>
        <div className="wb-group">
          <h3>生产与交付</h3>
          <MetricStrip
            metrics={[
              from('已生成文章', drafts(prepared, '已生成文章')),
              from(
                '已审核文章',
                drafts(
                  prepared.filter((a) => a.versions[0].approved),
                  '已审核文章',
                ),
              ),
              from('已发布文章', posted(posts, '已发布文章')),
              from('有效引用', {
                title: '有效引用',
                rows: [
                  ['问题ID', '平台', '发布地址', '采样编号', '采样时间'],
                  ...Array.from(citations.values(), (r) => [...r]),
                ],
                note: '限正式可比复测中，获授权且证据有效的已核验发布链接。按采样和链接去重。',
                showRow: link,
                download: false,
              }),
            ]}
          />
          <p className="muted">
            每日完成按项目中核验通过的文章首次发布日期计算。点击排期天数查看每日明细。
          </p>
          <MetricStrip
            metrics={[
              from('今日完成', posted(today, '今日完成')),
              from('累计完成', posted(posts, '累计完成')),
            ]}
          />
          <h3>正式检测</h3>
          <MetricStrip
            metrics={[
              from(
                '已检测问题',
                official(
                  formal.filter((r) => !r.missing),
                  '已检测问题',
                ),
              ),
              from(
                '未覆盖问题',
                official(
                  formal.filter((r) => r.result === 'NOT_FOUND'),
                  '未覆盖问题',
                ),
              ),
              from(
                '新增覆盖',
                official(
                  formal.filter((r) => r.change === 'gained'),
                  '新增覆盖',
                ),
              ),
            ]}
          />
          <small>
            {formal.length ? '当前已封存正式轮次 ' + state.round?.label : '当前未选择已封存的正式轮次。'}{' '}
            仅统计四平台完整采样，新增覆盖需与上轮可比。探索和发文均单列。
          </small>
        </div>
      </details>
      {open && <BreakdownList key={open.title} data={open} close={() => view(undefined)} />}
    </Card>
  )
}
