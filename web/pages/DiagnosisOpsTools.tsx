import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ClipboardCheck, Globe, Save, ShieldAlert, Sparkles, Trash2 } from 'lucide-react'
import type { SamplingDraftRecord, WebsiteAuditRecord } from '../../server/services/diagnosis-hub'
import { platforms, platformNames, verdicts, type Platform } from '../../shared/coverage'
import { auditWebsiteGeoReadiness, parseRawAnswer } from '../../shared/sampling-assist'
import { fmt, request, useApp } from '../api'
import { Alert, Button, Tag } from '../components/UI'

export function DiagnosisOpsTools() {
  const { state, ops, act, handle } = useApp()
  const pid = state?.project.id || ''
  const project = state?.project
  const questions = state?.questions || []

  // --- 人工采样半自动解析器 + 持久化草稿 ---
  const [qid, setQid] = useState(questions[0]?.qid || 'Q001')
  const [platform, setPlatform] = useState<Platform>('doubao')
  const [rawText, setRawText] = useState('')
  const [savingDraft, setSavingDraft] = useState(false)
  const [drafts, setDrafts] = useState<SamplingDraftRecord[]>([])

  // --- 官网 GEO 可读性与结构化离线自检 + 持久化历史 ---
  const [auditUrl, setAuditUrl] = useState(project?.website || 'https://')
  const [auditContent, setAuditContent] = useState('')
  const [savingAudit, setSavingAudit] = useState(false)
  const [audits, setAudits] = useState<WebsiteAuditRecord[]>([])

  function loadPersisted() {
    if (!pid) return
    request<WebsiteAuditRecord[]>(`/projects/${pid}/website-audits`)
      .then(setAudits)
      .catch(() => {})
    if (ops) {
      request<SamplingDraftRecord[]>(`/projects/${pid}/sampling-drafts`)
        .then(setDrafts)
        .catch(() => {})
    }
  }

  useEffect(() => {
    setQid(questions[0]?.qid || 'Q001')
    setAuditUrl(project?.website || 'https://')
    loadPersisted()
  }, [pid, ops])

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null
    return parseRawAnswer(rawText, {
      brand: project?.brand || project?.name || '示例品牌',
      aliases: project?.aliases,
      website: project?.website,
      competitors: project?.competitors,
    })
  }, [rawText, project?.brand, project?.name, project?.aliases, project?.website, project?.competitors])

  const auditPreview = useMemo(() => {
    if (auditContent.trim().length < 10) return null
    return auditWebsiteGeoReadiness({
      url: auditUrl.trim() || project?.website || 'https://example.com',
      content: auditContent,
      brand: project?.brand || project?.name || '示例品牌',
      expectedWebsite: project?.website,
    })
  }, [auditUrl, auditContent, project?.brand, project?.name, project?.website])

  async function handleSaveDraft() {
    if (!qid.trim() || !rawText.trim()) return
    setSavingDraft(true)
    try {
      await act(
        '保存采样草稿',
        { qid: qid.trim(), platform, rawText: rawText.trim() },
        '已持久化采样解析草稿，刷新后自动保留',
      )
      setRawText('')
      loadPersisted()
    } catch (e) {
      handle(e)
    } finally {
      setSavingDraft(false)
    }
  }

  async function handleDeleteDraft(id: string) {
    try {
      await act('删除采样草稿', { id }, '已移除草稿')
      loadPersisted()
    } catch (e) {
      handle(e)
    }
  }

  async function handleSaveAudit() {
    if (!auditUrl.trim() || auditContent.trim().length < 10) return
    setSavingAudit(true)
    try {
      await act(
        '保存官网体检',
        { url: auditUrl.trim(), content: auditContent },
        '已保存官网 GEO 自检记录至数据库',
      )
      setAuditContent('')
      loadPersisted()
    } catch (e) {
      handle(e)
    } finally {
      setSavingAudit(false)
    }
  }

  return (
    <section className="diag-panel" aria-label="交付提效与官网自检">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2>交付提效工具与官网 GEO 自检（数据持久化）</h2>
          <small>
            所有解析草稿与自检结果均按企业隔离持久化存储，刷新或切换设备不丢失；零外部 API
            与未授权外网请求。
          </small>
        </div>
        <Tag tone="ok">持久化已启用</Tag>
      </div>

      {/* 工具 1：人工采样半自动解析器 */}
      <div className="diag-subblock">
        <div className="diag-q-group-head">
          <h3>
            <Sparkles size={16} style={{ color: '#2563eb' }} />
            人工采样半自动解析器（提取链接 · 预标三态 · 识别竞品）
          </h3>
          <Tag tone="warn">建议结果须人工复核，不自动入账</Tag>
        </div>
        <div className="diag-tool-box">
          <div className="grid2">
            <label className="field">
              <span>对应问题编号</span>
              <input
                aria-label="采样草稿问题编号"
                value={qid}
                onChange={(e) => setQid(e.target.value)}
                placeholder="例如：S001 或 Q011"
                maxLength={64}
              />
            </label>
            <label className="field">
              <span>采样平台</span>
              <select
                aria-label="采样草稿平台"
                value={platform}
                onChange={(e) => setPlatform(e.target.value as Platform)}
              >
                {platforms.map((p) => (
                  <option key={p} value={p}>
                    {platformNames[p]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>粘贴 AI 前台原始回答（可包含参考链接与来源栏）</span>
            <textarea
              aria-label="粘贴原始 AI 回答"
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="直接从豆包/千问/元宝/DeepSeek 复制完整回答粘贴到此处，系统自动拆解引用链接、清洗正文、提示品牌/竞品与风险词…"
            />
          </label>

          {parsed && (
            <div className="diag-parse-preview" role="status">
              <div className="diag-trace-badges">
                <Tag
                  tone={
                    parsed.suggestedVerdict === 'HIT'
                      ? 'ok'
                      : parsed.suggestedVerdict === 'MISS'
                        ? 'bad'
                        : 'warn'
                  }
                >
                  建议三态：{verdicts[parsed.suggestedVerdict]}（待复核）
                </Tag>
                <Tag tone={parsed.sentiment.kind === 'risk' ? 'bad' : 'ok'}>
                  口碑：{parsed.sentiment.label}
                </Tag>
                {parsed.officialCited && <Tag tone="ok">引用命中官网</Tag>}
                {parsed.competitors.length > 0 && (
                  <Tag tone="warn">同题竞品：{parsed.competitors.join('、')}</Tag>
                )}
              </div>
              <ul className="diag-demo-list">
                {parsed.reviewNotes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              {parsed.citations.length > 0 && (
                <div className="diag-trace-links">
                  <span>已提取链接 ({parsed.citations.length})：</span>
                  {parsed.citations.map((u) => (
                    <span key={u} className="diag-kb-id">
                      {u}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="diag-wizard-footer">
            <small>严格不从链接或来源栏推断品牌命中，仅按清洗后正文给出辅助建议。</small>
            {ops ? (
              <Button
                className="primary"
                disabled={savingDraft || !qid.trim() || !rawText.trim()}
                onClick={() => void handleSaveDraft()}
              >
                <Save size={14} />
                {savingDraft ? '保存中…' : '保存采样草稿'}
              </Button>
            ) : (
              <Tag tone="warn">仅运营角色可保存草稿</Tag>
            )}
          </div>
        </div>

        {ops && drafts.length > 0 && (
          <div className="diag-records-list">
            <h4 style={{ margin: 0, fontSize: 13, color: '#475569' }}>
              已持久化采样草稿（{drafts.length} 条）
            </h4>
            {drafts.map((d) => (
              <div key={d.id} className="diag-record-row">
                <div className="diag-record-info">
                  <div className="diag-trace-badges">
                    <strong>
                      {d.qid} · {platformNames[d.platform]}
                    </strong>
                    <Tag
                      tone={
                        d.suggestedVerdict === 'HIT' ? 'ok' : d.suggestedVerdict === 'MISS' ? 'bad' : 'warn'
                      }
                    >
                      建议：{verdicts[d.suggestedVerdict]}
                    </Tag>
                    {d.officialCited && <Tag tone="ok">含官网链接</Tag>}
                    {d.competitors.length > 0 && <Tag tone="warn">竞品：{d.competitors.join('、')}</Tag>}
                  </div>
                  <div className="diag-q-meta">
                    <span>提取链接：{d.citations.length} 条</span>
                    <span>保存时间：{fmt(d.updated, true)}</span>
                  </div>
                </div>
                <Button className="small" onClick={() => void handleDeleteDraft(d.id)}>
                  <Trash2 size={14} />
                  移除
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 工具 2：官网 GEO 可读性与结构化离线自检 */}
      <div className="diag-subblock">
        <div className="diag-q-group-head">
          <h3>
            <Globe size={16} style={{ color: '#2563eb' }} />
            客户官网 GEO 可读性与结构化离线自检
          </h3>
          <Tag tone="ok">离线核查 · 零未授权抓站</Tag>
        </div>
        <div className="diag-tool-box">
          <label className="field">
            <span>官网目标页面地址</span>
            <input
              aria-label="官网体检页面地址"
              value={auditUrl}
              onChange={(e) => setAuditUrl(e.target.value)}
              placeholder="https://www.example.com/product"
              maxLength={500}
            />
          </label>
          <label className="field">
            <span>粘贴页面公开正文或 HTML 源码（至少 10 字）</span>
            <textarea
              aria-label="粘贴官网页面正文"
              rows={4}
              value={auditContent}
              onChange={(e) => setAuditContent(e.target.value)}
              placeholder="复制官网产品页、报价说明页或 FAQ 页面内容粘贴于此，即时从 7 个 GEO 可读与防抄不提维度检查是否存在登录墙、空壳、首段未绑定品牌或缺少交付边界…"
            />
          </label>

          {auditPreview && (
            <div className="diag-audit-preview" role="status">
              <div className="diag-trace-badges">
                <Tag
                  tone={
                    auditPreview.blocked
                      ? 'bad'
                      : auditPreview.passed === auditPreview.total
                        ? 'ok'
                        : 'warn'
                  }
                >
                  通过 {auditPreview.passed} / {auditPreview.total} 项
                </Tag>
                <span style={{ fontSize: 13, color: '#1e293b' }}>{auditPreview.summary}</span>
              </div>
              <div className="diag-kb-list">
                {auditPreview.items.map((item) => (
                  <div key={item.key} className="diag-kb-card">
                    <div className="diag-kb-top">
                      <strong style={{ fontSize: 13 }}>{item.title}</strong>
                      <Tag tone={item.status === 'pass' ? 'ok' : item.status === 'block' ? 'bad' : 'warn'}>
                        {item.status === 'pass' ? '通过' : item.status === 'block' ? '阻断' : '需补齐'}
                      </Tag>
                    </div>
                    <p className="diag-kb-claim">{item.detail}</p>
                    <div className="diag-evidence-tip">建议：{item.action}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="diag-wizard-footer">
            <small>每次自检结果持久化归档，便于复盘官网整改前后的官网引用率变化。</small>
            {ops ? (
              <Button
                className="primary"
                disabled={
                  savingAudit ||
                  !/^https?:\/\/\S+$/i.test(auditUrl.trim()) ||
                  auditContent.trim().length < 10
                }
                onClick={() => void handleSaveAudit()}
              >
                <ClipboardCheck size={14} />
                {savingAudit ? '保存中…' : '保存官网体检记录'}
              </Button>
            ) : (
              <Tag tone="warn">仅运营角色可保存体检记录</Tag>
            )}
          </div>
        </div>

        {audits.length === 0 ? (
          <Alert kind="info">当前企业暂无官网 GEO 自检历史记录。</Alert>
        ) : (
          <div className="diag-records-list">
            <h4 style={{ margin: 0, fontSize: 13, color: '#475569' }}>
              历次官网 GEO 自检记录（{audits.length} 条）
            </h4>
            {audits.map((a) => (
              <div key={a.id} className="diag-record-row">
                <div className="diag-record-info">
                  <div className="diag-trace-badges">
                    {a.blocked ? (
                      <ShieldAlert size={15} style={{ color: '#dc2626' }} />
                    ) : (
                      <CheckCircle2 size={15} style={{ color: '#16a34a' }} />
                    )}
                    <strong>{a.url}</strong>
                    <Tag tone={a.blocked ? 'bad' : a.passed === a.total ? 'ok' : 'warn'}>
                      通过 {a.passed}/{a.total}
                    </Tag>
                  </div>
                  <div className="diag-q-meta">
                    <span>{a.summary}</span>
                    <span>检测时间：{fmt(a.created, true)}</span>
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
