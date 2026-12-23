import { useEffect, useState } from 'react'
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookCheck,
  CalendarClock,
  Check,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Download,
  FileCheck2,
  Info,
  ScanLine,
  Shuffle,
  TrendingUp,
  TrendingDown,
} from 'lucide-react'
import { results, type Result } from '../../shared/coverage'
import { emptyFilter, filterRows, type Filter } from '../../shared/filter'
import { useApp } from '../api'
import { Action, Alert, Button, Card, Empty, Modal, Title } from '../components/UI'
import { RoundChooser, ExportPanel } from '../components/Measurement'
import { Matrix } from '../components/Matrix'
import './overview.css'
const labels = Object.keys(results) as Result[]
type Jump = (partial: Partial<Filter>) => void
function CoverageCard({ jump }: { jump: Jump }) {
  const {
    state: { summary: s },
  } = useApp()
  const [info, show] = useState(false)
  const total = s.total || 1
  let start = 0
  return (
    <section className="metric card coverage-card">
      <div className="metric-title">
        <h2>本轮覆盖情况</h2>
        <button className="info" aria-label="覆盖计算说明" onClick={() => show(true)}>
          <CircleHelp />
        </button>
        <span className="spacer" />
        <small>共 {s.total} 条问题</small>
      </div>
      <div className="coverage-visual">
        <button
          className="donut"
          onClick={() => jump({ verdict: 'FOUND' })}
          aria-label={'已搜到 ' + s.FOUND + ' 条，查看明细'}
        >
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {labels.map((k) => {
              const portion = (s[k] / total) * 100
              const gap = portion === 100 ? 0 : Math.min(0.85, portion * 0.11)
              const offset = start
              start += portion
              return portion ? (
                <circle
                  key={k}
                  className={k}
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  strokeWidth="12"
                  pathLength="100"
                  strokeDasharray={`${portion - gap} ${100 - portion + gap}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 60 60)"
                />
              ) : null
            })}
          </svg>
          <span>
            <b>{s.FOUND}</b>
            <small>条已搜到</small>
          </span>
        </button>
        <div className="legend">
          {labels.map((k) => (
            <button key={k} className={k} onClick={() => jump({ verdict: k })}>
              <i />
              <span>{results[k]}</span>
              <b>{s[k]}</b>
              <ChevronRight />
            </button>
          ))}
        </div>
      </div>
      {info && (
        <Modal title="独立词条如何计数" close={() => show(false)}>
          <p>
            本轮 {s.total} 条问题中，有 {s.FOUND}{' '}
            条搜到贵公司。按冻结的问题编号去重，至少一份有效联网回答正文明确提到本企业，即计 1 条。
          </p>
          <p>
            只有 4
            个平台均完成有效检测且正文都没有提及企业，才记为四平台均未搜到。没有命中但存在无效或缺失回答时，标记为待核实。
          </p>
          <Alert kind="info">仅出现在检索列表或引用来源不计数。负面提及也计入搜到，并单独标明风险。</Alert>
        </Modal>
      )}
    </section>
  )
}
function ProgressCard({ jump }: { jump: Jump }) {
  const {
    state: { summary: s },
    go,
  } = useApp()
  const rate = s.planned ? (100 * s.valid) / s.planned : 0
  return (
    <section className="metric card">
      <div className="metric-title">
        <h2>采样进度</h2>
        <span className="spacer" />
        <ScanLine className="metric-icon" />
      </div>
      <div className="metric-num">
        <b>{s.valid}</b>
        <span>/ {s.planned} 次</span>
        <span className="spacer" />
        <strong>{Number(rate.toFixed(1))}%</strong>
      </div>
      <div className="bar-track" role="progressbar" aria-valuenow={Math.round(rate)} aria-label="有效采样">
        <span style={{ width: rate + '%' }} />
      </div>
      <div className="metric-end">
        <span>有效联网回答</span>
        <button onClick={() => (s.valid === s.planned ? go('monitor') : jump({ gap: 'yes' }))}>
          {s.valid === s.planned ? '已全部完成' : '还需核实 ' + (s.planned - s.valid) + ' 次'}
          <ChevronRight />
        </button>
      </div>
    </section>
  )
}
function ChangeCard({ jump }: { jump: Jump }) {
  const {
    state: { summary: s },
  } = useApp()
  return (
    <section className="metric card">
      <div className="metric-title">
        <h2>覆盖变化</h2>
        <span className="spacer" />
        {s.net !== null && <small>可比 {s.comparable} 条</small>}
      </div>
      {s.net === null ? (
        <div className="no-change">
          <strong>暂无可比数据</strong>
          <small>两轮条件一致，且四个平台均测全后计算。</small>
        </div>
      ) : (
        <>
          <div className={'metric-num ' + (s.net < 0 ? 'negative' : 'positive')}>
            <b>
              {s.net > 0 ? '+' : ''}
              {s.net}
            </b>
            <span>净新增</span>
            {s.net > 0 ? <TrendingUp /> : s.net < 0 ? <TrendingDown /> : null}
          </div>
          <div className="change-segments">
            <button onClick={() => jump({ change: 'gained' })}>
              <ArrowUpRight />
              新增 <b>{s.gained}</b>
              <ChevronRight />
            </button>
            <button onClick={() => jump({ change: 'lost' })}>
              <ArrowDownRight />
              丢失 <b>{s.lost}</b>
              <ChevronRight />
            </button>
          </div>
        </>
      )}
    </section>
  )
}
function ServiceStrip({ show, jump }: { show: (s: string) => void; jump: Jump }) {
  const {
    state: { project: p, consents, questions, published, due, rows, round, summary: s },
    go,
  } = useApp()
  const baseline = rows.filter((row) => row.baseline === 'FOUND').length
  const missing = s.planned - s.valid
  const risk = rows.filter((row) => row.risk).length
  const task = risk
    ? '复核 ' + risk + ' 条风险提示'
    : missing
      ? '还需核实 ' + missing + ' 次采样'
      : due
        ? '安排 ' + due + ' 项到期复测'
        : s.NOT_FOUND
          ? '诊断 ' + s.NOT_FOUND + ' 条未搜到的问题'
          : '查看后续交付安排'
  const next = () =>
    risk
      ? jump({ risk: 'yes' })
      : missing
        ? jump({ gap: 'yes' })
        : go(due ? 'publication' : s.NOT_FOUND ? 'analysis' : 'reports')
  const needs = questions.filter((x) => x.status === 'candidate')
  const links = [
    {
      icon: BookCheck,
      label: '已确认词单',
      qty: consents.length,
      unit: '/ ' + p.target,
      action: () => go('questions'),
    },
    { icon: FileCheck2, label: '已发布文章', qty: published, unit: '篇', action: () => go('publication') },
    { icon: CalendarClock, label: '到期复测', qty: due, unit: '项', action: () => go('publication') },
    {
      icon: ClipboardList,
      label: '待补材料',
      qty: needs.length,
      unit: '项',
      action: () => show('待补材料'),
    },
  ]
  return (
    <section className="card service-progress">
      <div className="service-strip">
        {links.map(({ icon: Icon, label, qty, unit, action }) => (
          <button key={label} onClick={action}>
            <span className="service-icon">
              <Icon />
            </span>
            <span>{label}</span>
            <strong>{qty}</strong>
            <small>{unit}</small>
            <ChevronRight />
          </button>
        ))}
      </div>
      <div className="follow-up">
        <button onClick={next}>
          <span>下一步</span>
          {task}
          <ChevronRight size={14} />
        </button>
        {round?.scope === 'formal' &&
          (rows.some((row) => row.baseline) ? (
            <button onClick={() => jump({ baseline: 'yes' })}>
              服务前已搜到 {baseline} 条<ChevronRight size={14} />
            </button>
          ) : (
            <small>未登记服务前基线</small>
          ))}
      </div>
    </section>
  )
}
function EmptyProject() {
  const {
    go,
    state: { counts: c, consents, project: p },
    ops,
  } = useApp()
  const steps = [
    ['录入企业与别名', 'company', !!(p.brand || p.aliases)],
    ['导入候选词单', 'questions', !!c.total],
    ['补充需求依据', 'research', !!(c.ready + c.confirmed)],
    ['邀请客户签认', 'questions', !!consents.length],
    ['发起四平台检测', 'monitor', false],
  ] as const
  return (
    <Card>
      <Empty
        title="尚未检测"
        info={`本入口已纳入 ${consents.length} / ${p.target} 条，待补 ${p.target - consents.length} 条。无需先发文章，可直接开始基线检测。`}
      >
        <Button className="primary" onClick={() => go(consents.length && ops ? 'monitor' : 'questions')}>
          {consents.length && ops ? '开始基线检测' : c.total ? '查看词单' : '导入候选词'}
          <ArrowRight />
        </Button>
      </Empty>
      <div className="setup-steps">
        {steps.map(([title, where, done], i) => (
          <button key={where + i} onClick={() => go(where)}>
            <span className={done ? 'done' : ''}>{done ? <Check size={15} /> : i + 1}</span>
            {title}
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
    </Card>
  )
}
export function Overview() {
  const {
    state: { summary: s, round: r, rounds, rows, draws, questions },
    route,
    select,
    act,
    go,
  } = useApp()
  const [filters, set] = useState<Filter>(emptyFilter),
    [mode, show] = useState('')
  const [key, reset] = useState(0)
  const plan = rounds.find((x) => x.entry === route.entry && x.scope === 'formal' && !x.sealed)
  const close = () => show('')
  useEffect(() => {
    set(route.focus.startsWith('draw') ? { ...emptyFilter, draw: route.focus } : emptyFilter)
    reset((n) => n + 1)
  }, [r?.id, route.focus])
  const filtered = filterRows(rows, filters, draws.find((x) => x.id === filters.draw)?.qids)
  function jump(f: Partial<Filter>) {
    set({ ...emptyFilter, ...f })
    reset(key + 1)
    requestAnimationFrame(() =>
      document.getElementById('matrix')?.scrollIntoView({ block: 'start', behavior: 'instant' }),
    )
  }
  return (
    <>
      <Title title="哪些问题能搜到我的企业？" sub={<RoundChooser />}>
        {r && (
          <>
            <Action
              run={async () => {
                const id = await act('随机抽查', { rid: r.id }, '抽查已记录，可在交付中心回看')
                jump({ draw: id })
              }}
            >
              <Shuffle />
              抽查 {Math.min(10, s.total)} 条
            </Action>
            <Button className="primary" onClick={() => show('export')}>
              <Download />
              导出报告
            </Button>
          </>
        )}
      </Title>
      {!r ? (
        <EmptyProject />
      ) : (
        <>
          {plan && plan.id !== r.id && (
            <div className="row banner">
              <Info size={16} />
              当前展示最近封存报告。
              <Button className="link" onClick={() => select({ round: plan.id })}>
                切到本轮进行中
                <ArrowRight />
              </Button>
            </div>
          )}
          {r.scope === 'formal' && s.gap > 0 && (
            <Alert kind="info">
              已纳入 {s.total}/{s.target}，待补 {s.gap}。当前 {s.total} 条中已搜到 {s.FOUND}{' '}
              条。合同缺口不计入待核实。
            </Alert>
          )}
          <div className="metrics">
            <CoverageCard jump={jump} />
            <ProgressCard jump={jump} />
            <ChangeCard jump={jump} />
          </div>
          <ServiceStrip show={show} jump={jump} />
          <Matrix key={key} data={filtered} filters={filters} change={set} />
          <div className="row report-foot">
            <small>
              模型 · {r.config.models || '版本未知'}{' '}
              {(!r.config.models || r.config.models.includes('未知')) && ' · 未知版本限制跨期解释'}
              　按同条件、四平台均测全的共同问题计算变化
            </small>
            <span className="spacer" />
            <Button className="link" onClick={() => go('reports')}>
              查看交付计划
              <ArrowRight />
            </Button>
          </div>
        </>
      )}
      {mode === 'export' && <ExportPanel filters={filters} count={filtered.length} close={close} />}
      {mode && mode !== 'export' && (
        <Modal title={mode} close={close}>
          {mode === '待补材料' && questions.some((q) => q.status === 'candidate') ? (
            questions
              .filter((q) => q.status === 'candidate')
              .map((q) => (
                <Button key={q.qid} className="link wrap" onClick={() => go('questions', q.qid)}>
                  {q.qid} · {q.text}
                </Button>
              ))
          ) : (
            <Empty title={'暂无' + mode} info="可以先监测现状，有核验发布记录后再按发布日安排复测。" />
          )}
        </Modal>
      )}
    </>
  )
}
