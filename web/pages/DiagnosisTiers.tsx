import { useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, ClipboardList, CreditCard, Crown, Lock, Receipt, Send, XCircle } from 'lucide-react'
import type { ConsultationLead } from '../../server/services/diagnosis-hub'
import type { MembershipState } from '../../server/services/membership'
import { serviceTiers, validateLeadDraft } from '../../shared/diagnosis'
import {
  billingMonthOptions,
  formatYuanFromFen,
  membershipPlans,
  membershipStatusLabels,
  orderStatusLabels,
  paymentChannels,
  planByTier,
  type BillingMonths,
  type MembershipTier,
} from '../../shared/membership'
import { leadStatusLabels, leadStatusList, type LeadStatus } from '../../shared/sampling-assist'
import { fmt, request, useApp } from '../api'
import { Alert, Button, Tag } from '../components/UI'

const tierLabels: Record<ConsultationLead['tier'], string> = {
  standard: '标准版（价格待定）',
  flagship: '旗舰版（价格待定）',
  custom: '定制评估（价格待定）',
}

export function DiagnosisTiersView() {
  const { state, ops, act, handle, session } = useApp()
  const pid = state?.project.id || ''
  const billing = ops && (session.demo || !!session.user?.admin)
  const [receipts, setReceipts] = useState<Record<string, string>>({})

  // --- 会员权益与本地订单/核销 ---
  const [membershipState, setMembershipState] = useState<MembershipState | null>(null)
  const [orderTier, setOrderTier] = useState<MembershipTier>('standard')
  const [orderMonths, setOrderMonths] = useState<BillingMonths>(3)
  const [orderYuan, setOrderYuan] = useState('')
  const [orderNote, setOrderNote] = useState('')
  const [creatingOrder, setCreatingOrder] = useState(false)
  const [contractRefs, setContractRefs] = useState<Record<string, string>>({})
  const [actingOrderId, setActingOrderId] = useState('')

  // --- 咨询线索与跟进 ---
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

  // Bug Fix 1: 切换企业时同步默认企业名称
  useEffect(() => {
    setCompany(state?.project.name || '')
  }, [pid, state?.project.name])

  function loadMembership() {
    if (!pid) return
    request<MembershipState>(`/projects/${pid}/membership`)
      .then(setMembershipState)
      .catch(() => {})
  }

  function loadLeads() {
    if (!ops || !pid) return
    request<ConsultationLead[]>(`/projects/${pid}/leads`)
      .then((rows) => {
        setLeads(rows)
        setLeadsError('')
      })
      .catch((e) => {
        setLeadsError(e instanceof Error ? e.message : '读取本地线索失败')
      })
  }

  useEffect(() => {
    loadMembership()
    loadLeads()
  }, [ops, pid])

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault()
    const trimmedYuan = orderYuan.trim()
    let amountFen = 0
    if (trimmedYuan) {
      const parsed = Number(trimmedYuan)
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) {
        handle(new Error('合同金额请输入 0 至 1,000,000 之间的有效数字'))
        return
      }
      amountFen = Math.round(parsed * 100)
    }
    setCreatingOrder(true)
    try {
      await act(
        '创建会员订单',
        {
          tier: orderTier,
          months: orderMonths,
          amountFen,
          paymentChannel: 'offline_contract',
          note: orderNote,
        },
        '已创建本地对公/合同订单，请由平台管理员凭合同号或流水号核销开通',
      )
      setOrderYuan('')
      setOrderNote('')
      loadMembership()
    } catch (err) {
      handle(err)
    } finally {
      setCreatingOrder(false)
    }
  }

  async function handleConfirmOrder(orderId: string) {
    const ref = (contractRefs[orderId] || '').trim()
    if (ref.length < 2) {
      handle(new Error('请先填写合同编号或银行对公流水号（至少 2 字）'))
      return
    }
    const order = membershipState?.orders.find((item) => item.id === orderId)
    if (!order) return
    const raw = receipts[orderId]?.trim() || ''
    const amountFen = order.amountFen || Math.round(Number(raw) * 100)
    if (!session.demo && order.tier !== 'trial') {
      if (
        (!order.amountFen && !/^\d{1,7}(?:\.\d{1,2})?$/.test(raw)) ||
        amountFen < 1 ||
        amountFen > 100000000
      ) {
        handle(new Error('请核实银行实际到账金额，最多两位小数'))
        return
      }
    }
    if (
      !session.demo &&
      !confirm('已核对公司对公账户实际到账 ' + (amountFen / 100).toFixed(2) + ' 元及凭证？')
    )
      return
    setActingOrderId(orderId)
    try {
      await act(
        '确认收款开通',
        { id: orderId, contractRef: ref, amountFen },
        '已核销收款并激活/顺延会员权益',
      )
      loadMembership()
    } catch (err) {
      handle(err)
    } finally {
      setActingOrderId('')
    }
  }

  async function handleCancelOrder(orderId: string, isPaid: boolean) {
    if (
      !session.demo &&
      !confirm(isPaid ? '已线下完成退款并留存凭据？将重新核算权益。' : '确认取消待收款订单？')
    )
      return
    setActingOrderId(orderId)
    try {
      await act(
        '取消或作废订单',
        { id: orderId, reason: isPaid ? '运营登记退款作废' : '运营取消待核销订单' },
        isPaid ? '已登记退款作废并更新会员状态' : '已取消该待核销订单',
      )
      loadMembership()
    } catch (err) {
      handle(err)
    } finally {
      setActingOrderId('')
    }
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

  const currentPlan = membershipState ? planByTier(membershipState.membership.tier) : planByTier('trial')

  return (
    <section className="diag-panel" aria-label="会员权益、订单支付与咨询登记">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2>服务规格对比（价格待定）与会员支付核销</h2>
          <small>
            支持试用版 / 标准版 /
            旗舰版会员配额管理与对公合同订单核销；微信支付/支付宝待接入商户号，绝不伪造扣款。
          </small>
        </div>
        <Tag tone="warn">4 个主流入口均待联调</Tag>
      </div>

      {/* 当前会员权益与实时配额 */}
      {membershipState && (
        <div className="diag-trace-kpis" aria-label="当前企业会员权益与配额">
          <div className="diag-trace-kpi highlight">
            <small>
              <Crown size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              当前会员档位
            </small>
            <strong>{currentPlan.name}</strong>
            <span>
              状态：{membershipStatusLabels[membershipState.membership.status]}
              {membershipState.membership.expiresAt
                ? ` · 到期：${fmt(membershipState.membership.expiresAt)}（余 ${membershipState.quota.remainingDays} 天）`
                : ' · 默认体验配额'}
            </span>
          </div>
          <div className="diag-trace-kpi">
            <small>独立问题配额</small>
            <strong>
              {membershipState.quota.questionUsed} / {membershipState.quota.questionLimit}
            </strong>
            <span>
              {membershipState.quota.questionExceeded
                ? '已超出当前档位建议上限，建议升级档位'
                : '按有效签认独立题实时统计'}
            </span>
          </div>
          <div className="diag-trace-kpi">
            <small>竞品对照配额</small>
            <strong>
              {membershipState.quota.competitorUsed} / {membershipState.quota.competitorLimit}
            </strong>
            <span>
              {membershipState.quota.competitorExceeded
                ? '已超出当前档位竞品数上限'
                : '同题竞品与口碑分析可用'}
            </span>
          </div>
          <div className="diag-trace-kpi">
            <small>已记录本地订单</small>
            <strong>{membershipState.orders.length} 笔</strong>
            <span>对公转账 / 合同核销留痕，刷新持久保存</span>
          </div>
        </div>
      )}

      {/* 服务规格对比 */}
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
                setOrderTier(item.id)
                setTier(item.id)
                setSubmitted(false)
              }}
            >
              <CheckCircle2 size={14} />
              选择「{item.name}」并创建订单 / 登记咨询
            </Button>
          </article>
        ))}
      </div>

      {/* 本地订单与对公核销 */}
      <div className="diag-lead-box" aria-label="创建会员订单与支付渠道">
        <div className="diag-q-group-head">
          <h3>
            <CreditCard size={16} style={{ color: '#2563eb' }} />
            会员开通订单与支付方式（对公合同核销）
          </h3>
          <Tag tone="ok">零第三方未授权扣款</Tag>
        </div>

        <div className="diag-bench-grid">
          {paymentChannels.map((ch) => (
            <div key={ch.id} className={`diag-bench-card ${ch.ready ? 'own' : ''}`}>
              <div className="diag-kb-top">
                <strong style={{ fontSize: 13 }}>{ch.label}</strong>
                <Tag tone={ch.ready ? 'ok' : 'warn'}>{ch.ready ? '已就绪' : '待接入'}</Tag>
              </div>
              <p className="diag-kb-claim">{ch.detail}</p>
            </div>
          ))}
        </div>

        <form className="diag-lead-form" onSubmit={handleCreateOrder}>
          <div className="grid2">
            <label className="field">
              <span>开通档位</span>
              <select
                aria-label="订单开通档位"
                value={orderTier}
                onChange={(e) => setOrderTier(e.target.value as MembershipTier)}
              >
                {membershipPlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}（{p.questionLimit} 题 / {p.competitorLimit} 竞品 · {p.priceLabel}）
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>服务周期</span>
              <select
                aria-label="订单服务周期"
                value={orderMonths}
                onChange={(e) => setOrderMonths(Number(e.target.value) as BillingMonths)}
              >
                {billingMonthOptions.map((opt) => (
                  <option key={opt.months} value={opt.months}>
                    {opt.label}（{opt.note}）
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>合同金额（元，可选；留空则标为“待商务核定”）</span>
              <input
                aria-label="合同金额"
                type="number"
                min="0"
                step="0.01"
                value={orderYuan}
                onChange={(e) => setOrderYuan(e.target.value)}
                placeholder="例如：3980（留空为 ¥0 演示/待核定）"
              />
            </label>
            <label className="field">
              <span>订单备注（可选）</span>
              <input
                aria-label="订单备注"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="例如：首期对公试点合同"
                maxLength={400}
              />
            </label>
          </div>
          <div className="diag-wizard-footer">
            <small>
              创建后进入「待核销收款」状态，由平台管理员凭合同号或银行流水确认后自动激活/顺延会员权益。
            </small>
            <Button type="submit" className="primary" disabled={creatingOrder}>
              <Receipt size={14} />
              {creatingOrder ? '创建中…' : '创建对公核销订单'}
            </Button>
          </div>
        </form>

        {membershipState && membershipState.orders.length > 0 && (
          <div className="diag-records-list">
            <h4 style={{ margin: 0, fontSize: 13, color: '#475569' }}>
              本企业订单与收款核销记录（{membershipState.orders.length} 笔）
            </h4>
            {membershipState.orders.map((ord) => (
              <div key={ord.id} className="diag-record-row diag-lead-row">
                <div className="diag-record-info">
                  <div className="diag-trace-badges">
                    <strong>
                      {planByTier(ord.tier).name} · {ord.months} 个月
                    </strong>
                    <Tag
                      tone={
                        ord.status === 'paid' ? 'ok' : ord.status === 'pending_payment' ? 'warn' : 'bad'
                      }
                    >
                      {orderStatusLabels[ord.status]}
                    </Tag>
                    <span className="diag-kb-id">{ord.id}</span>
                  </div>
                  <div className="diag-q-meta">
                    <span>金额：{formatYuanFromFen(ord.amountFen)}</span>
                    <span>创建：{fmt(ord.createdAt, true)}</span>
                    {ord.contractRef && <span>核销凭证：{ord.contractRef}</span>}
                    {ord.paidAt && <span>生效时间：{fmt(ord.paidAt, true)}</span>}
                  </div>
                  {ord.note && <div className="diag-evidence-tip">备注：{ord.note}</div>}

                  {billing && ord.status === 'pending_payment' && (
                    <div className="diag-lead-follow">
                      {!session.demo && !ord.amountFen && ord.tier !== 'trial' && (
                        <input
                          aria-label="实际到账金额（元）"
                          placeholder="请填写实际到账金额（元）"
                          inputMode="decimal"
                          maxLength={10}
                          value={receipts[ord.id] || ''}
                          onChange={(event) => setReceipts({ ...receipts, [ord.id]: event.target.value })}
                        />
                      )}
                      <input
                        aria-label={`核销凭证 ${ord.id}`}
                        placeholder="输入合同编号或银行流水号（如 HT-2026-001）"
                        value={contractRefs[ord.id] || ''}
                        maxLength={80}
                        onChange={(e) => setContractRefs((prev) => ({ ...prev, [ord.id]: e.target.value }))}
                      />
                      <Button
                        className="small primary"
                        disabled={actingOrderId === ord.id}
                        onClick={() => void handleConfirmOrder(ord.id)}
                      >
                        确认收款并开通
                      </Button>
                      <Button
                        className="small"
                        disabled={actingOrderId === ord.id}
                        onClick={() => void handleCancelOrder(ord.id, false)}
                      >
                        <XCircle size={13} />
                        取消
                      </Button>
                    </div>
                  )}

                  {billing && ord.status === 'paid' && (
                    <div className="diag-lead-follow">
                      <Button
                        className="small"
                        disabled={actingOrderId === ord.id}
                        onClick={() => void handleCancelOrder(ord.id, true)}
                      >
                        <XCircle size={13} />
                        登记退款作废
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 方案咨询线索登记 */}
      {!session.demo ? (
        <div className="diag-lead-box">
          <h3>申请人工复核</h3>
          <p>请在免费初查中确认企业后，自愿提交联系方式。凭线索编号跟进。</p>
          <a href="/quick">开始企业初查</a>
        </div>
      ) : (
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
            演示表单仅用于练习，销售人员收不到记录。请勿填写任何真实联系方式。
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
      )}

      {ops && session.demo && (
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
