import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { EntitlementView } from '../server/entitlements'
import { platformNames, platforms } from '../shared/coverage'
import { billingMonthOptions, membershipPlans, planByTier } from '../shared/membership'
import { fmt, request } from './api'
import './sales.css'

const message = (e: unknown) => (e instanceof Error ? e.message : '操作未成功，请重试')
export default function Entitlements() {
  const [state, setState] = useState<EntitlementView>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const guard = useRef(0)
  async function read(pid: string) {
    const seq = ++guard.current
    setBusy(true)
    setError('')
    setState(undefined)
    try {
      const data = await request<EntitlementView>('/entitlements?pid=' + encodeURIComponent(pid))
      if (seq === guard.current) {
        setState(data)
        if (data.selected)
          history.replaceState(null, '', '/entitlements?pid=' + encodeURIComponent(data.selected.pid))
      }
    } catch (e) {
      if (seq === guard.current) setError(message(e))
    } finally {
      if (seq === guard.current) setBusy(false)
    }
  }
  useEffect(() => {
    void read(new URLSearchParams(location.search).get('pid') || '')
    return () => {
      ++guard.current
    }
  }, [])
  const p = state?.selected
  const g = p?.policy
  const trial = p?.tier === 'trial'
  async function submit(event: FormEvent<HTMLFormElement>, convert: boolean) {
    event.preventDefault()
    if (busy) return
    const values = new FormData(event.currentTarget)
    const mode = values.get('destination')
    const pid = convert && mode === 'new' ? '' : (p?.pid ?? '')
    if (
      !window.confirm(
        convert
          ? '已核实企业主体、合作意向与建档授权？将创建待核销订单，尚未收款。'
          : '已对照服务合同，并确认按当前完整服务周期的累计上限保存？',
      )
    )
      return
    setBusy(true)
    setError('')
    setResult('')
    const data = convert
      ? {
          op: 'convert',
          lead: values.get('lead'),
          tier: values.get('tier'),
          months: Number(values.get('months')),
          amountFen: Math.round(Number(values.get('amount')) * 100),
          confirmed: true,
        }
      : {
          op: 'grant',
          revision: g?.revision ?? 0,
          models: values.getAll('model'),
          detections: Number(values.get('detections')),
          generations: Number(values.get('generations')),
          downloads: values.has('downloads'),
          confirmed: true,
        }
    try {
      const saved = await request<{ pid: string; order?: string }>(
        '/entitlements?pid=' + encodeURIComponent(pid),
        data,
      )
      setResult(
        saved.order
          ? '对应对公订单编号 ' + saved.order + '。请在企业工作台核对原始状态并完成后续核销。'
          : '已保存本期合同权益。',
      )
      await read(saved.pid)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="sales-home">
      <header>
        <a href="/">返回工作台</a>
        {state?.admin && <a href="/sales">销售管理</a>}
      </header>
      <h1>服务与合同权益</h1>
      <p>检测和生成按实际预占请求计量，包含待核账和重试。平台授权、预算和证据使用权限仍需单独核对。</p>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">正在更新…</p>}
      {result && <p role="status">{result}</p>}
      {state && (
        <fieldset disabled={busy}>
          {p ? (
            <>
              <label>
                当前企业
                <select
                  value={p.pid}
                  onChange={(e) => {
                    setResult('')
                    void read(e.target.value)
                  }}
                >
                  {state.available.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <h2>
                {planByTier(p.tier).name} · {p.notice}
              </h2>
              <p>
                {p.startedAt && p.expiresAt
                  ? fmt(p.startedAt, true) + ' 至 ' + fmt(p.expiresAt, true)
                  : '请核对订单与收款记录'}
              </p>
              <p>
                {p.current
                  ? '合同权益生效中'
                  : p.required
                    ? '合同权益尚未核准或已失效，当前受限'
                    : '历史兼容模式，尚未按合同拦截。'}
              </p>
              <dl>
                <div>
                  <dt>每轮题数上限</dt>
                  <dd>{p.questionLimit}</dd>
                </div>
                <div>
                  <dt>本期检测请求</dt>
                  <dd>
                    {p.used?.detection ?? '—'} / {p.current ? g?.detections : '—'}
                  </dd>
                </div>
                <div>
                  <dt>本期模型生成</dt>
                  <dd>
                    {p.used?.generation ?? '—'} / {p.current ? g?.generations : '—'}
                  </dd>
                </div>
                <div>
                  <dt>报告下载权益</dt>
                  <dd>{p.current ? (g?.downloads ? '允许' : '关闭') : '未核准'}</dd>
                </div>
              </dl>
              <p>
                已核准的检测平台　
                {p.current && g?.models.length ? g.models.map((m) => platformNames[m]).join('、') : '暂无'}
              </p>
              {state.admin && (
                <details>
                  <summary>核准合同权益 · 当前版本 {g?.revision ?? 0}</summary>
                  <p>
                    填写整个服务期的总额度。同档续费时核对原有用量和新增额度。未收款、到期或暂停的企业不能核准。
                  </p>
                  <form onSubmit={(e) => void submit(e, false)}>
                    <label>
                      检测请求总额（次）
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        required
                        name="detections"
                        disabled={trial}
                        defaultValue={trial ? 0 : (g?.detections ?? 0)}
                      />
                    </label>
                    <label>
                      生成请求总额（次）
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        required
                        name="generations"
                        disabled={trial}
                        defaultValue={trial ? 0 : (g?.generations ?? 0)}
                      />
                    </label>
                    {platforms.map((m) => (
                      <label className="sales-due" key={m}>
                        <input
                          type="checkbox"
                          name="model"
                          value={m}
                          disabled={trial}
                          defaultChecked={!trial && g?.models.includes(m)}
                        />
                        {platformNames[m]}
                      </label>
                    ))}
                    <label className="sales-due">
                      <input type="checkbox" name="downloads" defaultChecked={g?.downloads} />
                      允许下载报告
                    </label>
                    <button className="sales-primary" disabled={p.status !== 'active' || !p.expiresAt}>
                      确认本期权益
                    </button>
                  </form>
                </details>
              )}
            </>
          ) : (
            <p>目前没有可访问的企业。</p>
          )}
          {state.admin && (
            <details>
              <summary>从已获授权的咨询转为企业与对公订单</summary>
              <p>
                请先核实企业身份。新档案仅采用企业名称，联系方式及跟进记录不写入企业档案。同一申请重复提交只返回原订单。
              </p>
              <form onSubmit={(e) => void submit(e, true)}>
                <label>
                  线索编号
                  <input required name="lead" maxLength={128} />
                </label>
                <label>
                  建档方式
                  <select name="destination">
                    {p && <option value="existing">匹配上方选中的企业</option>}
                    <option value="new">新建企业（重名时暂停）</option>
                  </select>
                </label>
                <label>
                  套餐
                  <select name="tier" defaultValue="standard">
                    {membershipPlans.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  周期（每月 30 天）
                  <select name="months">
                    {billingMonthOptions.map((x) => (
                      <option key={x.months} value={x.months}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  合同额（元）
                  <input name="amount" type="number" min="0" max="1000000" step="0.01" required />
                </label>
                <button className="sales-primary">建档并创建待核销订单</button>
              </form>
            </details>
          )}
        </fieldset>
      )}
    </main>
  )
}
