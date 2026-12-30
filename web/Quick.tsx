import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Building2, CircleHelp, FileSearch, Globe2, ShieldCheck } from 'lucide-react'
import type { QuickPreview, QuickResult } from '../server/quick'
import { errorText, fmt, request } from './api'
import './quick.css'

type Opening = {
  privacy: string | null
  entity: string | null
  disclosure: string | null
  industries: string[]
  enabled: boolean
  leadReady: boolean
  notice: string
}
const phases = {
  queued: '等待执行',
  running: '检测中',
  partial: '部分完成',
  complete: '检测完成',
  failed: '检测失败',
  review: '待人工复核',
}
const verdicts = { HIT: '正文提及', MISS: '正文未提及', UNKNOWN: '待核实' }
const quick = <T,>(suffix = '', data?: unknown) => request<T>('/quick' + suffix, data)
const source = new URLSearchParams(location.search).get('from')
const channel = ['小红书', '企业微信', '线下', '转介绍'].find((x) => x === source) || '官网'
const taskFromUrl = () => /^#(q[a-f0-9]{24})$/.exec(location.hash)?.[1] || ''
function Sources({ label, urls }: { label: string; urls: string[] }) {
  if (!urls.length) return <p>{label}暂无可核对链接。</p>
  return (
    <div className="q-sources">
      <strong>{label}</strong>
      {urls.map((url) => (
        <a key={url} href={url} target="_blank" rel="noopener noreferrer nofollow">
          {new URL(url).hostname + new URL(url).pathname}
        </a>
      ))}
    </div>
  )
}

function Report({ task }: { task: QuickResult }) {
  const hits = task.answers.filter((a) => a.verdict === 'HIT').length
  const pending = task.state === 'queued' || task.state === 'running'
  return (
    <section className="q-sheet" aria-label="本次初查">
      <div className="q-row">
        <h2>{task.company}</h2>
        <strong role="status">{phases[task.state]}</strong>
      </div>
      <p>
        {[task.legal, task.industry, task.specialty, task.city, task.domain, fmt(task.created, true)]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {pending && <progress value={task.answers.length} max={3} aria-label="已处理问题数" />}
      {task.note && <p className="q-alert">{task.note}</p>}
      {task.model && <p>本次模型 {task.model} · 独立新会话 · 强制联网</p>}
      {task.answers.length > 0 && (
        <p>
          计划 3 题 · 已返回 {task.answers.length} 题 · 有效 {task.valid} 题 · 待核实{' '}
          {task.answers.length - task.valid} 题。回答由 AI 生成，请核实原始来源。
        </p>
      )}
      {task.valid ? (
        <>
          <h3>
            {task.valid} 个有效回答中，{hits} 个提及了该名称
          </h3>
          <p>
            仅对照您提交的名称。可在回答中核对同行与来源，补充缺少的产品资料、公开案例或官网说明。
            本次初查无法证明排名、流量或销量变化。
          </p>
        </>
      ) : (
        <p>暂无有效回答，无法计算提及率。</p>
      )}
      {task.questions.map((q, i) => {
        const a = task.answers[i]
        return (
          <details key={q}>
            <summary>
              {q}
              <span>{a ? verdicts[a.verdict] : pending ? '待检测' : '未检测'}</span>
            </summary>
            {a ? (
              <>
                <p>{[a.source, fmt(a.at, true), a.reason].join(' · ')}</p>
                {a.body && <p className="q-answer">{a.body}</p>}
                {a.candidates.length > 0 && <p>正文出现的其他企业（待核对）　{a.candidates.join('、')}</p>}
                {a.proof && <p>{a.proof}</p>}
                <Sources label="正文引用" urls={a.citations} />
                <Sources label="检索来源" urls={a.search} />
                {a.official !== null && (
                  <p>{a.official ? '已引用所填官网域名。' : '本题已识别的引用中未见所填官网域名。'}</p>
                )}
                <p className="q-advice">{a.advice}</p>
                <small>第 {a.position} 题 · 证据核对编号</small>
                <code className="q-digest">{a.digest}</code>
              </>
            ) : (
              <p>这是待核查的问题，未收到回答。</p>
            )}
          </details>
        )
      })}
      <small>仅本浏览器可查看，{fmt(task.expires, true)} 失效。页面时间均为北京时间。</small>
    </section>
  )
}

function Consultation({ id, saved }: { id: string; saved?: string }) {
  const [phone, setPhone] = useState('')
  const [receipt, setReceipt] = useState(saved || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [withdraw, setWithdraw] = useState(false)
  async function change(revoke = false) {
    setBusy(true)
    setError('')
    try {
      const route = '/' + id + '/lead'
      if (revoke) {
        await quick(route + '/revoke', {})
        setReceipt('')
        setWithdraw(true)
      } else {
        const data = await quick<{ id: string }>(route, { contact: phone, consent: true, channel })
        setReceipt(data.id)
        setPhone('')
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="q-sheet">
      <h2>申请人工复核</h2>
      {withdraw ? (
        <p role="status">已撤回本次咨询授权。</p>
      ) : (
        <>
          {receipt ? (
            <>
              <p role="status">已收到申请。请保存线索编号 {receipt}</p>
              <p>本页有效期内可直接撤回。记录到期后，请通过页底的隐私联络方式提供编号申请撤回。</p>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void change()
              }}
            >
              <p>申请完全自愿。联系方式仅用于本次咨询，默认保存 90 天，不发送给检测模型。</p>
              <input
                aria-label="联系电话"
                type="tel"
                disabled={busy}
                inputMode="tel"
                autoComplete="off"
                pattern="1[3-9][0-9]{9}"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="请输入中国内地手机号"
              />
              <label className="q-tick">
                <input type="checkbox" required disabled={busy} />
                我同意基连互动使用我的手机号和企业名称联系我，跟进本次复核申请。
              </label>
              <button className="q-primary" disabled={busy}>
                提交复核申请
              </button>
            </form>
          )}
          {receipt && (
            <button
              className="q-link"
              disabled={busy}
              onClick={() => {
                if (confirm('撤回咨询授权并停止后续联系？')) void change(true)
              }}
            >
              撤回本次咨询授权
            </button>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

export default function Quick() {
  const [visit, setVisit] = useState(0)
  useEffect(() => {
    const change = () => setVisit((v) => v + 1)
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  return <Visit key={visit} />
}

function Visit() {
  const activeVisit = useRef(true)
  const preview = useRef(0)
  const [opening, setOpening] = useState<Opening>()
  const [company, setCompany] = useState('')
  const [plan, setPlan] = useState<QuickPreview>()
  const [task, setTask] = useState<QuickResult>()
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  const [confirmPlan, setConfirmPlan] = useState(false)
  const [retry, setRetry] = useState(false)
  const [checking, setChecking] = useState(false)
  const [wake, setWake] = useState(0)
  const id = task?.id
  const expires = task?.expires
  const receipt = (task as { receipt?: string } | undefined)?.receipt
  useEffect(() => {
    if (!id || !expires) return
    const deadline = expires
    function expire() {
      if (taskFromUrl() !== id) return
      reset()
      setCompany('')
      setMessage('初查记录已到期，请重新发起查询。')
    }
    const timer = window.setTimeout(expire, Math.max(0, expires - Date.now()))
    function revisit() {
      if (Date.now() >= deadline) return expire()
      setChecking(true)
      if (!document.hidden) {
        setRetry(false)
        setWake((x) => x + 1)
      }
    }
    document.addEventListener('visibilitychange', revisit)
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) revisit()
    }
    window.addEventListener('pageshow', restored)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', revisit)
      window.removeEventListener('pageshow', restored)
    }
  }, [id, expires])
  useEffect(() => {
    let active = true
    activeVisit.current = true
    document.title = '企业 AI 可见度初查 · 基连互动'
    void (async () => {
      try {
        const info = await quick<Opening>()
        if (!active) return
        setOpening(info)
        const id = taskFromUrl()
        if (id) {
          const result = await quick<QuickResult>('/' + id)
          if (active) setTask(result)
        }
      } catch (e) {
        if (active) {
          setMessage(errorText(e))
          setRetry(!!taskFromUrl())
        }
      } finally {
        if (active) setBusy(false)
      }
    })()
    return () => {
      activeVisit.current = false
      active = false
    }
  }, [])
  useEffect(() => {
    if (!task || busy || retry || (checking && document.hidden)) return
    if (!checking && !['running', 'queued'].includes(task.state)) return
    let active = true
    const delay = checking ? 0 : 3500
    const timer = window.setTimeout(() => {
      void quick<QuickResult>('/' + task.id)
        .then((v) => {
          if (active) {
            setTask(v)
            setChecking(false)
          }
        })
        .catch((e) => {
          if (active) {
            setMessage(errorText(e))
            setRetry(true)
            setChecking(false)
            setTask(undefined)
            setCompany('')
          }
        })
    }, delay)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [task, busy, retry, checking, wake])

  function reset() {
    history.replaceState(null, '', location.pathname + location.search)
    setMessage('')
    setTask(undefined)
    setChecking(false)
    setPlan(undefined)
    setRetry(false)
    setConfirmPlan(false)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !opening) return
    const data = Object.fromEntries(new FormData(e.currentTarget))
    const revision = ++preview.current
    setRetry(false)
    setMessage('')
    setBusy(true)
    try {
      if (!plan || !confirmPlan) {
        const draft = await quick<QuickPreview>('/preview', { ...data, company })
        if (revision !== preview.current) return
        setPlan(draft)
        setConfirmPlan(!draft.need)
      } else {
        const { industry, domain, city, legal, specialty } = plan
        const result = await quick<QuickResult>('', {
          company: plan.company,
          industry,
          legal,
          specialty,
          domain,
          city,
          consent: true,
          notice: opening.notice,
          external: opening.enabled,
        })
        if (!activeVisit.current) return
        history.replaceState(null, '', '#' + result.id)
        setTask(result)
        setPlan(undefined)
      }
    } catch (err) {
      if (revision === preview.current) setMessage(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    setMessage('')
    if (!task || !confirm('删除初查记录后无法恢复。咨询授权需先单独撤回，已发出的请求无法撤回。')) return
    setBusy(true)
    try {
      await quick('/' + task.id + '/delete', {})
      if (!activeVisit.current) return
      reset()
      setCompany('')
    } catch (e) {
      setMessage(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="quick-page">
      <div className="q-top">
        <a href="/quick">
          <Globe2 size={24} /> 基连互动
        </a>
        <a href="/login">
          企业登录 <ArrowRight size={15} />
        </a>
      </div>
      <div className="q-wrap">
        {!task && !plan && (
          <div className="q-heading">
            <strong>企业 AI 可见度初查</strong>
            <h1>
              当客户向 AI 提问时，
              <br />
              能找到你的企业吗？
            </h1>
            <p>
              {opening?.enabled
                ? '从 3 个常见采购场景出发，查看品牌提及、同行信息与 AI 引用的来源。'
                : '输入企业名称，看看客户挑选供应商时可能会问的 3 个问题。'}
            </p>
          </div>
        )}
        {message && <p role="alert">{message}</p>}
        {(!opening || retry) && !busy && (
          <button className="q-link" onClick={() => location.reload()}>
            重新连接
          </button>
        )}
        {task ? (
          <>
            {checking ? <p role="status">正在核对初查权限…</p> : <Report task={task} />}
            {(opening?.leadReady || receipt) && (
              <div hidden={checking}>
                <Consultation key={task.id + (receipt || '')} id={task.id} saved={receipt} />
              </div>
            )}
            <div className="q-row">
              <button
                className="q-link"
                onClick={() => {
                  reset()
                  setCompany('')
                }}
                disabled={busy || checking}
              >
                查询其他企业
              </button>
              <button className="q-link" onClick={remove} disabled={busy || checking}>
                删除本次初查记录
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={submit}>
            {!plan ? (
              <>
                <div className="q-field">
                  <Building2 size={22} />
                  <input
                    aria-label="企业或品牌名称"
                    value={company}
                    minLength={2}
                    maxLength={80}
                    required
                    onChange={(e) => {
                      ++preview.current
                      setCompany(e.target.value)
                    }}
                    placeholder="输入企业全称或品牌名称"
                    autoComplete="off"
                  />
                  <button className="q-primary" disabled={busy || !opening}>
                    {busy ? '准备中…' : opening?.enabled ? '免费检测' : '预览 3 个问题'}{' '}
                    <ArrowRight size={18} />
                  </button>
                </div>
                <p className="q-notice">
                  仅支持企业。请勿输入个人姓名或联系方式。先在本站确认主体，确认前不请求外部模型。
                </p>
                {opening && !opening.enabled && (
                  <p className="q-alert">自动检测暂未开放，可免费预览问题清单。</p>
                )}
                <div className="q-benefits">
                  <div>
                    <CircleHelp />
                    <h3>客户会怎么问</h3>
                    <p>从选型、对比、案例出发，问题中不预先点名。</p>
                  </div>
                  <div>
                    <FileSearch />
                    <h3>回答依据是什么</h3>
                    <p>检索来源与正文引用分开展示，缺证据就标为待核实。</p>
                  </div>
                  <div>
                    <ShieldCheck />
                    <h3>哪些地方值得改</h3>
                    <p>核对缺失的企业事实，自愿申请进一步复核。</p>
                  </div>
                </div>
              </>
            ) : (
              <section className="q-sheet">
                <button type="button" className="q-link" disabled={busy} onClick={reset}>
                  修改名称
                </button>
                <h2>{plan.company}</h2>
                {confirmPlan ? (
                  <>
                    <div className="q-row">
                      <p>
                        {[plan.legal, plan.industry, plan.specialty, plan.city, plan.domain]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <button
                        type="button"
                        className="q-link"
                        disabled={busy}
                        onClick={() => setConfirmPlan(false)}
                      >
                        修正行业或地区
                      </button>
                    </div>
                    <h3>将分别核对以下三个问题</h3>
                    <ol>
                      {plan.questions.map((q) => (
                        <li key={q}>{q}</li>
                      ))}
                    </ol>
                    <p>
                      初查仅匹配您填写的名称或全称。行业按关键词初选，地区、官网和主营细分只在本站辅助判断。
                      基连互动在本浏览器会话对应的服务端保存企业资料及初查记录 24 小时，可主动删除。
                    </p>
                    {opening?.enabled ? (
                      <p>
                        仅上方三个行业问题发给豆包助手官方接口进行联网搜索，输入和生成内容可能用于供应商技术开发。
                        检测结果由 AI 生成，请核对来源。
                      </p>
                    ) : (
                      <p>当前仅保存问题清单，无自动检测结果。</p>
                    )}
                    <label className="q-tick">
                      <input type="checkbox" required />
                      我确认主体及问题无误，有权提交公开企业资料，并同意上述处理。
                    </label>
                    <button className="q-primary" disabled={busy}>
                      {opening?.enabled ? '确认并开始检测' : '确认并保存问题清单'}
                    </button>
                  </>
                ) : (
                  <>
                    <p>{plan.need || '请核对主体资料'}</p>
                    <label>
                      所属行业
                      <select
                        disabled={busy}
                        aria-label="所属行业"
                        name="industry"
                        defaultValue={plan.industry}
                      >
                        <option value="">按名称或业务描述匹配</option>
                        {opening?.industries.map((i) => (
                          <option key={i}>{i}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      主营细分（可选）
                      <input
                        disabled={busy}
                        name="specialty"
                        defaultValue={plan.specialty}
                        placeholder="例如工业自动化"
                        maxLength={24}
                      />
                    </label>
                    <label>
                      同名企业全称（可选）
                      <input
                        disabled={busy}
                        name="legal"
                        defaultValue={plan.legal}
                        placeholder="填写品牌对应的企业全称"
                        maxLength={80}
                      />
                    </label>
                    <label>
                      所在城市
                      <input disabled={busy} name="city" defaultValue={plan.city} placeholder="例如上海" />
                    </label>
                    <label>
                      企业官网域名
                      <input
                        disabled={busy}
                        name="domain"
                        defaultValue={plan.domain}
                        placeholder="example.com"
                      />
                    </label>
                    <button className="q-primary" disabled={busy}>
                      预览检测问题
                    </button>
                  </>
                )}
              </section>
            )}
          </form>
        )}
        <footer className="q-notice">
          {opening?.entity && <p>服务提供方　{opening.entity}</p>}
          {opening?.disclosure && <p>生成式人工智能服务　{opening.disclosure}</p>}
          <p>本站通过必要的浏览器会话恢复进度，按日使用网络地址摘要限制重复提交。</p>
          初查资料保存 24 小时。自愿提交的咨询单独保存 90 天。如已申请咨询，删除初查前请先撤回。
          {opening?.privacy && <span> 查询、更正或申请删除请联系 {opening.privacy}。</span>}
        </footer>
      </div>
    </div>
  )
}
