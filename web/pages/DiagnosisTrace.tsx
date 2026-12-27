import { useEffect, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  ExternalLink,
  Globe,
  Link2,
  PlusCircle,
  SearchCheck,
  ShieldCheck,
} from 'lucide-react'
import type {
  CompetitorBenchmarks,
  DiagnosisTrace as TraceData,
  TraceQuestionRow,
} from '../../server/services/diagnosis-hub'
import { entries, platforms, platformNames, results, verdicts, type Cell } from '../../shared/coverage'
import { monitoringFrequencies, type MonitoringFrequency } from '../../shared/diagnosis'
import { fmt, request, useApp } from '../api'
import { Alert, Button, Tag } from '../components/UI'
import { DiagnosisIterationPanel } from './DiagnosisIteration'

type FilterMode = 'all' | 'gaps' | 'official'

export function DiagnosisTraceView(props: { mode: 'trace' | 'knowledge'; onSwitchTools?: () => void }) {
  const { state, ops, canReview, go, act, notify, handle } = useApp()
  const rounds = state?.rounds || []
  const [selectedRid, setRid] = useState<string>(rounds[0]?.id || '')
  const selectedRound = rounds.find((r) => r.id === selectedRid) ?? rounds[0]
  const rid = selectedRound?.id || ''
  const [loadedTrace, setTrace] = useState<TraceData | null>(null)
  const [loadedBenchmarks, setBenchmarks] = useState<CompetitorBenchmarks | null>(null)
  const trace = loadedTrace?.rid === rid ? loadedTrace : null
  const benchmarks = (ops || canReview) && loadedBenchmarks?.rid === rid ? loadedBenchmarks : null
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [filter, setFilter] = useState<FilterMode>('all')
  const [addingQid, setAddingQid] = useState<string>('')
  const [addedQids, setAddedQids] = useState<Record<string, boolean>>({})

  const currentSchedule = state?.diagnosisSchedule
  const [freq, setFreq] = useState<MonitoringFrequency>(currentSchedule?.frequency || 'manual')
  const [freqNote, setFreqNote] = useState<string>(currentSchedule?.note || '')
  const [savingFreq, setSavingFreq] = useState(false)

  useEffect(() => {
    if (currentSchedule) {
      setFreq(currentSchedule.frequency)
      setFreqNote(currentSchedule.note)
    }
  }, [currentSchedule?.frequency, currentSchedule?.note])

  useEffect(() => {
    setTrace(null)
    setBenchmarks(null)
    setLoadError('')
    if (!state?.project.id || !rid) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    request<TraceData>(`/projects/${state.project.id}/diagnosis-trace/${rid}`)
      .then((data) => {
        if (!cancelled) setTrace(data)
      })
      .catch((e) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : '加载逐题溯源失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    if (ops || canReview) {
      request<CompetitorBenchmarks>(`/projects/${state.project.id}/competitor-benchmarks/${rid}`)
        .then((data) => {
          if (!cancelled) setBenchmarks(data)
        })
        .catch(() => {
          if (!cancelled) setBenchmarks(null)
        })
    }
    return () => {
      cancelled = true
    }
  }, [state?.project.id, rid, ops, canReview])

  async function handleSaveFrequency() {
    setSavingFreq(true)
    try {
      await act('保存监测频率', { frequency: freq, note: freqNote }, '已保存监测频率计划（不触发付费调用）')
    } catch (e) {
      handle(e)
    } finally {
      setSavingFreq(false)
    }
  }

  async function handlePromoteToWordbank(row: TraceQuestionRow) {
    setAddingQid(row.qid)
    try {
      await act(
        '添加候选',
        {
          text: row.text,
          topic: row.topic || '诊断缺口',
          kind: row.kind === '选购题' ? '选购题' : '知识题',
          intent: `由诊断轮次 ${trace?.label || ''} 缺口定位转入候选，待人工确认签认`,
        },
        `已将 ${row.qid} 写入词库候选，请前往词库确认签认`,
      )
      setAddedQids((prev) => ({ ...prev, [row.qid]: true }))
    } catch (e) {
      handle(e)
    } finally {
      setAddingQid('')
    }
  }

  const filteredQuestions = (trace?.questions || []).filter((q) => {
    if (filter === 'gaps') return q.result === 'NOT_FOUND' || q.result === 'PENDING'
    if (filter === 'official') return q.officialCited
    return true
  })

  if (props.mode === 'knowledge') {
    const facts = state?.facts || []
    const now = Date.now()
    const publicIds = new Set((state?.validFacts || []).filter((f) => f.expires > now).map((f) => f.id))
    const materials = state?.materials || []
    const materialById = new Map(materials.map((m) => [m.id, m]))
    const refs = trace?.highCitationRefs || []
    function factStatus(fact: (typeof facts)[number]) {
      if (publicIds.has(fact.id)) return '已审核 · 可公开'
      if (facts.some((f) => f.label === fact.label && f.version > fact.version)) return '已被新版替代'
      if (fact.expires <= now) return '已过期'
      return fact.reviewed ? '已审核 · 内部' : '待审核'
    }

    return (
      <section className="diag-panel" aria-label="品牌知识库与高引用参考">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <h2>品牌知识库与高引用参考</h2>
            <small>核对当前企业的事实版本、有效期，以及本轮 AI 回答引用的公开链接。</small>
          </div>
          <div className="actions">
            <Button className="small" onClick={() => go('research')}>
              <BookOpen size={14} />
              前往调研中心
            </Button>
            <Button className="small primary" onClick={() => go('production')}>
              进入内容生产
              <ArrowRight size={14} />
            </Button>
          </div>
        </div>

        <div className="diag-subblock">
          <div className="diag-q-group-head">
            <h3>
              <ShieldCheck size={16} style={{ color: '#2563eb' }} />
              品牌知识库（调研中心事实汇总）
            </h3>
            <Tag tone="ok">
              可公开已审 {publicIds.size} / 共 {facts.length} 条 · 材料 {materials.length} 份
            </Tag>
          </div>
          {facts.length === 0 ? (
            <Alert kind="info">
              当前企业尚未录入品牌事实。可前往「调研中心」补充产品能力、案例与适用边界，供 GEO
              写作逐句锚定。
            </Alert>
          ) : (
            <div className="diag-kb-list">
              {facts.slice(0, 12).map((fact) => {
                const mat = materialById.get(fact.material)
                return (
                  <div key={fact.id} className="diag-kb-card">
                    <div className="diag-kb-top">
                      <Tag tone={publicIds.has(fact.id) ? 'ok' : 'warn'}>{factStatus(fact)}</Tag>
                      <span className="diag-kb-id">
                        {fact.id} · v{fact.version}
                      </span>
                    </div>
                    <p className="diag-kb-claim">{fact.content}</p>
                    <div className="diag-q-meta">
                      <span>标签：{fact.label || '通用事实'}</span>
                      <span>有效期至 {fmt(fact.expires)}</span>
                      <span>来源：{mat?.category || '企业资料'}</span>
                      <span>授权：{mat?.permission || '见原资料'}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="diag-subblock">
          <div className="diag-q-group-head">
            <h3>
              <Link2 size={16} style={{ color: '#2563eb' }} />
              高引用公开参考文章（仅列链接与题号，不全文复制）
            </h3>
            {rounds.length > 0 && (
              <select
                className="diag-round-select"
                aria-label="选择高引用参考轮次"
                value={rid}
                onChange={(e) => setRid(e.target.value)}
              >
                {rounds.map((r) => (
                  <option key={r.id} value={r.id}>
                    第 {r.no} 轮 · {r.label}（{entries[r.entry]}）
                  </option>
                ))}
              </select>
            )}
          </div>
          {loadError && <Alert kind="bad">{loadError}</Alert>}
          {!loading && refs.length === 0 ? (
            <Alert kind="info">
              当前轮次暂无已授权可读的公开引用链接。完成证据录入与授权核对后，此处会自动汇总高频引用来源。
            </Alert>
          ) : (
            <div className="diag-ref-list">
              {refs.map((ref) => (
                <div key={ref.url} className="diag-ref-row">
                  <div className="diag-ref-main">
                    <div className="diag-ref-host">
                      <Globe size={14} aria-hidden="true" />
                      <strong>{ref.host}</strong>
                      <Tag tone="ok">被 {ref.questionCount} 题引用</Tag>
                    </div>
                    <a href={ref.url} target="_blank" rel="noreferrer noopener" className="diag-ref-url">
                      {ref.url}
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                    <div className="diag-q-meta">
                      <span>关联题号：{ref.qids.join('、')}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    )
  }

  const oc = trace?.officialCitation
  const ocText =
    !oc || oc.status === 'no_website' ? '未配官网' : oc.status === 'pending' ? '待核' : `${oc.rate}%`

  return (
    <section className="diag-panel" aria-label="逐题溯源与官网引用率">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2>逐题溯源与未被提及定位</h2>
          <small>
            按独立问题查看四平台三态、回答摘录、引用来源与同题竞品；官网引用率与品牌提及率分开计算。
          </small>
        </div>
        <div className="actions">
          {rounds.length > 0 && (
            <select
              className="diag-round-select"
              aria-label="选择溯源轮次"
              value={rid}
              onChange={(e) => setRid(e.target.value)}
            >
              {rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  第 {r.no} 轮 · {r.label}（{entries[r.entry]} · {r.scope === 'explore' ? '探索 · ' : ''}
                  {r.sealed ? '已封存' : '进行中'}）
                </option>
              ))}
            </select>
          )}
          <Button className="small" onClick={() => go('competition')}>
            竞品分析
          </Button>
          <Button className="small primary" onClick={() => go('wordbank')}>
            前往词库
            <ArrowRight size={14} />
          </Button>
        </div>
      </div>

      {rounds.length > 0 && (
        <DiagnosisIterationPanel
          key={state.project.id + ':' + selectedRound?.entry}
          selectedRid={rid}
          selectedEntry={selectedRound?.entry}
          onSelectRound={setRid}
          onSwitchTools={props.onSwitchTools}
          citedDomains={trace?.citedDomains}
        />
      )}

      {rounds.length === 0 ? (
        <Alert kind="info">
          当前企业暂无检测轮次。请先在「可见度诊断」下载人工采样模板，或在「检测中心」建立首轮采样。
        </Alert>
      ) : (
        <>
          {loadError && <Alert kind="bad">{loadError}</Alert>}

          {trace && (
            <div className="diag-trace-kpis">
              <div className="diag-trace-kpi">
                <small>{selectedRound?.scope === 'explore' ? '探索样本已搜到' : '自然发现已搜到'}</small>
                <strong>
                  {trace.foundCount} / {trace.questions.length}
                </strong>
                <span>独立问题口径（同题多平台命中仍计 1 题）</span>
              </div>
              <div className="diag-trace-kpi highlight">
                <small>官网引用率（独立指标）</small>
                <strong>{ocText}</strong>
                <span>
                  {oc?.status === 'ready'
                    ? `${oc.citedQuestions} / ${oc.effectiveQuestions} 题在可分析回答中引用了 ${oc.host}。另有 ${oc.pendingQuestions} 题无可分析副本，已排除。`
                    : oc?.status === 'no_website'
                      ? '本轮冻结时未配置有效官网，请在下轮前补充档案。'
                      : '暂无可分析的有效回答，请核对采样、引用分析授权和留存期限。'}
                </span>
                {oc?.status === 'ready' && oc.partialUncitedQuestions > 0 && (
                  <span>分母中有 {oc.partialUncitedQuestions} 题尚未观察到官网链接，部分平台仍待核。</span>
                )}
              </div>
              <div className="diag-trace-kpi">
                <small>四平台均未搜到</small>
                <strong>{trace.unmentionedCount} 题</strong>
                <span>可优先转入词库候选并准备补证材料</span>
              </div>
              <div className="diag-trace-kpi">
                <small>待核实题数</small>
                <strong>{trace.pendingCount} 题</strong>
                <span>存在空白或无效采样，不误判为品牌缺席</span>
              </div>
            </div>
          )}

          {benchmarks && (
            <div className="diag-schedule-box" aria-label="竞品深度对比与品牌口碑倾向">
              <div className="diag-q-group-head">
                <h3 style={{ fontSize: 14, margin: 0 }}>竞品深度对比与品牌口碑倾向（仅限授权可读副本）</h3>
                <Tag tone="ok">推荐顺位 + 确定性口碑规则</Tag>
              </div>
              <div className="diag-bench-grid">
                {[benchmarks.own, ...benchmarks.competitors].map((entity) => (
                  <div key={entity.name} className={`diag-bench-card ${entity.isOwn ? 'own' : ''}`}>
                    <div className="diag-kb-top">
                      <strong>{entity.name}</strong>
                      <Tag tone={entity.isOwn ? 'ok' : 'warn'}>{entity.isOwn ? '本品牌' : '同题竞品'}</Tag>
                    </div>
                    <div className="diag-bench-metrics">
                      <span>提及题数：{entity.questions}</span>
                      <span>首推格数：{entity.firstRecommend}</span>
                      <span>被推荐格：{entity.recommended}</span>
                      <span>
                        所在回答整体语气：正向 {entity.positive} / 中立 {entity.neutral} / 风险{' '}
                        {entity.risk}
                      </span>
                    </div>
                    {entity.topDomains.length > 0 && (
                      <div className="diag-q-meta">
                        <span>
                          高频来源：
                          {entity.topDomains
                            .slice(0, 3)
                            .map((d) => `${d.host}(${d.count})`)
                            .join('、')}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 监测频率计划配置 */}
          <div className="diag-schedule-box">
            <div className="diag-schedule-head">
              <div>
                <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                  <CalendarClock size={16} style={{ color: '#2563eb' }} />
                  监测频率计划（仅存计划，不触发付费调用）
                </h3>
                <small>
                  豆包 / 千问 / 元宝 / DeepSeek 当前均为<b>待联调</b>
                  状态，此配置仅用于排期留档与人工复测提醒。
                  {currentSchedule?.updated ? ` 最近更新：${fmt(currentSchedule.updated, true)}` : ''}
                </small>
              </div>
            </div>
            <div className="diag-schedule-controls">
              <select
                aria-label="选择监测频率计划"
                value={freq}
                disabled={!ops}
                onChange={(e) => setFreq(e.target.value as MonitoringFrequency)}
              >
                {monitoringFrequencies.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
              <input
                aria-label="监测计划备注"
                placeholder="可选：填写复测责任人或对齐节点（最多 200 字）"
                value={freqNote}
                disabled={!ops}
                maxLength={200}
                onChange={(e) => setFreqNote(e.target.value)}
              />
              {ops ? (
                <Button
                  className="small primary"
                  disabled={savingFreq}
                  onClick={() => void handleSaveFrequency()}
                >
                  {savingFreq ? '保存中…' : '保存监测计划'}
                </Button>
              ) : (
                <Tag tone="warn">仅运营角色可修改</Tag>
              )}
            </div>
          </div>

          <div className="diag-trace-toolbar">
            <div className="diag-filter-pills" role="group" aria-label="筛选题目">
              <button
                type="button"
                className={filter === 'all' ? 'active' : ''}
                onClick={() => setFilter('all')}
              >
                全部题目 ({trace?.questions.length || 0})
              </button>
              <button
                type="button"
                className={filter === 'gaps' ? 'active' : ''}
                onClick={() => setFilter('gaps')}
              >
                未提及 / 待核 ({(trace?.unmentionedCount || 0) + (trace?.pendingCount || 0)})
              </button>
              <button
                type="button"
                className={filter === 'official' ? 'active' : ''}
                onClick={() => setFilter('official')}
              >
                官网已引用 ({trace?.officialCitation.citedQuestions || 0})
              </button>
            </div>
            <small>
              <SearchCheck size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              回答摘录与引用链接仅展示已通过正式授权与冻结规则交集的脱敏副本。
            </small>
          </div>

          {loading ? (
            <Alert kind="info">正在读取本轮逐题溯源与引用数据…</Alert>
          ) : filteredQuestions.length === 0 ? (
            <Alert kind="info">当前筛选条件下暂无题目。</Alert>
          ) : (
            <div className="diag-trace-list">
              {filteredQuestions.map((q) => (
                <article key={q.qid} className={`diag-trace-card ${q.result}`}>
                  <div className="diag-trace-card-head">
                    <div>
                      <div className="diag-trace-badges">
                        <span className="diag-kb-id">{q.qid}</span>
                        <Tag tone={q.result === 'FOUND' ? 'ok' : q.result === 'NOT_FOUND' ? 'bad' : 'warn'}>
                          {results[q.result]}
                        </Tag>
                        {q.officialCited && <Tag tone="ok">官网已引用</Tag>}
                        {q.competitors.length > 0 && (
                          <Tag tone="warn">同题竞品：{q.competitors.join('、')}</Tag>
                        )}
                      </div>
                      <h3 className="diag-trace-qtext">{q.text}</h3>
                      <div className="diag-q-meta">
                        <span>主题：{q.topic}</span>
                        <span>类型：{q.kind}</span>
                        <span>有效采样：{q.valid}/4</span>
                        <span>可分析引用：{q.details.length}/4</span>
                      </div>
                    </div>
                    {(q.result === 'NOT_FOUND' || q.result === 'PENDING') && ops && (
                      <Button
                        className="small"
                        disabled={addingQid === q.qid || addedQids[q.qid]}
                        onClick={() => void handlePromoteToWordbank(q)}
                      >
                        <PlusCircle size={14} />
                        {addedQids[q.qid]
                          ? '已入词库候选'
                          : addingQid === q.qid
                            ? '写入中…'
                            : '加入词库候选'}
                      </Button>
                    )}
                  </div>

                  <div className="diag-trace-cells">
                    {platforms.map((p) => {
                      const cell: Cell = q.cells[p] ?? 'UNKNOWN'
                      return (
                        <span key={p} className={`diag-cell-chip ${cell}`}>
                          {platformNames[p]}：{verdicts[cell]}
                        </span>
                      )
                    })}
                  </div>

                  {q.details.length > 0 && (
                    <div className="diag-trace-details">
                      {q.details.map((d) => (
                        <div key={d.platform} className="diag-trace-detail-item">
                          <div className="diag-trace-detail-head">
                            <strong>{platformNames[d.platform]} 回答摘录</strong>
                            {d.officialCited && <Tag tone="ok">含官网链接</Tag>}
                          </div>
                          <p>{d.excerpt || '（无正文摘录）'}</p>
                          {d.citations.length > 0 && (
                            <div className="diag-trace-links">
                              <span>引用来源：</span>
                              {d.citations.map((url) => (
                                <a
                                  key={url}
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  onClick={(e) => {
                                    if (!/^https?:\/\//i.test(url)) {
                                      e.preventDefault()
                                      notify('无效外部链接')
                                    }
                                  }}
                                >
                                  {url}
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}
