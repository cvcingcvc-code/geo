import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  GitCompareArrows,
  Layers,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import type { DiagnosisIterations } from '../../server/services/diagnosis-hub'
import { entries, type Entry } from '../../shared/coverage'
import {
  buildGapRemediationKit,
  evaluateBusinessLoopHealth,
  type CitedDomainSignal,
} from '../../shared/geo-remediation'
import { fmt, request, useApp } from '../api'
import { Button, Tag } from '../components/UI'

export function DiagnosisIterationPanel(props: {
  selectedRid: string
  selectedEntry?: Entry
  onSelectRound: (rid: string) => void
  citedDomains?: CitedDomainSignal[]
  onSwitchTools?: () => void
}) {
  const { state, go, notify } = useApp()
  const pid = state?.project.id
  const entry = props.selectedEntry
  const [data, setData] = useState<DiagnosisIterations | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [attempt, retry] = useState(0)
  const [showKit, setShowKit] = useState(false)
  const [kitTab, setKitTab] = useState<'faq' | 'schema' | 'drafts' | 'channels'>('faq')
  const [draftChannel, setDraftChannel] = useState<'wechat' | 'zhihu' | 'toutiao'>('wechat')

  useEffect(() => {
    if (!pid) {
      setData(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(false)
    setData(null)
    const qs = entry ? `?entry=${encodeURIComponent(entry)}` : ''
    request<DiagnosisIterations>(`/projects/${pid}/diagnosis-iterations${qs}`)
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [pid, entry, state.rounds, attempt])

  const approvedFacts = useMemo(
    () =>
      (state?.validFacts || [])
        .filter((f) => f.expires > Date.now())
        .map((f) => ({ id: f.id, label: f.label, content: f.content })),
    [state?.validFacts, showKit],
  )

  const remediationKit = useMemo(() => {
    if (!data || data.latestRid !== props.selectedRid || !data.timeline.at(-1)?.sealed) return null
    const targetItems = [
      ...data.lostItems.map((item) => ({ ...item, priority: 'P0' as const })),
      ...data.persistentGaps.map((item) => ({ ...item, priority: 'P1' as const })),
    ]
    if (targetItems.length === 0) return null
    return buildGapRemediationKit({
      brand: state?.project.brand || state?.project.name || '目标品牌',
      website: state?.project.website || '',
      items: targetItems,
      citedDomains: props.citedDomains,
      verifiedFacts: approvedFacts,
    })
  }, [
    data,
    props.selectedRid,
    state?.project.brand,
    state?.project.name,
    state?.project.website,
    props.citedDomains,
    approvedFacts,
  ])

  const loopHealth = useMemo(() => {
    if (!data) return null
    const latest = data.timeline.at(-1)
    const comparablePair = latest?.sealed && latest.comparableWithPrev && data.timeline.at(-2)?.sealed
    return evaluateBusinessLoopHealth({
      sealedRounds: data.timeline.filter((r) => r.sealed).length,
      hasBaseline: Boolean(data.timeline[0]?.serviceBefore),
      baselineComparable: data.baselineComparable,
      totalRounds: data.timeline.length,
      approvedFacts: approvedFacts.length,
      websiteAudits: data.auditCount,
      websiteBlocked: data.latestAuditBlocked,
      verifiedReleases: state.releases.filter((r) => r.checks[0]?.result === '通过').length,
      totalReleases: state.releases.length,
      comparableRounds: comparablePair ? 2 : 0,
      netChange: comparablePair ? data.netChange : null,
    })
  }, [data, approvedFacts.length, state.releases])

  function handleLoopAction(target: 'monitor' | 'research' | 'tools' | 'publication') {
    if (target === 'tools' && props.onSwitchTools) {
      props.onSwitchTools()
      return
    }
    if (target === 'tools') {
      go('diagnosis')
      return
    }
    go(target)
  }

  async function copyKitText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      notify(`已复制 ${label}`)
    } catch {
      notify('当前浏览器限制自动复制，请手动选中文本框复制')
    }
  }

  function downloadKitHtml() {
    if (!remediationKit) return
    const blob = new Blob([remediationKit.htmlSnippet], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `GEO-remediation-faq-${remediationKit.brand.replace(/[^\w\u4e00-\u9fa5-]/g, '_')}.html`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 5000)
    notify('已下载官网整改 FAQ + Schema 模板页 (.html)')
  }

  if (error)
    return (
      <p role="alert">
        暂时无法读取正式轮次。<Button onClick={() => retry(attempt + 1)}>重新加载趋势</Button>
      </p>
    )
  if (data && !data.timeline.length) return <p>此入口暂无正式检测轮次，探索数据单独查看。</p>
  if (!pid || (!loading && !data)) return null

  const timeline = data?.timeline || []
  const latest = timeline[timeline.length - 1]
  const chartWidth = 640
  const chartHeight = 168
  const padX = 44
  const padTop = 22
  const padBottom = 34
  const plotW = chartWidth - padX * 2
  const plotH = chartHeight - padTop - padBottom

  const points = timeline.map((pt, idx) => {
    const x = timeline.length === 1 ? padX + plotW / 2 : padX + (idx / (timeline.length - 1)) * plotW
    const pct = pt.hitRate ?? 0
    const y = padTop + plotH - (pct / 100) * plotH
    return { ...pt, x, y, pct }
  })

  const linePath = points
    .map((p, i) => {
      const prior = points[i - 1]
      if (
        !prior?.sealed ||
        !p.sealed ||
        !p.comparable ||
        p.comparable !== p.total ||
        p.total !== prior.total
      )
        return ''
      return `M ${prior.x} ${prior.y} L ${p.x} ${p.y}`
    })
    .join(' ')

  const netTone =
    data?.netChange === null || data?.netChange === undefined
      ? 'neutral'
      : data.netChange > 0
        ? 'good'
        : data.netChange < 0
          ? 'danger'
          : 'neutral'

  return (
    <section className="diag-iter-card" aria-label="多轮数据与迭代闭环">
      <div className="diag-iter-head">
        <div>
          <span className="diag-iter-kicker">
            <TrendingUp size={13} /> 数据与迭代 · 同入口可比口径
          </span>
          <h3>多轮覆盖率趋势与净增 / 流失追踪</h3>
          <p className="diag-iter-sub">
            仅对照同入口、同原问、同检测条件且四平台记录完整的正式轮次。新增减去流失，才是净变化。
          </p>
        </div>

        {data && data.entriesAvailable.length > 1 && (
          <div className="diag-iter-entry-tabs" role="tablist" aria-label="切换监测入口">
            {data.entriesAvailable.map((e) => (
              <button
                key={e}
                type="button"
                role="tab"
                aria-selected={data.entry === e}
                className={data.entry === e ? 'active' : ''}
                onClick={() => {
                  const r = state.rounds.find((r) => r.entry === e && r.scope === 'formal')
                  if (r) props.onSelectRound(r.id)
                }}
              >
                {entries[e]}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="diag-iter-loading">正在计算多轮可比趋势…</div>
      ) : (
        data && (
          <>
            <div className="row">
              <strong>
                {entries[data.entry]} · 最新正式轮次 · {latest.label}
              </strong>
              <Tag tone={latest.sealed ? 'ok' : 'warn'}>
                {latest.sealed ? '已封存' : '采样中，变化为暂估'}
              </Tag>
              {latest.rid !== props.selectedRid && (
                <Button className="small" onClick={() => props.onSelectRound(latest.rid)}>
                  回到最新轮次
                </Button>
              )}
            </div>
            <div className="diag-iter-kpis">
              <div className={`diag-iter-kpi tone-${netTone}`}>
                <span className="diag-iter-kpi-label">
                  <GitCompareArrows size={14} /> 较上轮净变化
                </span>
                <strong className="diag-iter-kpi-val">
                  {data.netChange === null
                    ? '不可比'
                    : data.netChange > 0
                      ? `+${data.netChange}`
                      : String(data.netChange)}
                </strong>
                <span className="diag-iter-kpi-note">
                  {latest?.comparableWithPrev
                    ? `共 ${latest.comparable} 道可比独立题`
                    : timeline.length < 2
                      ? '当前仅 1 轮，待下轮复测对比'
                      : '条件变化或未满 4 平台有效样本'}
                </span>
              </div>

              <div className="diag-iter-kpi tone-good">
                <span className="diag-iter-kpi-label">
                  <ArrowUpRight size={14} /> 新增覆盖
                </span>
                <strong className="diag-iter-kpi-val">
                  {latest.comparable ? '+' + data.gainedItems.length : '—'}
                </strong>
                <span className="diag-iter-kpi-note">
                  {latest.comparable ? '保持 ' + data.keptCount + ' 题 · ' : ''}最新有效命中率{' '}
                  {latest?.hitRate === null || latest?.hitRate === undefined ? '—' : `${latest.hitRate}%`}
                </span>
              </div>

              <div
                className={`diag-iter-kpi ${data.lostItems.length > 0 ? 'tone-danger' : 'tone-neutral'}`}
              >
                <span className="diag-iter-kpi-label">
                  <ArrowDownRight size={14} /> 掉出 / 流失预警
                </span>
                <strong className="diag-iter-kpi-val">
                  {latest.comparable ? data.lostItems.length : '—'}
                </strong>
                <span className="diag-iter-kpi-note">
                  {latest.comparable
                    ? data.lostItems.length > 0
                      ? '先核对流失题的回答和引用页'
                      : '可比问题中未见流失'
                    : '暂无可比问题'}
                </span>
              </div>

              <div className="diag-iter-kpi tone-amber">
                <span className="diag-iter-kpi-label">
                  <Layers size={14} /> 持续未搜到缺口
                </span>
                <strong className="diag-iter-kpi-val">
                  {latest.comparable ? data.persistentGaps.length : '—'}
                </strong>
                <span className="diag-iter-kpi-note">不可比 / 待核实 {data.incomparableCount} 题</span>
              </div>
            </div>

            {/* SVG 迭代趋势图 */}
            <div className="diag-iter-chart-wrap">
              <div className="diag-iter-chart-bar">
                <span className="diag-iter-chart-title">
                  有效命中率迭代轨迹（{entries[data.entry]} · 共 {timeline.length} 轮）
                </span>
                <span className="diag-iter-chart-hint">
                  命中率按已判定题计算。仅连接题目全部可比的封存轮次。点击查看逐题证据。
                </span>
              </div>
              <svg
                className="diag-iter-svg"
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                role="img"
                aria-label="多轮有效命中率趋势图"
              >
                {[0, 50, 100].map((tick) => {
                  const y = padTop + plotH - (tick / 100) * plotH
                  return (
                    <g key={tick}>
                      <line
                        x1={padX}
                        y1={y}
                        x2={chartWidth - padX}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray={tick === 0 ? undefined : '4 4'}
                        strokeWidth="1"
                      />
                      <text x={padX - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#64748b">
                        {tick}%
                      </text>
                    </g>
                  )
                })}
                {linePath.trim() && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {points.map((pt) => {
                  const active = pt.rid === props.selectedRid
                  return (
                    <g
                      key={pt.rid}
                      className="diag-iter-node"
                      onClick={() => props.onSelectRound(pt.rid)}
                      style={{ cursor: 'pointer' }}
                    >
                      {active && pt.hitRate !== null && (
                        <circle cx={pt.x} cy={pt.y} r="10" fill="#2563eb" fillOpacity="0.16" />
                      )}
                      {pt.hitRate !== null && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={active ? '5.5' : '4.5'}
                          fill={active ? '#1d4ed8' : '#ffffff'}
                          stroke="#2563eb"
                          strokeWidth="2.5"
                        />
                      )}
                      <text
                        x={pt.x}
                        y={pt.hitRate === null ? chartHeight / 2 : Math.max(13, pt.y - 11)}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill={active ? '#1d4ed8' : '#0f172a'}
                      >
                        {pt.hitRate === null ? '待核' : `${pt.hitRate}%`}
                      </text>
                      <text
                        x={pt.x}
                        y={chartHeight - 12}
                        textAnchor="middle"
                        fontSize="11"
                        fill={active ? '#0f172a' : '#64748b'}
                        fontWeight={active ? '600' : '400'}
                      >
                        {pt.label.length > 10 ? `${pt.label.slice(0, 10)}…` : pt.label}
                      </text>
                    </g>
                  )
                })}
              </svg>
              <div className="diag-iter-round-pills">
                {timeline.map((pt) => (
                  <button
                    key={pt.rid}
                    type="button"
                    className={`diag-iter-pill ${pt.rid === props.selectedRid ? 'active' : ''}`}
                    onClick={() => props.onSelectRound(pt.rid)}
                  >
                    <span className="diag-iter-pill-name">{pt.label}</span>
                    <span className="diag-iter-pill-meta">
                      命中 {pt.found}/{pt.effective} 道已判定题 · 待核 {pt.pending} ·{' '}
                      {pt.sealed ? '封存' : '建轮'} {fmt(pt.sealedAt ?? pt.created).slice(0, 10)}
                    </span>
                    {pt.sealed && <Tag tone="ok">已封存</Tag>}
                  </button>
                ))}
              </div>
            </div>

            {/* 下一轮迭代优化行动清单 */}
            {(data.lostItems.length > 0 ||
              data.persistentGaps.length > 0 ||
              data.gainedItems.length > 0) && (
              <div className="diag-iter-actions">
                <div className="diag-iter-actions-head">
                  <h4>
                    <Sparkles size={15} /> 下一轮迭代优化清单
                  </h4>
                  <div className="actions">
                    {remediationKit && (
                      <Button
                        className={`small ${showKit ? '' : 'primary'}`}
                        onClick={() => setShowKit((v) => !v)}
                      >
                        <Code2 size={14} />
                        {showKit
                          ? '收起整改模板包'
                          : `一键生成整改 FAQ + Schema（${remediationKit.questionCount} 题）`}
                      </Button>
                    )}
                    <Button className="small" onClick={() => go('content')}>
                      去内容中心推进优化
                    </Button>
                  </div>
                </div>

                <div className="diag-iter-diff-grid">
                  {data.lostItems.length > 0 && (
                    <div className="diag-iter-diff-col tone-danger">
                      <div className="diag-iter-diff-title">
                        <AlertTriangle size={14} /> P0 掉出预警（{data.lostItems.length}）
                      </div>
                      <ul>
                        {data.lostItems.slice(0, 5).map((item) => (
                          <li key={item.qid}>
                            <span className="diag-iter-qid">{item.qid}</span>
                            <span>{item.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {data.persistentGaps.length > 0 && (
                    <div className="diag-iter-diff-col tone-amber">
                      <div className="diag-iter-diff-title">
                        <Layers size={14} /> P1 持续缺口待补齐（{data.persistentGaps.length}）
                      </div>
                      <ul>
                        {data.persistentGaps.slice(0, 5).map((item) => (
                          <li key={item.qid}>
                            <span className="diag-iter-qid">{item.qid}</span>
                            <span>{item.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {data.gainedItems.length > 0 && (
                    <div className="diag-iter-diff-col tone-good">
                      <div className="diag-iter-diff-title">
                        <CheckCircle2 size={14} /> 本轮新增覆盖（{data.gainedItems.length}）
                      </div>
                      <ul>
                        {data.gainedItems.slice(0, 5).map((item) => (
                          <li key={item.qid}>
                            <span className="diag-iter-qid">{item.qid}</span>
                            <span>{item.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {showKit && remediationKit && (
                  <div className="diag-kit-box" aria-label="官网整改 FAQ 与 Schema 模板包">
                    <div className="diag-kit-head">
                      <div className="diag-iter-entry-tabs" role="tablist">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={kitTab === 'faq'}
                          className={kitTab === 'faq' ? 'active' : ''}
                          onClick={() => setKitTab('faq')}
                        >
                          FAQ 文案（已锚定 {remediationKit.verifiedFactCount} 条事实）
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={kitTab === 'schema'}
                          className={kitTab === 'schema' ? 'active' : ''}
                          onClick={() => setKitTab('schema')}
                        >
                          JSON-LD Schema
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={kitTab === 'drafts'}
                          className={kitTab === 'drafts' ? 'active' : ''}
                          onClick={() => setKitTab('drafts')}
                        >
                          分平台实证稿包 (3渠道)
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={kitTab === 'channels'}
                          className={kitTab === 'channels' ? 'active' : ''}
                          onClick={() => setKitTab('channels')}
                        >
                          渠道策略与 30 天试点
                        </button>
                      </div>
                      <div className="actions">
                        <Button
                          className="small"
                          onClick={() => {
                            const activeDraft =
                              remediationKit.channelDrafts.find((d) => d.channel === draftChannel) ||
                              remediationKit.channelDrafts[0]
                            void copyKitText(
                              kitTab === 'faq'
                                ? remediationKit.faqMarkdown
                                : kitTab === 'schema'
                                  ? remediationKit.jsonLdScript
                                  : kitTab === 'drafts'
                                    ? activeDraft.body
                                    : remediationKit.channelPlanMarkdown,
                              kitTab === 'faq'
                                ? 'FAQ 文案框架'
                                : kitTab === 'schema'
                                  ? 'JSON-LD Schema 代码'
                                  : kitTab === 'drafts'
                                    ? activeDraft.channelName
                                    : '分平台发稿与 30 天验证方案',
                            )
                          }}
                        >
                          <Copy size={14} />
                          复制当前内容
                        </Button>
                        <Button className="small primary" onClick={downloadKitHtml}>
                          <Download size={14} />
                          下载整改草稿 (.html)
                        </Button>
                      </div>
                    </div>

                    {kitTab === 'drafts' ? (
                      (() => {
                        const activeDraft =
                          remediationKit.channelDrafts.find((d) => d.channel === draftChannel) ||
                          remediationKit.channelDrafts[0]
                        const q = activeDraft.quality
                        return (
                          <div className="diag-draft-pack">
                            <div className="diag-draft-bar">
                              <div
                                className="diag-iter-entry-tabs"
                                role="tablist"
                                aria-label="切换发布渠道稿件"
                              >
                                {remediationKit.channelDrafts.map((d) => (
                                  <button
                                    key={d.channel}
                                    type="button"
                                    role="tab"
                                    aria-selected={draftChannel === d.channel}
                                    className={draftChannel === d.channel ? 'active' : ''}
                                    onClick={() => setDraftChannel(d.channel)}
                                  >
                                    {d.channel === 'wechat'
                                      ? '微信公众号（元宝）'
                                      : d.channel === 'zhihu'
                                        ? '知乎问答（千问/DS）'
                                        : '今日头条（豆包/百度）'}
                                  </button>
                                ))}
                              </div>
                              <div className="diag-draft-score">
                                <Tag
                                  tone={
                                    q.grade === '待人工审核'
                                      ? 'good'
                                      : q.grade === '建议微调'
                                        ? 'warn'
                                        : 'bad'
                                  }
                                >
                                  GEO 质检 {q.score} 分 · {q.grade}（{q.passed}/{q.total}）
                                </Tag>
                                <span className="diag-draft-target">{activeDraft.targetPlatforms}</span>
                              </div>
                            </div>
                            <div className="diag-draft-checks">
                              {q.checks.map((c) => (
                                <span
                                  key={c.key}
                                  className={`diag-draft-pill ${c.passed ? 'ok' : 'warn'}`}
                                  title={c.detail}
                                >
                                  {c.passed ? '✓' : '!'} {c.label}
                                </span>
                              ))}
                            </div>
                            <pre className="diag-kit-pre">{activeDraft.body}</pre>
                          </div>
                        )
                      })()
                    ) : (
                      <pre className="diag-kit-pre">
                        {kitTab === 'faq'
                          ? remediationKit.faqMarkdown
                          : kitTab === 'schema'
                            ? remediationKit.jsonLdScript
                            : remediationKit.channelPlanMarkdown}
                      </pre>
                    )}

                    <ol className="diag-kit-steps">
                      {remediationKit.checklist.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}

            {loopHealth && (
              <div className="diag-loop-card" aria-label="5步实战业务闭环体检">
                <div className="diag-loop-head">
                  <div>
                    <h4>
                      5 步实战闭环体检（已完成 {loopHealth.completed} / {loopHealth.total} 步 ·{' '}
                      {loopHealth.readinessPct}%）
                    </h4>
                    <p className="diag-attr-disclaimer">{loopHealth.disclaimer}</p>
                  </div>
                  {loopHealth.completed < loopHealth.total && (
                    <Button
                      className="small primary"
                      onClick={() => handleLoopAction(loopHealth.nextAction.targetPage)}
                    >
                      当前首要卡点：{loopHealth.nextAction.actionLabel}
                    </Button>
                  )}
                </div>
                <div className="diag-loop-bar" aria-hidden="true">
                  <span style={{ width: `${loopHealth.readinessPct}%` }} />
                </div>
                <div className="diag-loop-grid">
                  {loopHealth.stages.map((st) => (
                    <div key={st.key} className={`diag-loop-step ${st.done ? 'done' : 'todo'}`}>
                      <div className="diag-loop-step-top">
                        <strong>{st.title}</strong>
                        <Tag tone={st.done ? 'good' : 'warn'}>{st.done ? '已到位' : '待补齐'}</Tag>
                      </div>
                      <p>{st.statusText}</p>
                      {!st.done && (
                        <button
                          type="button"
                          className="diag-loop-link"
                          onClick={() => handleLoopAction(st.targetPage)}
                        >
                          {st.actionLabel} →
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.actionTimeline && data.actionTimeline.length > 0 && (
              <div className="diag-attr-timeline" aria-label="整改动作与复测归因时间轴">
                <div className="diag-attr-head">
                  <h4>整改动作 → 复测归因时间轴（{data.actionTimeline.length} 条记录）</h4>
                  <span className="diag-attr-disclaimer">
                    仅按时序对照官网自检、人工发布登记与同入口复测结果，多因素可能同时变化，不直接认定单一动作必然带来增长。
                  </span>
                </div>
                <ol className="diag-attr-list">
                  {data.actionTimeline.map((ev) => {
                    const kindLabel =
                      ev.kind === 'round' ? '检测轮次' : ev.kind === 'audit' ? '官网体检' : '发布登记'
                    return (
                      <li key={ev.id} className={`diag-attr-item tone-${ev.tone}`}>
                        <span className="diag-attr-dot" aria-hidden="true" />
                        <div className="diag-attr-body">
                          <div className="diag-attr-meta">
                            <Tag
                              tone={ev.kind === 'round' ? 'info' : ev.kind === 'audit' ? 'warn' : 'good'}
                            >
                              {kindLabel}
                            </Tag>
                            <strong>{ev.title}</strong>
                            <time className="diag-attr-time">{fmt(ev.timestamp)}</time>
                          </div>
                          <p className="diag-attr-summary">{ev.summary}</p>
                        </div>
                        {ev.rid && (
                          <Button
                            className="small"
                            onClick={() => props.onSelectRound(ev.rid!)}
                            disabled={props.selectedRid === ev.rid}
                          >
                            {props.selectedRid === ev.rid ? '当前轮次' : '查看本轮'}
                          </Button>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}
          </>
        )
      )}
    </section>
  )
}
