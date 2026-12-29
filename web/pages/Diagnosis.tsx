import { useMemo, useState, type ComponentType, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  ClipboardCopy,
  Cpu,
  Download,
  FileBarChart2,
  FileText,
  FlaskConical,
  History,
  Layers,
  MessageSquareText,
  Plus,
  ScanSearch,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Waypoints,
} from 'lucide-react'
import {
  entries,
  platforms,
  platformNames,
  verdicts,
  type Cell,
  type Cells,
  type Platform,
} from '../../shared/coverage'
import type { TemplateKey } from '../../shared/industry-templates'
import {
  auditCustomPrompt,
  buildDiagnosisBrief,
  buildDiagnosisPreview,
  diagnosisIndustryOptions,
  diagnosisPlatformStatuses,
  extendedAiPlatforms,
  evaluateCoverageLab,
  generateDiagnosisTemplateCsv,
  nextCellState,
  type DiagnosisCandidateQuestion,
} from '../../shared/diagnosis'
import { buildExecutiveBriefHtml } from '../../shared/geo-remediation'
import { fmt, useApp, useProjectCreator } from '../api'
import { Alert, Button, Tag } from '../components/UI'
import { DiagnosisLandingExtras } from './DiagnosisLandingExtras'
import { DiagnosisOpsTools } from './DiagnosisOpsTools'
import { DiagnosisTiersView } from './DiagnosisTiers'
import { DiagnosisTraceView } from './DiagnosisTrace'
import './diagnosis.css'

type DiagView = 'landing' | 'wizard' | 'trace' | 'tools' | 'knowledge' | 'tiers' | 'records'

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
  const { state, session, ops, canCreateProject, go, select, reload, notify, handle, ready } = useApp()
  const [view, setView] = useState<DiagView>('landing')
  const [step, setStep] = useState<1 | 2 | 3>(1)

  const [brand, setBrand] = useState('')
  const [aliases, setAliases] = useState('')
  const [industry, setIndustry] = useState<TemplateKey>('general')
  const [region, setRegion] = useState('')
  const [website, setWebsite] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const create = useProjectCreator()

  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({})
  const [customQuestions, setCustomQuestions] = useState<DiagnosisCandidateQuestion[]>([])
  const [customPrompt, setCustomPrompt] = useState('')

  // 创新模块 1：口径实验室状态（复用 shared/coverage.ts 的真实 resultOf）
  const [labCells, setLabCells] = useState<Cells>({
    doubao: 'HIT',
    qwen: 'MISS',
    yuanbao: 'UNKNOWN',
    deepseek: 'MISS',
  })
  const labResult = useMemo(() => evaluateCoverageLab(labCells), [labCells])

  const baseQuestions = useMemo(
    () => buildDiagnosisPreview({ brand: brand || '示例品牌', aliases, industry, region, website }),
    [brand, aliases, industry, region, website],
  )
  const allQuestions = useMemo(
    () => [...baseQuestions, ...customQuestions],
    [baseQuestions, customQuestions],
  )
  const naturalQuestions = useMemo(() => allQuestions.filter((q) => q.kind === 'natural'), [allQuestions])
  const brandCheckQuestions = useMemo(
    () => allQuestions.filter((q) => q.kind === 'brand_check'),
    [allQuestions],
  )

  const promptAudit = useMemo(() => {
    if (!customPrompt.trim()) return null
    return auditCustomPrompt({
      prompt: customPrompt,
      brand: brand.trim() || '示例品牌',
      aliases,
      website,
      existing: allQuestions,
    })
  }, [customPrompt, brand, aliases, website, allQuestions])

  const isSelected = (id: string) => selectedIds[id] !== false
  const selectedQuestions = allQuestions.filter((q) => isSelected(q.id))
  const selectedNaturalCount = naturalQuestions.filter((q) => isSelected(q.id)).length
  const selectedBrandCount = brandCheckQuestions.filter((q) => isSelected(q.id)).length

  const briefText = useMemo(
    () =>
      buildDiagnosisBrief({
        brand: brand.trim() || '示例品牌',
        aliases,
        industry,
        region,
        website,
        selectedQuestions,
        totalNatural: naturalQuestions.length,
        totalBrandCheck: brandCheckQuestions.length,
      }),
    [
      brand,
      aliases,
      industry,
      region,
      website,
      selectedQuestions,
      naturalQuestions.length,
      brandCheckQuestions.length,
    ],
  )

  function openWizard(e?: FormEvent) {
    if (e) e.preventDefault()
    const trimmed = brand.trim()
    if (!trimmed) {
      setError('请先输入品牌名称或公司名称')
      return
    }
    setError('')
    setSelectedIds({})
    setCustomQuestions([])
    setCustomPrompt('')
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

  function handleAddCustomQuestion() {
    const text = customPrompt.trim()
    if (!text || !promptAudit) return
    if (promptAudit.status === 'duplicate') {
      notify(`已拦截：${promptAudit.label}`)
      return
    }
    const isBrand = promptAudit.kind === 'brand_check'
    const nextIndex = customQuestions.length + 1
    const q: DiagnosisCandidateQuestion = {
      id: `${isBrand ? 'BC' : 'DC'}-${String(nextIndex).padStart(2, '0')}`,
      kind: promptAudit.kind,
      phase: isBrand ? '品牌核查' : '自定义场景',
      prompt: text,
      counted: !isBrand,
      note: isBrand ? '体检识别为品牌定向词，已自动隔离至自查' : '自定义问句，待客户签认后计入发现分母',
      demand: isBrand ? '品牌主动核查需求' : '客户补充的真实问法',
      material: isBrand ? '官方简介与公开案例' : '对应场景的产品说明或公开可核验证据',
    }
    setCustomQuestions((prev) => [...prev, q])
    setCustomPrompt('')
    notify(isBrand ? '已自动归入「品牌自查题」，不污染发现分母' : '已加入「自然发现题」草稿')
  }

  function handleDownloadTemplate() {
    const cleanBrand = brand.trim() || 'brand'
    const csv = generateDiagnosisTemplateCsv(cleanBrand, selectedQuestions)
    const filename = `GEO-diagnosis-${cleanBrand.replace(/[^\w\u4e00-\u9fa5-]/g, '_')}.csv`
    triggerCsvDownload(filename, csv)
    notify('已下载人工采样模板（UTF-8 CSV，含补证建议列）')
  }

  async function handleCopyBrief() {
    try {
      await navigator.clipboard.writeText(briefText)
      notify('已复制一页纸诊断执行单（可直接粘贴到群聊或文档）')
    } catch {
      notify('当前浏览器限制自动复制，请手动选中文本框复制')
    }
  }

  function handleDownloadExecutiveBrief() {
    const cleanBrand = brand.trim() || '示例品牌'
    const industryLabel = diagnosisIndustryOptions.find((x) => x.key === industry)?.label || '通用模板'
    const html = buildExecutiveBriefHtml({
      brand: cleanBrand,
      industryLabel,
      region,
      website,
      selectedQuestions,
      naturalCount: selectedNaturalCount,
      brandCheckCount: selectedBrandCount,
    })
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `GEO-executive-brief-${cleanBrand.replace(/[^\w\u4e00-\u9fa5-]/g, '_')}.html`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 5000)
    notify('已导出可打印老板简报（浏览器打开点右上角即可另存 A4 PDF）')
  }

  async function handleCreateProject() {
    const cleanBrand = brand.trim()
    if (!cleanBrand || !canCreateProject) return
    setCreating(true)
    setError('')
    try {
      const industryLabel = diagnosisIndustryOptions.find((o) => o.key === industry)?.label || ''
      const created = await create({
        name: cleanBrand,
        brand: cleanBrand,
        aliases: aliases.trim(),
        industry: industry === 'general' ? '' : industryLabel,
        region: region.trim(),
        website: website.trim(),
        target: 150,
        candidates: selectedQuestions.map(({ prompt, phase }) => ({ prompt, phase })),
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

  const draftOnly = brand.trim().length > 0
  const rounds = draftOnly ? [] : state?.rounds || []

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
            aria-selected={view === 'landing' || view === 'wizard'}
            className={view === 'landing' || view === 'wizard' ? 'active' : ''}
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
            aria-selected={view === 'trace'}
            className={view === 'trace' ? 'active' : ''}
            onClick={() => {
              setError('')
              setView('trace')
            }}
          >
            <ScanSearch size={14} />
            逐题溯源
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'tools'}
            className={view === 'tools' ? 'active' : ''}
            onClick={() => {
              setError('')
              setView('tools')
            }}
          >
            <FlaskConical size={14} />
            提效与自检
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'knowledge'}
            className={view === 'knowledge' ? 'active' : ''}
            onClick={() => {
              setError('')
              setView('knowledge')
            }}
          >
            <Layers size={14} />
            知识库与参考
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'tiers'}
            className={view === 'tiers' ? 'active' : ''}
            onClick={() => {
              setError('')
              setView('tiers')
            }}
          >
            <FileBarChart2 size={14} />
            会员与支付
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
        </div>
      </div>

      {view === 'landing' && (
        <>
          <section className="diag-hero" aria-label="品牌 AI 可见度诊断入口">
            <span className="diag-hero-eyebrow">
              <ShieldCheck size={14} />
              {session.demo
                ? '问句防作弊体检 · 三态口径实验室 · 一页纸执行单'
                : '确认企业主体 · 预览检测问题 · 核对采样证据'}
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
                  disabled={!ready}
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
              <button type="submit" className="diag-cta-btn" disabled={!ready}>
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
                {session.demo ? '报告样例' : '当前项目概览'}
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
                  <div
                    className="diag-platform-card"
                    key={platform.id}
                    title={session.demo ? platform.detail : undefined}
                  >
                    <span className={`diag-platform-icon ${platform.id}`} aria-hidden="true">
                      <Icon size={20} />
                    </span>
                    <div className="diag-platform-meta">
                      <strong>{platform.name}</strong>
                      <span className="diag-status-badge">
                        {session.demo ? platform.statusLabel : state.queue.connections[platform.id].status}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
            <p className="diag-hub-note">
              平台状态以当前企业权限和服务端配置为准。正式联调需核实授权、证据与费用。下载采样计划不会调用模型。
            </p>
            {session.demo && (
              <div className="diag-ext-hub" aria-label="国内主流 AI 扩展观测生态">
                <div className="diag-ext-head">
                  <strong>国内主流 AI 扩展观测生态（6 项预留接入）</strong>
                  <span>暂不计入核心四平台验收分母 · 按信源偏好辅助内容分发</span>
                </div>
                <div className="diag-ext-grid">
                  {extendedAiPlatforms.map((ext) => (
                    <div className="diag-ext-card" key={ext.id}>
                      <div className="diag-ext-top">
                        <strong>{ext.name}</strong>
                        <span className="diag-ext-badge">{ext.statusLabel}</span>
                      </div>
                      <small>{ext.sourcePreference}</small>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 创新模块 1：口径实验室（真实调用 shared/coverage.ts） */}
          {session.demo && (
            <section className="diag-lab" aria-label="口径实验室">
              <div className="diag-lab-head">
                <div>
                  <h2>
                    <FlaskConical size={18} style={{ color: '#2563eb' }} />
                    口径实验室：点击切换平台结果，看真实判定差异
                  </h2>
                  <p>为什么我们不给模糊总分？这里直接调用平台底层三态真值表实时计算。</p>
                </div>
                <div className="diag-lab-presets">
                  <Button
                    className="small"
                    onClick={() =>
                      setLabCells({ doubao: 'HIT', qwen: 'HIT', yuanbao: 'HIT', deepseek: 'HIT' })
                    }
                  >
                    4 平台全命中
                  </Button>
                  <Button
                    className="small"
                    onClick={() =>
                      setLabCells({ doubao: 'MISS', qwen: 'MISS', yuanbao: 'UNKNOWN', deepseek: 'MISS' })
                    }
                  >
                    1 平台失败
                  </Button>
                  <Button
                    className="small"
                    onClick={() =>
                      setLabCells({ doubao: 'MISS', qwen: 'MISS', yuanbao: 'MISS', deepseek: 'MISS' })
                    }
                  >
                    全未提及
                  </Button>
                </div>
              </div>

              <div className="diag-lab-grid">
                <div className="diag-lab-toggles">
                  {platforms.map((p) => {
                    const val: Cell = labCells[p] ?? 'UNKNOWN'
                    return (
                      <button
                        key={p}
                        type="button"
                        className={`diag-toggle-btn ${val}`}
                        onClick={() =>
                          setLabCells((prev) => ({
                            ...prev,
                            [p]: nextCellState[prev[p] ?? 'UNKNOWN'],
                          }))
                        }
                      >
                        <strong>{platformNames[p]}</strong>
                        <span className="diag-toggle-pill">{verdicts[val]}</span>
                      </button>
                    )
                  })}
                </div>

                <div className={`diag-lab-result ${labResult.verdict}`}>
                  <div>
                    <small>本问题的判定结果</small>
                    <div className="diag-lab-verdict">{labResult.verdictLabel}</div>
                  </div>
                  <p style={{ fontSize: 12, lineHeight: 1.65 }}>{labResult.explanation}</p>
                  <small>
                    有效采样 {labResult.valid}/4 · 命中格 {labResult.hits} · 待核 {labResult.pending}
                  </small>
                </div>
              </div>

              <div className="diag-lab-compare">
                <div className="diag-compare-card">
                  <strong>对照示例：同样 10 题、12 个命中格</strong>
                  <div className="diag-compare-num">甲企业：仅 3 条独立覆盖</div>
                  <small>3 题各在 4 个平台搜到品牌，共覆盖 3 道独立问题。</small>
                </div>
                <div className="diag-compare-card">
                  <strong>相同的命中次数，覆盖不同的问题</strong>
                  <div className="diag-compare-num">乙企业：9 条独立覆盖</div>
                  <small>3 题各 2 格，6 题各 1 格。根据覆盖题数无法推算实际访客数。</small>
                </div>
              </div>
            </section>
          )}

          <section className="diag-why" aria-label="为什么要做 AI 可见度诊断">
            <span className="diag-why-eyebrow">为什么要做 AI 可见度诊断</span>
            <h2>客户向 AI 询价时，能找到准确的服务说明吗？</h2>
            <p className="diag-why-sub">
              从客户真正问过的问题出发，核对回答中的价格、适用范围和信息来源，找出最需要补充的页面。
            </p>
            <div className="diag-value-grid">
              <div className="diag-value-card">
                <span className="diag-value-icon" aria-hidden="true">
                  <Layers size={18} />
                </span>
                <h3>问句防作弊体检</h3>
                <p>实时识别品牌定向词、域名泄漏和同义重复问句，避免把自查或换词重复算作覆盖。</p>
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
                <h3>每条结论可追溯补证</h3>
                <p>每道题自带建议准备的真实材料清单，输出一页纸执行单，从诊断直接接到内容整改。</p>
              </div>
            </div>
          </section>

          <DiagnosisLandingExtras
            onTryCase={(item) => {
              setBrand(item.sampleBrand)
              setIndustry(item.industryKey)
              setRegion(item.region)
              setError('')
              setSelectedIds({})
              setCustomQuestions([])
              setCustomPrompt('')
              setStep(1)
              setView('wizard')
            }}
          />
        </>
      )}

      {view === 'trace' && <DiagnosisTraceView mode="trace" onSwitchTools={() => setView('tools')} />}
      {view === 'tools' && <DiagnosisOpsTools />}
      {view === 'knowledge' && <DiagnosisTraceView mode="knowledge" />}
      {view === 'tiers' && <DiagnosisTiersView />}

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
              <span>题单与防作弊体检</span>
            </div>
            <div className={`diag-step ${step === 3 ? 'active' : ''}`} role="listitem">
              <span className="diag-step-num">3</span>
              <span>执行单与检测方式</span>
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
                <small>点击下一步生成“自然发现”与“品牌自查”分离的待验证题单，并开启实时防作弊体检。</small>
                <Button className="primary" onClick={nextFromStep1}>
                  下一步：预览问题清单
                  <ArrowRight />
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="stack">
              {/* 创新模块 2：自定义问句实时防作弊体检器 */}
              <div className="diag-auditor">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                    <ShieldAlert size={16} style={{ color: '#2563eb' }} />
                    自定义问句防作弊体检器
                  </h3>
                  <small>粘贴任意问题，实时检测品牌词泄漏与同义重复</small>
                </div>
                <div className="diag-auditor-row">
                  <input
                    className="diag-auditor-input"
                    aria-label="输入想检测的自定义问题"
                    placeholder={`试试输入：${brand || '品牌名'}靠谱吗？或输入新的选型问题`}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                  />
                  <Button
                    className="small primary"
                    disabled={!promptAudit || promptAudit.status === 'duplicate'}
                    onClick={handleAddCustomQuestion}
                  >
                    <Plus size={14} />
                    加入题单
                  </Button>
                </div>
                {promptAudit && (
                  <div className={`diag-audit-box ${promptAudit.status}`} role="status">
                    <strong>{promptAudit.label}</strong>
                    <span>{promptAudit.reason}</span>
                    <span>建议：{promptAudit.suggestion}</span>
                  </div>
                )}
              </div>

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
                        <div className="diag-evidence-tip">补证建议：{q.material}</div>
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
                          <span>阶段：{q.phase}</span>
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
                    题、品牌自查 {selectedBrandCount}{' '}
                    题）的采样计划。此表不能直接导入。请在建档并冻结轮次后，从检测中心下载证据导入模板。
                  </p>
                  <div className="actions">
                    <Button className="primary" onClick={handleDownloadTemplate}>
                      <Download />
                      下载采样模板 (CSV)
                    </Button>
                    {!draftOnly && <Button onClick={() => go('monitor')}>进入检测中心</Button>}
                  </div>
                </div>

                <div className="diag-method-card">
                  <div className="diag-method-head">
                    <h3>官方 API 自动检测</h3>
                    <Tag tone="warn">{session.demo ? '未授权 · 不可用' : '仅限已授权轮次'}</Tag>
                  </div>
                  {session.demo ? (
                    <Button disabled>暂未开通付费调用</Button>
                  ) : (
                    <p>请先建档，选择官方 API 入口并核准预算。冻结轮次后从任务调度提交。向导只生成计划。</p>
                  )}
                </div>
              </div>

              {/* 创新模块 3：一页纸诊断执行单 */}
              <div className="diag-brief">
                <div className="diag-brief-head">
                  <div>
                    <h3 style={{ fontSize: 14 }}>一页纸诊断执行单（可直接发给老板或客户）</h3>
                    <small>自动汇总本轮冻结口径、计划格数、补证清单与未授权拦截说明。</small>
                  </div>
                  <div className="actions">
                    <Button className="small primary" onClick={handleDownloadExecutiveBrief}>
                      <Download size={14} />
                      导出老板简报 (HTML/PDF)
                    </Button>
                    <Button className="small" onClick={() => void handleCopyBrief()}>
                      <ClipboardCopy size={14} />
                      复制执行单
                    </Button>
                  </div>
                </div>
                <pre className="diag-brief-pre">{briefText}</pre>
              </div>

              {ops && !canCreateProject && (
                <Alert kind="info">当前可核对采样计划。如需新建企业，请联系平台管理员。</Alert>
              )}
              {canCreateProject && (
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
                  {canCreateProject && (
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
              <small>
                {draftOnly
                  ? '当前输入仍是采样草稿，尚未关联检测轮次。'
                  : '仅显示当前企业已授权的历史轮次。'}
              </small>
            </div>
            <div className="actions">
              <Button className="small" onClick={() => setView('landing')}>
                <ArrowLeft />
                返回诊断入口
              </Button>
              {!draftOnly && (
                <Button className="small primary" onClick={() => go('reports')}>
                  <FileBarChart2 />
                  客户交付中心
                </Button>
              )}
            </div>
          </div>

          <div className="diag-records-list">
            <h3 style={{ fontSize: 13, color: '#64748b' }}>
              {draftOnly ? brand.trim() : state?.project.name || '未选择'}
            </h3>
            {rounds.length === 0 ? (
              <Alert kind="info">
                {draftOnly
                  ? '还没有这份草稿的检测结果，请先建档。清空名称后可查看当前项目历史。'
                  : '当前企业暂无冻结检测轮次。'}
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

          {!draftOnly && session.projects.length > 1 && (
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
