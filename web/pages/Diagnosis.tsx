import { useMemo, useState, type ComponentType, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  FileBarChart2,
  FileText,
  History,
  Layers,
  MessageSquareText,
  ScanSearch,
  Search,
  ShieldCheck,
  Sparkles,
  Waypoints,
} from 'lucide-react'
import { entries, type Platform } from '../../shared/coverage'
import type { TemplateKey } from '../../shared/industry-templates'
import {
  buildDiagnosisPreview,
  diagnosisIndustryOptions,
  diagnosisPlatformStatuses,
  generateDiagnosisTemplateCsv,
} from '../../shared/diagnosis'
import { fmt, request, useApp } from '../api'
import { Alert, Button, Tag } from '../components/UI'
import './diagnosis.css'

type DiagView = 'landing' | 'wizard' | 'records'

const platformIcons: Record<Platform, ComponentType<{ size?: number }>> = {
  doubao: MessageSquareText,
  qwen: Waypoints,
  yuanbao: Bot,
  deepseek: Cpu,
}

function triggerCsvDownload(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function Diagnosis() {
  const { state, session, ops, go, select, reload, notify, handle } = useApp()
  const [view, setView] = useState<DiagView>('landing')
  const [step, setStep] = useState<1 | 2 | 3>(1)

  const [brand, setBrand] = useState('')
  const [aliases, setAliases] = useState('')
  const [industry, setIndustry] = useState<TemplateKey>('general')
  const [region, setRegion] = useState('')
  const [website, setWebsite] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})

  const previewQuestions = useMemo(
    () => buildDiagnosisPreview({ brand: brand || '示例品牌', aliases, industry, region, website }),
    [brand, aliases, industry, region, website],
  )
  const naturalQuestions = useMemo(
    () => previewQuestions.filter((q) => q.kind === 'natural'),
    [previewQuestions],
  )
  const brandCheckQuestions = useMemo(
    () => previewQuestions.filter((q) => q.kind === 'brand_check'),
    [previewQuestions],
  )

  const isSelected = (id: string) => selectedIds[id] !== false
  const selectedQuestions = previewQuestions.filter((q) => isSelected(q.id))
  const selectedNaturalCount = naturalQuestions.filter((q) => isSelected(q.id)).length
  const selectedBrandCount = brandCheckQuestions.filter((q) => isSelected(q.id)).length

  function openWizard(e?: FormEvent) {
    if (e) e.preventDefault()
    const trimmed = brand.trim()
    if (!trimmed) {
      setError('请先输入品牌名称或公司名称')
      return
    }
    setError('')
    setSelectedIds({})
    setStep(1)
    setView('wizard')
  }

  function nextFromStep1() {
    if (!brand.trim()) {
      setError('请先填写品牌名称或公司名称')
      return
    }
    if (website.trim() && !/^https?:\/\/\S+$/i.test(website.trim())) {
      setError('官网地址请以 http:// 或 https:// 开头')
      return
    }
    setError('')
    setStep(2)
  }

  function nextFromStep2() {
    if (selectedNaturalCount === 0) {
      setError('请至少保留 1 条自然发现题用于评估真实可见度')
      return
    }
    setError('')
    setStep(3)
  }

  function handleDownloadTemplate() {
    const cleanBrand = brand.trim() || 'brand'
    const csv = generateDiagnosisTemplateCsv(cleanBrand, selectedQuestions)
    const filename = `GEO-diagnosis-${cleanBrand.replace(/[^\w\u4e00-\u9fa5-]/g, '_')}.csv`
    triggerCsvDownload(filename, csv)
    notify('已下载人工采样模板（UTF-8 CSV，可用 Excel 打开）')
  }

  async function handleCreateProject() {
    const cleanBrand = brand.trim()
    if (!cleanBrand) return
    setCreating(true)
    setError('')
    try {
      const industryLabel = diagnosisIndustryOptions.find((o) => o.key === industry)?.label || ''
      const created = await request<{ id: string }>('/projects', {
        name: cleanBrand,
        brand: cleanBrand,
        aliases: aliases.trim(),
        industry: industry === 'general' ? '' : industryLabel,
        region: region.trim(),
        website: website.trim(),
        target: 150,
      })
      await reload()
      notify('已创建企业档案，请先补齐证据并邀请客户签认问题清单')
      select({ pid: created.id, page: 'questions' })
    } catch (e) {
      handle(e)
    } finally {
      setCreating(false)
    }
  }

  const rounds = state?.rounds || []

  return (
    <div className="diag-page">
      <div className="diag-topbar">
        <div className="diag-brand-mark">
          <span className="diag-brand-badge" aria-hidden="true">
            <BarChart3 size={18} />
          </span>
          <span>基连互动 GEO</span>
          {session.demo && <Tag tone="demo">演示空间</Tag>}
        </div>
        <div className="diag-view-switch" role="tablist" aria-label="诊断入口视图">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'landing'}
            className={view === 'landing' ? 'active' : ''}
            onClick={() => {
              setError('')
              setView('landing')
            }}
          >
            <Sparkles size={14} />
            可见度诊断
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'records'}
            className={view === 'records' ? 'active' : ''}
            onClick={() => {
              setError('')
              setView('records')
            }}
          >
            <History size={14} />
            诊断记录
          </button>
          <button type="button" onClick={() => go('home')}>
            <FileBarChart2 size={14} />
            报告样例
          </button>
        </div>
      </div>

      {view === 'landing' && (
        <>
          <section className="diag-hero" aria-label="品牌 AI 可见度诊断入口">
            <span className="diag-hero-eyebrow">
              <ShieldCheck size={14} />
              按独立问题统计 · 可追溯证据 · 不编造总分
            </span>
            <h1 className="diag-hero-title">
              <span className="diag-hero-icon" aria-hidden="true">
                <ScanSearch size={26} />
              </span>
              品牌 AI 可见度诊断
            </h1>
            <form className="diag-search-form" onSubmit={openWizard}>
              <div className="diag-search-input-wrap">
                <Search aria-hidden="true" />
                <input
                  className="diag-search-input"
                  aria-label="品牌名称或公司名称"
                  placeholder="输入您的品牌名称或公司名称"
                  value={brand}
                  onChange={(e) => {
                    setBrand(e.target.value)
                    if (error) setError('')
                  }}
                  maxLength={100}
                />
              </div>
              <select
                className="diag-industry-select"
                aria-label="选择行业"
                value={industry}
                onChange={(e) => setIndustry(e.target.value as TemplateKey)}
              >
                {diagnosisIndustryOptions.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
              <button type="submit" className="diag-cta-btn">
                开始诊断
                <ArrowRight size={15} />
              </button>
            </form>
            {error && <Alert kind="bad">{error}</Alert>}
            <div className="diag-quick-links">
              <button type="button" className="diag-quick-link" onClick={() => setView('records')}>
                <History />
                诊断记录
              </button>
              <button type="button" className="diag-quick-link" onClick={() => go('home')}>
                <FileText />
                报告样例
              </button>
              <button type="button" className="diag-quick-link" onClick={() => go('cockpit')}>
                <BarChart3 />
                客户驾驶舱
              </button>
            </div>
          </section>

          <section className="diag-hub" aria-label="检测平台与接入状态">
            <svg className="diag-hub-lines" viewBox="0 0 720 42" fill="none" aria-hidden="true">
              <path
                d="M360 0 C360 22, 90 12, 90 42"
                stroke="#b8c4d4"
                strokeWidth="1.35"
                strokeDasharray="4 4"
              />
              <path
                d="M360 0 C360 22, 270 12, 270 42"
                stroke="#b8c4d4"
                strokeWidth="1.35"
                strokeDasharray="4 4"
              />
              <path
                d="M360 0 C360 22, 450 12, 450 42"
                stroke="#b8c4d4"
                strokeWidth="1.35"
                strokeDasharray="4 4"
              />
              <path
                d="M360 0 C360 22, 630 12, 630 42"
                stroke="#b8c4d4"
                strokeWidth="1.35"
                strokeDasharray="4 4"
              />
            </svg>
            <div className="diag-hub-pill">
              检测平台与 <b>接入状态</b>
            </div>
            <div className="diag-platform-grid">
              {diagnosisPlatformStatuses.map((platform) => {
                const Icon = platformIcons[platform.id]
                return (
                  <div className="diag-platform-card" key={platform.id} title={platform.detail}>
                    <span className={`diag-platform-icon ${platform.id}`} aria-hidden="true">
                      <Icon size={20} />
                    </span>
                    <div className="diag-platform-meta">
                      <strong>{platform.name}</strong>
                      <span className="diag-status-badge">{platform.statusLabel}</span>
                    </div>
                  </div>
                )
              })}
            </div>
            <p className="diag-hub-note">
              四个平台均已完成请求构造与离线解析测试，正式 API
              联调需客户授权、条款核对与预算确认。当前可零费用下载人工采样模板体验完整闭环。
            </p>
          </section>

          <section className="diag-why" aria-label="为什么要做 AI 可见度诊断">
            <span className="diag-why-eyebrow">为什么要做 AI 可见度诊断</span>
            <h2>客户不用搜索引擎，直接问 AI 工具</h2>
            <p className="diag-why-sub">
              过去，用户在搜索引擎里翻找
              <br />
              现在，用户直接看 AI 给出的回答
            </p>
            <div className="diag-value-grid">
              <div className="diag-value-card">
                <span className="diag-value-icon" aria-hidden="true">
                  <Layers size={18} />
                </span>
                <h3>按独立问题统计</h3>
                <p>跨平台只按独立问题去重计数，不因重复提问、发文章或历史提及虚增覆盖率。</p>
              </div>
              <div className="diag-value-card">
                <span className="diag-value-icon" aria-hidden="true">
                  <ScanSearch size={18} />
                </span>
                <h3>搜到 / 未搜到 / 待核实</h3>
                <p>明确区分有效回答与调用失败，空白或异常采样归为待核实，不误判为品牌缺席。</p>
              </div>
              <div className="diag-value-card">
                <span className="diag-value-icon" aria-hidden="true">
                  <CheckCircle2 size={18} />
                </span>
                <h3>每条结论可追溯证据</h3>
                <p>自然发现题与品牌自查题严格分离，每个数字都可回查原问、平台、时间与回答正文。</p>
              </div>
            </div>
          </section>
        </>
      )}

      {view === 'wizard' && (
        <section className="diag-panel" aria-label="三步诊断向导">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <h2>品牌诊断向导：{brand || '未命名品牌'}</h2>
              <small>先核实品牌与题单，再选择采样方式。未获授权前不会调用付费接口。</small>
            </div>
            <Button className="small" onClick={() => setView('landing')}>
              <ArrowLeft />
              返回入口
            </Button>
          </div>

          <div className="diag-stepper" role="list" aria-label="向导步骤">
            <div className={`diag-step ${step === 1 ? 'active' : step > 1 ? 'done' : ''}`} role="listitem">
              <span className="diag-step-num">1</span>
              <span>确认品牌信息</span>
            </div>
            <div className={`diag-step ${step === 2 ? 'active' : step > 2 ? 'done' : ''}`} role="listitem">
              <span className="diag-step-num">2</span>
              <span>待验证问题预览</span>
            </div>
            <div className={`diag-step ${step === 3 ? 'active' : ''}`} role="listitem">
              <span className="diag-step-num">3</span>
              <span>选择检测方式</span>
            </div>
          </div>

          {error && <Alert kind="bad">{error}</Alert>}

          {step === 1 && (
            <div className="stack">
              <div className="grid2">
                <label className="field">
                  <span>品牌名称或公司名称</span>
                  <input
                    name="diag-brand"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="例如：青岚数字科技"
                    required
                    maxLength={100}
                  />
                </label>
                <label className="field">
                  <span>确认别名（可选）</span>
                  <input
                    name="diag-aliases"
                    value={aliases}
                    onChange={(e) => setAliases(e.target.value)}
                    placeholder="用中文逗号分隔"
                    maxLength={200}
                  />
                </label>
                <label className="field">
                  <span>所属行业模板</span>
                  <select value={industry} onChange={(e) => setIndustry(e.target.value as TemplateKey)}>
                    {diagnosisIndustryOptions.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>适用地区（可选）</span>
                  <input
                    name="diag-region"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="例如：上海 / 华东"
                    maxLength={50}
                  />
                </label>
              </div>
              <label className="field">
                <span>企业官网（可选）</span>
                <input
                  name="diag-website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://"
                  type="url"
                  maxLength={200}
                />
              </label>
              {session.demo && (
                <Alert kind="info">
                  当前为演示空间，请只输入虚构品牌名称进行体验，勿录入真实客户资料。
                </Alert>
              )}
              <div className="diag-wizard-footer">
                <small>点击下一步生成“自然发现”与“品牌自查”分离的待验证题单。</small>
                <Button className="primary" onClick={nextFromStep1}>
                  下一步：预览问题清单
                  <ArrowRight />
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="stack">
              <Alert kind="info">
                以下问题仅作诊断草稿。按规则，客户签认并冻结题库后，才正式计入覆盖统计。带品牌名的提问单列为自查，不计入自然发现分母。
              </Alert>

              <div className="diag-q-group">
                <div className="diag-q-group-head">
                  <h3>自然发现题（计入发现分母）</h3>
                  <Tag tone="ok">
                    已选 {selectedNaturalCount} / {naturalQuestions.length} 题
                  </Tag>
                </div>
                <div className="diag-q-list">
                  {naturalQuestions.map((q) => (
                    <label key={q.id} className="diag-q-item">
                      <input
                        type="checkbox"
                        checked={isSelected(q.id)}
                        onChange={(e) => setSelectedIds((prev) => ({ ...prev, [q.id]: e.target.checked }))}
                      />
                      <div className="diag-q-body">
                        <strong>{q.prompt}</strong>
                        <div className="diag-q-meta">
                          <span>{q.id}</span>
                          <span>阶段：{q.phase}</span>
                          <span>{q.note}</span>
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="diag-q-group">
                <div className="diag-q-group-head">
                  <h3>品牌自查题（不计入自然发现覆盖）</h3>
                  <Tag tone="warn">
                    已选 {selectedBrandCount} / {brandCheckQuestions.length} 题
                  </Tag>
                </div>
                <div className="diag-q-list">
                  {brandCheckQuestions.map((q) => (
                    <label key={q.id} className="diag-q-item brand-check">
                      <input
                        type="checkbox"
                        checked={isSelected(q.id)}
                        onChange={(e) => setSelectedIds((prev) => ({ ...prev, [q.id]: e.target.checked }))}
                      />
                      <div className="diag-q-body">
                        <strong>{q.prompt}</strong>
                        <div className="diag-q-meta">
                          <span>{q.id}</span>
                          <span>{q.phase}</span>
                          <span>{q.note}</span>
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="diag-wizard-footer">
                <Button onClick={() => setStep(1)}>
                  <ArrowLeft />
                  上一步
                </Button>
                <Button className="primary" onClick={nextFromStep2}>
                  下一步：选择检测方式
                  <ArrowRight />
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="stack">
              <div className="diag-method-grid">
                <div className="diag-method-card recommended">
                  <div className="diag-method-head">
                    <h3>人工采样模板</h3>
                    <Tag tone="ok">推荐 · ¥0</Tag>
                  </div>
                  <p>
                    下载包含已选 <b>{selectedQuestions.length}</b> 题（自然发现 {selectedNaturalCount}{' '}
                    题、品牌自查 {selectedBrandCount} 题）的标准 CSV
                    模板，按四个平台新会话手工记录，不产生任何接口费用。
                  </p>
                  <div className="actions">
                    <Button className="primary" onClick={handleDownloadTemplate}>
                      <Download />
                      下载采样模板 (CSV)
                    </Button>
                    <Button onClick={() => go('monitor')}>进入检测中心</Button>
                  </div>
                </div>

                <div className="diag-method-card disabled">
                  <div className="diag-method-head">
                    <h3>官方 API 自动检测</h3>
                    <Tag tone="warn">未授权 · 不可用</Tag>
                  </div>
                  <p>
                    豆包、千问、元宝、DeepSeek 当前均处于<b>待联调</b>
                    状态。正式启用前须完成授权、数据留存条款确认及月度费用上限审批。
                  </p>
                  <div className="actions">
                    <Button disabled>暂未开通付费调用</Button>
                  </div>
                </div>
              </div>

              {ops && (
                <Alert kind="info">
                  如需把「{brand.trim()}」正式建档并进入词库签认流程，可直接点击下方「创建企业并进入词库」。
                </Alert>
              )}

              <div className="diag-wizard-footer">
                <Button onClick={() => setStep(2)}>
                  <ArrowLeft />
                  上一步
                </Button>
                <div className="actions">
                  <Button onClick={() => setView('records')}>查看诊断记录</Button>
                  {ops && (
                    <Button disabled={creating} onClick={() => void handleCreateProject()}>
                      {creating ? '正在创建…' : '创建企业并进入词库'}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {view === 'records' && (
        <section className="diag-panel" aria-label="诊断记录">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <h2>诊断记录</h2>
              <small>按企业隔离展示历史轮次与报告入口；仅显示当前账号有权访问的企业。</small>
            </div>
            <div className="actions">
              <Button className="small" onClick={() => setView('landing')}>
                <ArrowLeft />
                返回诊断入口
              </Button>
              <Button className="small primary" onClick={() => go('reports')}>
                <FileBarChart2 />
                客户交付中心
              </Button>
            </div>
          </div>

          <div className="diag-records-list">
            <h3 style={{ fontSize: 13, color: '#64748b' }}>
              当前企业：{state?.project.name || '未选择'}（历史轮次）
            </h3>
            {rounds.length === 0 ? (
              <Alert kind="info">
                当前企业暂无冻结检测轮次。可先在诊断入口生成采样模板，或前往报告样例查看演示数据。
              </Alert>
            ) : (
              rounds.map((round) => (
                <div key={round.id} className="diag-record-row">
                  <div className="diag-record-info">
                    <strong>{round.label}</strong>
                    <div className="diag-q-meta">
                      <span>入口：{entries[round.entry]}</span>
                      <span>状态：{round.sealed ? '已封存' : '进行中'}</span>
                      <span>创建：{fmt(round.created)}</span>
                    </div>
                  </div>
                  <Button
                    className="small"
                    onClick={() =>
                      select({ pid: state.project.id, entry: round.entry, round: round.id, page: 'home' })
                    }
                  >
                    查看本轮结果
                    <ArrowRight />
                  </Button>
                </div>
              ))
            )}
          </div>

          {session.projects.length > 1 && (
            <div className="diag-records-list">
              <h3 style={{ fontSize: 13, color: '#64748b' }}>切换到其他可访问企业</h3>
              {session.projects.map((p) => (
                <div key={p.id} className="diag-record-row">
                  <div className="diag-record-info">
                    <strong>{p.name}</strong>
                    <div className="diag-q-meta">
                      <span>目标词条：{p.target} 题</span>
                    </div>
                  </div>
                  <Button className="small" onClick={() => select({ pid: p.id, page: 'home' })}>
                    打开报告概览
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
