import { useState, type ReactNode } from 'react'
import { ArrowUpRight, CalendarClock, ChevronRight, Download, FileCheck2, Send } from 'lucide-react'
import { platforms, type Platform } from '../../shared/coverage'
import type { CockpitData } from '../../server/services/cockpit'
import { fmt, useApp } from '../api'
import { ExportPanel, RoundChooser } from '../components/Measurement'
import { Alert, Button, Card, Choice, Empty, Tag, Title } from '../components/UI'
import { CockpitDetail, type Drill, useRead } from './CockpitDetail'
import { CockpitCharts } from './CockpitCharts'
import { PilotReview } from './PilotReview'
import { percent } from '../../shared/cockpit'
import './cockpit.css'

function Metric({
  label,
  value,
  hint,
  onClick,
  tone = '',
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  onClick: () => void
  tone?: string
}) {
  return (
    <button className={'cp-metric ' + tone} aria-label={label} onClick={onClick}>
      <span>
        {label} <ChevronRight size={14} />
      </span>
      <b>{value}</b>
      {hint && <small>{hint}</small>}
    </button>
  )
}
const sign = (n: number | null) => (n === null ? '—' : (n > 0 ? '+' : '') + n)
type Rows = CockpitData['rows']
type Props = { data: CockpitData; open: (drill: Drill) => void }

function Summary({ data, open }: Props) {
  const { state, go, select } = useApp()
  const [basis, compare] = useState('previous')
  const { current, previous, baseline, cumulative, rows } = data
  const s = current.summary
  const vsBaseline = basis === 'baseline'
  const change = vsBaseline ? cumulative : s
  const key = vsBaseline ? 'baselineChange' : 'change'
  const source = vsBaseline ? baseline : previous
  const relative = vsBaseline ? '服务前' : '上次'
  const found = rows.filter((x) => x.result === 'FOUND')
  const repeated = rows.filter((x) => x.repeatedGain)
  const pendingRepeat = rows.filter((x) => x.baselineChange === 'gained' && !x.repeatedGain)
  const valid = rows.filter((x) => platforms.some((p) => x.cells[p] !== 'UNKNOWN'))
  const items = (title: string, rows: Rows) => open({ title, rows })
  const changes = (title: string, rows: Rows) =>
    open({ title: title + ' · 较' + relative, rows, basis: vsBaseline ? 'baseline' : 'previous' })
  const approved = state.articles.filter((a) =>
    a.versions.some((v) => v.version === a.version && v.approved),
  )
  const pending = state.reminders
    .filter(
      (r) =>
        !r.completedRound && state.rounds.some((rr) => rr.id === r.rid && rr.entry === state.round?.entry),
    )
    .sort((a, b) => a.due - b.due)[0]
  return (
    <>
      <section className="cp-overview">
        <button className="cp-main" aria-label="当前覆盖" onClick={() => items('当前覆盖', found)}>
          <span>
            当前覆盖 <ArrowUpRight size={17} />
          </span>
          <div>
            <b>{s.FOUND}</b> / {s.total} 个问题
          </div>
          <span>
            覆盖率 <strong>{percent(s.FOUND, s.total)}</strong>
          </span>
        </button>
        <div className="cp-kpis">
          <Metric
            label="初始覆盖"
            value={baseline?.summary.FOUND ?? '—'}
            hint={baseline ? '服务前 · 第 ' + baseline.no + ' 轮' : '未登记基线'}
            onClick={() =>
              open({
                title: '初始覆盖',
                rows: data.baselineRows.filter((x) => x.result === 'FOUND'),
                hint: baseline ? '服务前题库的原始问题，包含后续替换的旧问题。' : '未登记服务前基线。',
              })
            }
          />
          <Metric
            label="累计净新增"
            tone="gain"
            value={sign(cumulative.net)}
            hint={cumulative.comparable ? '基线可比 ' + cumulative.comparable + ' 题' : '暂无基线可比题'}
            onClick={() =>
              open({
                title: '累计净新增',
                basis: 'baseline',
                rows: rows.filter((x) => x.baselineChange === 'gained' || x.baselineChange === 'lost'),
                hint: cumulative.comparable
                  ? `较服务前新增 ${cumulative.gained}，丢失 ${cumulative.lost}，净新增 ${sign(cumulative.net)}。下方逐条列出新增及丢失问题。`
                  : '暂无可比问题。',
              })
            }
          />
          <Metric
            label="未覆盖问题"
            value={s.NOT_FOUND}
            hint="四平台均未提及"
            onClick={() =>
              items(
                '未覆盖问题',
                rows.filter((x) => x.result === 'NOT_FOUND'),
              )
            }
          />
          <Metric
            label="待核实"
            value={s.PENDING}
            tone="warn"
            hint="证据不足"
            onClick={() =>
              items(
                '待核实',
                rows.filter((x) => x.result === 'PENDING'),
              )
            }
          />
          <Metric
            label="有效采样"
            value={
              <>
                {s.valid}
                <em> / {s.planned}</em>
              </>
            }
            hint={percent(s.valid, s.planned)}
            onClick={() =>
              open({
                title: '有效采样',
                rows: valid,
                hint: '每条原问计入 1 至 4 个有效平台回答，共 ' + s.valid + ' 次。',
              })
            }
          />
          <Metric
            label="合同问题"
            value={s.target}
            hint={'本轮纳入 ' + s.total + ' 题'}
            onClick={() => items('本轮合同问题', rows)}
          />
        </div>
      </section>
      <div className="cp-workline">
        <button onClick={() => go('content')}>
          <FileCheck2 />
          文章完成 <b>{approved.length} 篇</b>
          <small>项目当前版本已过审</small>
        </button>
        <button onClick={() => go('publication')}>
          <Send />
          核验发布 <b>{state.releases.filter((item) => item.checks[0]?.result === '通过').length} 条</b>
          <small>已回填 {state.releases.length} 条，按最近核验结果统计</small>
        </button>
        <button
          className="cp-fastgain"
          onClick={() =>
            items(
              '本轮新增',
              rows.filter((x) => x.change === 'gained'),
            )
          }
        >
          <ArrowUpRight />
          本轮新增 <b>{s.comparable ? s.gained + ' 题' : '—'}</b>
        </button>
        <button onClick={() => go('monitor')}>
          <CalendarClock />
          下次检测 <b>{data.nextDetection ? fmt(data.nextDetection, true) : '未排期'}</b>
          {pending && <small>复测提醒 · {fmt(pending.due, true)}</small>}
        </button>
      </div>
      {current.sealed && cumulative.gained > 0 && (
        <div className="cp-repeat">
          <small>较服务前新增 {cumulative.gained} 题，按最近两轮能否跨日复现分组</small>
          {repeated.length > 0 && (
            <Button
              className="link"
              onClick={() =>
                open({
                  title: '跨日复现的新增问题',
                  rows: repeated,
                  basis: 'baseline',
                  hint: '服务前四平台均未搜到，最近两轮均搜到。三轮采样日期依次分开，原问和检测条件一致且四平台均有效。两次命中可能来自不同平台。',
                })
              }
            >
              已跨日复现 {repeated.length} 题 <ChevronRight />
            </Button>
          )}
          {pendingRepeat.length > 0 && (
            <Button
              className="link"
              onClick={() =>
                open({
                  title: '待跨日复测的新增问题',
                  rows: pendingRepeat,
                  basis: 'baseline',
                  hint: '这些题本轮已搜到，但尚无两次连续跨日命中的完整证据。请另选日期，按原入口、原问和相同条件采齐四个平台并封存。',
                })
              }
            >
              待跨日复测 {pendingRepeat.length} 题 <ChevronRight />
            </Button>
          )}
        </div>
      )}
      <PilotReview key={state.project.id + state.project.start} />
      <Card
        className="cp-changes"
        title="覆盖变化"
        extra={
          <>
            <Button
              className="link"
              disabled={!previous}
              onClick={() => previous && select({ round: previous.id, focus: '' })}
            >
              上次覆盖 {previous?.summary.FOUND ?? '—'}
              <ArrowUpRight />
            </Button>
            <Choice
              label="对比轮次"
              value={basis}
              options={{ previous: '对比上次', baseline: '对比服务前' }}
              change={compare}
            />
          </>
        }
      >
        <div className="cp-metrics">
          <Metric
            label="新增覆盖"
            tone="gain"
            value={change.comparable ? change.gained : '—'}
            onClick={() =>
              changes(
                '新增覆盖',
                rows.filter((x) => x[key] === 'gained'),
              )
            }
          />
          <Metric
            label="丢失覆盖"
            tone="loss"
            value={change.comparable ? change.lost : '—'}
            onClick={() =>
              changes(
                '丢失覆盖',
                rows.filter((x) => x[key] === 'lost'),
              )
            }
          />
          <Metric
            label="净新增"
            value={sign(change.net)}
            onClick={() =>
              changes(
                '净新增 · 新增和丢失清单',
                rows.filter((x) => x[key] === 'gained' || x[key] === 'lost'),
              )
            }
          />
          <Metric
            label="持续覆盖"
            value={change.comparable ? change.kept : '—'}
            onClick={() =>
              changes(
                '持续覆盖',
                rows.filter((x) => x[key] === 'kept'),
              )
            }
          />
          <Metric
            label="持续未覆盖"
            value={change.comparable ? change.missed : '—'}
            onClick={() =>
              changes(
                '持续未覆盖',
                rows.filter((x) => x[key] === 'missed'),
              )
            }
          />
          <Metric
            label="不可比"
            value={change.incomparable}
            tone="warn"
            onClick={() =>
              changes(
                '不可比',
                rows.filter((x) => x[key] === 'incomparable'),
              )
            }
          />
        </div>
        <div className="row">
          <Button
            className="link"
            onClick={() =>
              changes(
                '可比问题',
                rows.filter((x) => x[key] !== 'incomparable'),
              )
            }
          >
            可比 {change.comparable} / {s.total} 题<ChevronRight />
          </Button>
          <small>
            {!source || source.id === current.id
              ? '暂无对应历史轮次。'
              : `第 ${source.no} 轮 → 第 ${current.no} 轮。`}
            仅统计两轮原问、检测条件一致且四平台均有有效回答的问题。
          </small>
        </div>
      </Card>
    </>
  )
}

function Signals({ data, open }: Props) {
  const { rows, signals: s, current } = data
  type Item = (typeof s.items)[number]
  function signals(title: string, filter: (item: Item) => boolean) {
    const matches = new Map<string, Platform[]>()
    for (const item of s.items.filter(filter))
      matches.set(item.qid, [...(matches.get(item.qid) ?? []), item.platform])
    open({
      title,
      rows: rows.filter((x) => matches.has(x.qid)),
      matches,
      hint: '同一问题可对应多个平台回答和多个引用网址。清单按问题去重，点开可查看命中平台的正文与引用。',
    })
  }
  return (
    <Card title="平台回答与引用" className="cp-signals" extra={<Tag>可分析 {s.eligible} 次</Tag>}>
      <div className="cp-metrics">
        <Metric
          label="平台提及"
          value={current.summary.hits}
          onClick={() =>
            open({
              title: '平台提及',
              rows: rows.filter((x) => x.result === 'FOUND'),
              matches: new Map(rows.map((x) => [x.qid, platforms.filter((p) => x.cells[p] === 'HIT')])),
            })
          }
        />
        <Metric
          label="品牌推荐"
          value={s.eligible ? s.recommended : '—'}
          onClick={() => signals('品牌推荐', (x) => !!x.position)}
        />
        <Metric
          label="第一推荐"
          value={s.eligible ? s.first : '—'}
          onClick={() => signals('第一推荐', (x) => x.position === 'first')}
        />
        <Metric
          label="正式引用"
          value={s.eligible ? s.citations : '—'}
          onClick={() => signals('正式引用', (x) => !!x.citations.length)}
        />
        <Metric
          label="引用来源"
          value={s.eligible ? s.sources : '—'}
          onClick={() => signals('引用来源', (x) => !!x.citations.length)}
        />
        <Metric
          label="核验发布被引"
          value={s.eligible ? s.verified : '—'}
          onClick={() => signals('已核验发布被引', (x) => !!x.verified.length)}
        />
      </div>
      <details>
        <summary>统计口径 · 提及、推荐和引用分别计算</summary>
        <p>
          每个独立问题最多计一次覆盖，可有多次平台提及。推荐与引用仅分析获准且可回放的有效回答。
          仅识别句首明确指向企业的“推荐”“建议选择”等措辞，首选、首推、第一推荐计入第一推荐。疑问、风险与歧义情形不计为推荐。
        </p>
        <p>
          正式引用按每个回答中的实际引用网址去重，不含检索列表。来源按整轮网址去重。核验发布被引须匹配最近一次核验通过的发布网址，采样不早于发布时间。导出报告按交付截止时的核验结果统计。
        </p>
      </details>
    </Card>
  )
}

function Dashboard({ id }: { id: string }) {
  const { state, route, go } = useApp()
  const { data, error, retry } = useRead<CockpitData>(`/projects/${route.pid}/cockpit/${id}`)
  const [drill, open] = useState<Drill>()
  if (!data)
    return (
      <Card
        title="本轮概况"
        extra={
          <Button onClick={() => go('home')}>
            查看问题清单
            <ChevronRight />
          </Button>
        }
      >
        <p>
          已覆盖 {state.summary.FOUND} / {state.summary.total} 题 · 未覆盖 {state.summary.NOT_FOUND} 题 ·
          待核实 {state.summary.PENDING} 题
        </p>
        {error ? (
          <Alert>
            {error}{' '}
            <Button className="small" onClick={retry}>
              重新读取
            </Button>
          </Alert>
        ) : (
          <small role="status">正在核对历史轮次、引用与服务记录…</small>
        )}
      </Card>
    )
  return (
    <>
      <Summary data={data} open={open} />
      <Signals data={data} open={open} />
      <CockpitCharts data={data} open={open} />
      {drill && <CockpitDetail drill={drill} data={data} close={() => open(undefined)} />}
    </>
  )
}

export function Cockpit() {
  const { state, route, select, go } = useApp()
  const [exporting, show] = useState(false)
  const { round: r, project: p } = state
  const latest = state.rounds.find((rr) => rr.scope === 'formal' && rr.entry === route.entry)
  return (
    <div className="cockpit stack">
      <Title
        title={
          <>
            {p.name}
            <span className="cp-page-name"> · 客户驾驶舱</span>
          </>
        }
        sub={<RoundChooser />}
      >
        <Button onClick={() => go('reports')}>
          客户交付
          <ArrowUpRight />
        </Button>
        {r?.scope === 'formal' && (
          <Button className="primary" onClick={() => show(true)}>
            <Download />
            导出报告
          </Button>
        )}
      </Title>
      <div className="row cp-period">
        <span>
          服务周期　{p.start || p.end ? (p.start || '未登记') + ' 至 ' + (p.end || '未登记') : '未登记'}
        </span>
        {r && (
          <span>
            {r.sealed ? '封存时间' : '创建时间'}　{fmt(r.sealed || r.created, true)}
          </span>
        )}
      </div>
      {r?.scope === 'formal' ? (
        <Dashboard key={r.id} id={r.id} />
      ) : (
        <>
          <PilotReview key={p.id + p.start} />
          <Empty
            title={r ? '探索批次不计入正式服务成果' : '此入口暂无正式检测轮次'}
            info="完成正式检测后，可在此查看覆盖情况与服务记录。"
          >
            {latest ? (
              <Button onClick={() => select({ round: latest.id, focus: '' })}>查看正式轮次</Button>
            ) : (
              <Button onClick={() => go('monitor')}>前往检测中心</Button>
            )}
          </Empty>
        </>
      )}
      {exporting && <ExportPanel close={() => show(false)} />}
    </div>
  )
}
