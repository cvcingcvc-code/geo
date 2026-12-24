import { useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, ClipboardList, Lock, Send } from 'lucide-react'
import type { ConsultationLead } from '../../server/services/diagnosis-hub'
import { serviceTiers, validateLeadDraft } from '../../shared/diagnosis'
import { leadStatusLabels, leadStatusList, type LeadStatus } from '../../shared/sampling-assist'
import { fmt, request, useApp } from '../api'
import { Alert, Button, Tag } from '../components/UI'

const tierLabels: Record<ConsultationLead['tier'], string> = {
  standard: '标准版（价格待定）',
  flagship: '旗舰版（价格待定）',
  custom: '定制评估（价格待定）',
}

export function DiagnosisTiersView() {
  const { state, ops, act, handle } = useApp()
  const [contact, setContact] = useState('')
  const [company, setCompany] = useState(state?.project.name || '')
  const [phone, setPhone] = useState('')
  const [tier, setTier] = useState<'standard' | 'flagship' | 'custom'>('standard')
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const [leads, setLeads] = useState<ConsultationLead[]>([])
  const [leadsError, setLeadsError] = useState('')
  const [leadEdits, setLeadEdits] = useState<Record<string, { status: LeadStatus; followNote: string }>>({})
  const [updatingLeadId, setUpdatingLeadId] = useState('')

  function loadLeads() {
    if (!ops || !state?.project.id) return
    request<ConsultationLead[]>(`/projects/${state.project.id}/leads`)
      .then((rows) => {
        setLeads(rows)
        setLeadsError('')
      })
      .catch((e) => {
        setLeadsError(e instanceof Error ? e.message : '读取本地线索失败')
      })
  }

  async function handleUpdateLead(row: ConsultationLead) {
    const edit = leadEdits[row.id] ?? { status: row.status, followNote: row.followNote }
    setUpdatingLeadId(row.id)
    try {
      await act(
        '更新线索状态',
        { id: row.id, status: edit.status, followNote: edit.followNote },
        '已持久化线索跟进状态',
      )
      loadLeads()
    } catch (err) {
      handle(err)
    } finally {
      setUpdatingLeadId('')
    }
  }

  useEffect(() => {
    loadLeads()
  }, [ops, state?.project.id])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const checked = validateLeadDraft({ contact, company, phone, tier, note })
    if (!checked.ok) {
      setFormError(checked.message)
      return
    }
    setFormError('')
    setSubmitting(true)
    try {
      await act('提交咨询线索', checked.value, '已登记至本地数据库（未对外发送）')
      setSubmitted(true)
      setContact('')
      setPhone('')
      setNote('')
      loadLeads()
    } catch (err) {
      handle(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="diag-panel" aria-label="服务规格与本地咨询登记">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2>服务规格对比（价格待定）</h2>
          <small>
            清晰列出不同档位的品牌数、竞品数、问题数、入口数与监测频率；实际报价由商务评估后确定，不编造价格。
          </small>
        </div>
        <Tag tone="warn">4 个主流入口均待联调</Tag>
      </div>

      <div className="diag-tier-grid">
        {serviceTiers.map((item) => (
          <article key={item.id} className={`diag-tier-card ${item.id}`}>
            <div className="diag-tier-head">
              <div>
                <h3>{item.name}</h3>
                <p>{item.tagline}</p>
              </div>
              <div className="diag-tier-price">
                <span>参考报价</span>
                <strong>{item.priceLabel}</strong>
              </div>
            </div>
            <dl className="diag-tier-specs">
              <div>
                <dt>品牌档案</dt>
                <dd>{item.specs.brands}</dd>
              </div>
              <div>
                <dt>竞品对照</dt>
                <dd>{item.specs.competitors}</dd>
              </div>
              <div>
                <dt>问题规模</dt>
                <dd>{item.specs.questions}</dd>
              </div>
              <div>
                <dt>监测入口</dt>
                <dd>{item.specs.platforms}</dd>
              </div>
              <div>
                <dt>监测频率</dt>
                <dd>{item.specs.frequency}</dd>
              </div>
              <div>
                <dt>交付内容</dt>
                <dd>{item.specs.delivery}</dd>
              </div>
            </dl>
            <Button
              className={item.id === 'flagship' ? 'primary' : ''}
              onClick={() => {
                setTier(item.id)
                setSubmitted(false)
              }}
            >
              <CheckCircle2 size={14} />
              选择「{item.name}」并登记咨询
            </Button>
          </article>
        ))}
      </div>

      <div className="diag-lead-box">
        <div className="diag-q-group-head">
          <h3>
            <ClipboardList size={16} style={{ color: '#2563eb' }} />
            方案咨询与试点登记（仅存本地数据库）
          </h3>
          <Tag tone="ok">
            <Lock size={12} style={{ marginRight: 4 }} />
            不外发 · 不触发短信/邮件
          </Tag>
        </div>
        <p className="diag-lead-note">
          登记信息仅写入当前受控服务端数据库（按企业隔离），供运营团队内部跟进，不会上传第三方平台。演示空间请勿填写个人真实手机号。
        </p>

        <form className="diag-lead-form" onSubmit={handleSubmit}>
          <div className="grid2">
            <label className="field">
              <span>联系人姓名</span>
              <input
                name="lead-contact"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="例如：林经理（演示请填虚构姓名）"
                maxLength={40}
                required
              />
            </label>
            <label className="field">
              <span>企业或品牌名称</span>
              <input
                name="lead-company"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="例如：青岚智造"
                maxLength={100}
                required
              />
            </label>
            <label className="field">
              <span>联系方式（电话 / 微信 / 邮箱）</span>
              <input
                name="lead-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="演示空间请填示例联系方式"
                maxLength={60}
                required
              />
            </label>
            <label className="field">
              <span>关注版本</span>
              <select
                name="lead-tier"
                value={tier}
                onChange={(e) => setTier(e.target.value as 'standard' | 'flagship' | 'custom')}
              >
                <option value="standard">标准版（价格待定）</option>
                <option value="flagship">旗舰版（价格待定）</option>
                <option value="custom">定制评估（价格待定）</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>需求备注（可选，最多 500 字）</span>
            <textarea
              name="lead-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：希望优先诊断华东区核心选型词，并评估 3 家同行竞品"
              maxLength={500}
            />
          </label>
          {formError && <Alert kind="bad">{formError}</Alert>}
          {submitted && <Alert kind="ok">已保存到本地咨询记录，运营人员可在下方列表查看。</Alert>}
          <div className="diag-wizard-footer">
            <small>提交前自动清洗控制字符与长度校验，防注入与越界输入。</small>
            <Button type="submit" className="primary" disabled={submitting}>
              <Send size={14} />
              {submitting ? '正在保存…' : '保存本地咨询记录'}
            </Button>
          </div>
        </form>
      </div>

      {ops && (
        <div className="diag-subblock">
          <div className="diag-q-group-head">
            <h3>本地咨询记录（仅运营角色可见）</h3>
            <Tag tone="ok">共 {leads.length} 条</Tag>
          </div>
          {leadsError && <Alert kind="bad">{leadsError}</Alert>}
          {leads.length === 0 ? (
            <Alert kind="info">当前企业暂无本地咨询登记记录。</Alert>
          ) : (
            <div className="diag-records-list">
              {leads.map((row) => {
                const edit = leadEdits[row.id] ?? {
                  status: row.status || 'new',
                  followNote: row.followNote || '',
                }
                return (
                  <div key={row.id} className="diag-record-row diag-lead-row">
                    <div className="diag-record-info">
                      <div className="diag-trace-badges">
                        <strong>
                          {row.company} · {row.contact}
                        </strong>
                        <Tag tone={row.status === 'won' ? 'ok' : row.status === 'closed' ? 'bad' : 'warn'}>
                          {leadStatusLabels[row.status || 'new']}
                        </Tag>
                      </div>
                      <div className="diag-q-meta">
                        <span>版本：{tierLabels[row.tier]}</span>
                        <span>联系：{row.phone}</span>
                        <span>登记时间：{fmt(row.created, true)}</span>
                      </div>
                      {row.note && <div className="diag-evidence-tip">客户备注：{row.note}</div>}
                      <div className="diag-lead-follow">
                        <select
                          aria-label={`跟进状态 ${row.company}`}
                          value={edit.status}
                          onChange={(e) =>
                            setLeadEdits((prev) => ({
                              ...prev,
                              [row.id]: { ...edit, status: e.target.value as LeadStatus },
                            }))
                          }
                        >
                          {leadStatusList.map((st) => (
                            <option key={st} value={st}>
                              {leadStatusLabels[st]}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label={`跟进备注 ${row.company}`}
                          placeholder="填写跟进进展（最多 400 字）"
                          value={edit.followNote}
                          maxLength={400}
                          onChange={(e) =>
                            setLeadEdits((prev) => ({
                              ...prev,
                              [row.id]: { ...edit, followNote: e.target.value },
                            }))
                          }
                        />
                        <Button
                          className="small primary"
                          disabled={updatingLeadId === row.id}
                          onClick={() => void handleUpdateLead(row)}
                        >
                          {updatingLeadId === row.id ? '保存中…' : '保存跟进'}
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
