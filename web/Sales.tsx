import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SalesBoard } from '../server/sales'
import { fmt, localInput, request } from './api'
import './sales.css'

type Lead = SalesBoard['leads'][number]
type Overview = NonNullable<SalesBoard['overview']>
type Note = { created: number; author: string; stage: string; body: string }
type Command = (input: Record<string, unknown>, question?: string) => Promise<boolean>

const money = (fen: number | null) => (fen == null ? '—' : '¥' + (fen / 100).toFixed(2))
const percent = (rate: number | null) => (rate == null ? '—' : rate + '%')
const label = (e: unknown) => (e instanceof Error ? e.message : '操作失败，请刷新重试')
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  const data = new FormData(e.currentTarget)
  return (name: string) => String(data.get(name) ?? '').trim()
}
function Metrics({
  board,
  save,
  reviewPage,
}: {
  board: Overview
  save: Command
  reviewPage: (page: number) => void
}) {
  const { funnel, contacts, sources, ledger, spending, members, orders, outcomes } = board
  const groups: [string, [string, string | number][]][] = [
    [
      '近24小时新访客',
      [
        ['访问人数', funnel.visits],
        ['发起诊断', funnel.started],
        ['完成诊断', funnel.finished],
        ['有效报告', funnel.reports],
        ['留资人数', funnel.submitted],
        ['留资转化率', percent(board.conversion)],
      ],
    ],
    [
      '授权期内的咨询',
      [
        ['线索数', contacts.total],
        ['有意向及后续', contacts.qualified],
        ['有跟进记录', contacts.followed],
        ['已核销合同', contacts.signed],
        ['跟进率', percent(board.followRate)],
        ['核销转化率', percent(board.signedRate)],
      ],
    ],
    [
      '客户与服务',
      [
        ['近30天新项目', board.added],
        ['服务中', members.active],
        ['已到期', members.ended],
        ['30天内到期', members.due],
        ['付费项目', ledger.paying],
        ['多次付费项目', board.renewals],
        ['累计确认续费项目', outcomes.renewed ?? '—'],
        ['续费待核实订单', outcomes.orderCheck],
        ['当前确认流失项目', outcomes.lost ?? '—'],
        ['到期后重新联系', outcomes.recontact ?? '—'],
        ['到期待核实项目', outcomes.expiryCheck],
      ],
    ],
    [
      '对公账务累计',
      [
        ['已核销订单额', money(ledger.booked)],
        ['累计收款', money(ledger.received)],
        ['确认退款', money(ledger.refunds)],
        ['项目接口成本', money(spending.api)],
        ['服务成本', money(ledger.service)],
        ['交付毛利估算', money(board.gross)],
      ],
    ],
  ]
  return (
    <details className="sales-metrics">
      <summary>经营概览与财务核对</summary>
      {groups.map(([group, items]) => (
        <section key={group}>
          <h3>{group}</h3>
          <dl>
            {items.map(([name, number]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{number}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p>
        访客以访问凭据去重，仅统计近 24
        小时新访客。按产出时统计，完成诊断须三题均完成，有效报告至少有一道有效回答。授权撤回或证据变化后以详情页可查状态为准。成交口径以关联且已核销的订单为准。
      </p>
      <p>渠道分布　{sources.map((s) => s.channel + ' ' + s.count).join('　') || '尚无记录'}</p>
      <p>
        待核对接口费用 {spending.pending} 笔，退款 {ledger.unresolved}{' '}
        笔。缺少核对信息时显示「—」。交付毛利按累计收款扣减已确认退款、项目接口、访客检测及服务成本估算，不含其他获客支出与税费。重复付费不等同于续费，服务到期不直接视作流失。
      </p>
      <details>
        <summary>续费与到期跟进 · {outcomes.total} 项</summary>
        <p>
          累计续费按人工核对的对公订单、按项目去重。当前到期结论取平台管理员最近一次核实。退款、服务期变化后按有效依据重算。未核实项单列，缺少依据显示「—」。
        </p>
        <p>请核对合同与收款。仅在有合法联系依据时登记重新联系，系统不会主动发送消息。</p>
        {outcomes.rows.map(({ pid, kind, item, basis, revision, decision, company, stamp, amount }) => (
          <form
            key={[pid, kind, item, basis, revision].join('/')}
            onSubmit={(e) => {
              const value = fields(e)('decision')
              void save(
                { op: 'decide', pid, kind, item, basis, revision, decision: value },
                '已核对 ' + company + ' 的记录，确认登记「' + value + '」？',
              )
            }}
          >
            <strong>
              {company} · {kind === 'order' ? '已核销 ' + money(amount) : '已到期'} · {fmt(stamp)}
            </strong>
            <small>
              项目 {pid}　{kind === 'order' ? '本单 ' + item + '，上一笔 ' + basis : ''}
            </small>
            <label>
              当前结论 · {decision ?? '待核实'}
              <select name="decision" required defaultValue="">
                <option value="" disabled>
                  请选择核实结果
                </option>
                {(kind === 'order' ? ['续费', '其他付款'] : ['流失', '重新联系']).map((value) => (
                  <option key={value} disabled={decision === value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <button>保存核实结果</button>
          </form>
        ))}
        {!outcomes.total && <p>暂无符合核实条件的到期项目或后续订单。</p>}
        {outcomes.total > 12 && (
          <div className="sales-actions">
            <button disabled={outcomes.page <= 1} onClick={() => reviewPage(outcomes.page - 1)}>
              上一组
            </button>
            <span>第 {outcomes.page} 组</span>
            <button
              disabled={outcomes.page * 12 >= outcomes.total}
              onClick={() => reviewPage(outcomes.page + 1)}
            >
              下一组
            </button>
          </div>
        )}
      </details>
      <details>
        <summary>未来 30 天到期项目</summary>
        {board.renew.length ? (
          board.renew.map((x, i) => (
            <p key={i}>
              {x.name}　{fmt(x.due)}
            </p>
          ))
        ) : (
          <p>暂无到期提醒。</p>
        )}
      </details>
      <details>
        <summary>核对服务成本与退款（待核优先，最多 50 笔）</summary>
        <p>此处只登记对账结果。请在企业工作台先核对合同、收款和退款状态。不会发起支付或真实退款。</p>
        {!orders.length && <p>没有已核销的订单。</p>}
        {orders.map((o) => (
          <form
            key={o.id}
            onSubmit={(e) => {
              const get = fields(e)
              void save(
                {
                  op: 'ledger',
                  order: o.id,
                  cost: Math.round(Number(get('cost')) * 100),
                  receipt: get('receipt'),
                },
                '确认已核对公司账本，并保存这笔成本与退款信息？',
              )
            }}
          >
            <strong>
              {o.company} · {o.status === 'paid' ? '已收款' : '已登记退款'} {money(o.amount)}
            </strong>
            <small>{o.id}</small>
            <label>
              服务成本（元，不含接口）
              <input
                required
                type="number"
                name="cost"
                min="0"
                max="1000000"
                step="0.01"
                defaultValue={o.cost == null ? '' : o.cost / 100}
              />
            </label>
            {o.status === 'refunded' && !o.reconciled && (
              <label>
                退款凭证编号
                <input required name="receipt" minLength={3} maxLength={80} />
              </label>
            )}
            <button>确认核对</button>
          </form>
        ))}
      </details>
    </details>
  )
}

function Team({ board, save }: { board: SalesBoard; save: Command }) {
  return (
    <details>
      <summary>销售账号与密钥维护</summary>
      <form
        autoComplete="off"
        onSubmit={async (e) => {
          const form = e.currentTarget
          const get = fields(e)
          if (
            await save(
              {
                op: 'create',
                username: get('username'),
                displayName: get('name'),
                password: String(new FormData(form).get('password')),
              },
              '确认给该员工开通独立销售账号？',
            )
          )
            form.reset()
        }}
      >
        <label>
          登录账号
          <input name="username" required minLength={3} maxLength={64} />
        </label>
        <label>
          姓名或称呼
          <input name="name" required maxLength={64} />
        </label>
        <label>
          初始密码
          <input
            type="password"
            autoComplete="new-password"
            name="password"
            required
            minLength={12}
            maxLength={200}
          />
        </label>
        <button>创建销售账号</button>
      </form>
      {board.sellers.map((s) => (
        <p key={s.id}>
          {s.displayName} · {s.username}　
          <button
            type="button"
            onClick={() =>
              void save({ op: 'disable', owner: s.id }, '确认停用此账号、注销会话并将线索退回待分配？')
            }
          >
            停用
          </button>
        </p>
      ))}
      <p>先由运维注入新旧两把咨询密钥，再执行分批轮换。请先做好受控备份。</p>
      <button
        type="button"
        onClick={() => void save({ op: 'rotate' }, '确认已核对新旧密钥和备份，开始轮换本批公开咨询？')}
      >
        轮换本批咨询密钥
      </button>
    </details>
  )
}

function Follow({ lead, board, save }: { lead: Lead; board: SalesBoard; save: Command }) {
  const [notes, setNotes] = useState<Note[]>()
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const { id, revision } = lead
  const intent = useRef(0)
  useEffect(() => {
    ++intent.current
    setPhone('')
    setNotes(undefined)
  }, [board])
  useEffect(() => {
    const hide = () => {
      ++intent.current
      setPhone('')
      setNotes(undefined)
    }
    const timer = window.setTimeout(hide, 30000)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [phone, notes])
  async function read(op: 'reveal' | 'history') {
    if (op === 'reveal' && !window.confirm('仅用于本次授权咨询。查看会记录到审计日志，确认查看？')) return
    const seq = ++intent.current
    setError('')
    setPhone('')
    setNotes(undefined)
    try {
      const result = await request<{ phone?: string; notes?: Note[] }>('/sales', {
        id,
        revision,
        op,
        confirmed: true,
      })
      if (document.hidden || seq !== intent.current) return
      setPhone(result.phone ?? '')
      setNotes(result.notes)
    } catch (e) {
      if (seq === intent.current) setError(label(e))
    }
  }
  return (
    <section className="sales-detail">
      <h3>{lead.company}</h3>
      <p>
        {lead.channel} · {lead.stage} · 申请于 {fmt(lead.created, true)}，授权至 {fmt(lead.expires, true)}
      </p>
      {lead.refunded ? <p>所关联的订单已登记退款，请核对跟进状态。</p> : null}
      <div className="sales-actions">
        <b>{phone || lead.masked}</b>
        <button onClick={() => (phone ? setPhone('') : void read('reveal'))}>
          {phone ? '隐藏电话' : '查看电话'}
        </button>
        <button onClick={() => (notes ? setNotes(undefined) : void read('history'))}>
          {notes ? '收起记录' : '查看跟进记录'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {notes && (
        <div>
          {!notes.length && <p>暂无跟进记录。</p>}
          {notes.map((n, i) => (
            <p key={i}>
              <b>
                {n.author} · {n.stage}
              </b>
              　{fmt(n.created, true)}
              <br />
              {n.body}
            </p>
          ))}
        </div>
      )}
      {board.admin && (
        <form
          onSubmit={(e) => {
            const get = fields(e)
            void save({ op: 'assign', id, revision, owner: get('owner') })
          }}
        >
          <label>
            销售负责人
            <select name="owner" required defaultValue={lead.owner ?? ''}>
              <option value="">选择销售账号</option>
              {board.sellers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.displayName} · {s.username}
                </option>
              ))}
            </select>
          </label>
          <button disabled={!board.sellers.length}>保存分配</button>
          {!board.sellers.length && <p>请先在销售账号管理中创建账号。</p>}
        </form>
      )}
      <form
        onSubmit={(e) => {
          const get = fields(e)
          const time = get('due')
          void save({
            op: 'follow',
            id,
            revision,
            stage: get('stage'),
            note: get('note'),
            reminder: time ? Date.parse(time + ':00+08:00') : null,
          })
        }}
      >
        <label>
          跟进阶段
          <select name="stage" defaultValue={lead.stage}>
            {board.stages.map((s) => (
              <option
                key={s}
                value={s}
                disabled={!lead.linked && ['已签约', '已成交', '待续费'].includes(s)}
              >
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          下次提醒（北京时间）
          <input
            name="due"
            type="datetime-local"
            defaultValue={lead.reminder && lead.reminder > board.now ? localInput(lead.reminder) : ''}
          />
        </label>
        <label className="sales-wide">
          跟进内容
          <textarea
            name="note"
            required
            maxLength={500}
            placeholder="只记沟通结果和下一步，不填联系方式或凭据"
          />
        </label>
        <button className="sales-primary">保存跟进</button>
      </form>
      {board.admin && (
        <details>
          <summary>合同归属与隐私申请</summary>
          <p>在企业工作台创建对公订单，核对签约主体和合同后再关联。核销后用原编号再次确认成交。</p>
          <form
            onSubmit={(e) => {
              const get = fields(e)
              void save(
                { op: 'link', id, revision, order: get('order') },
                '已人工核实签约主体及合同？关联后无法自行改绑。',
              )
            }}
          >
            <label>
              对公订单编号
              <input name="order" required maxLength={160} />
            </label>
            <button>绑定或核验订单</button>
          </form>
          <button
            onClick={() =>
              void save(
                { op: 'erase', id, revision },
                '确认已核实本人申请并删除这条咨询与跟进内容？操作不可撤销，原订单保留。',
              )
            }
          >
            按申请删除本条咨询
          </button>
        </details>
      )}
    </section>
  )
}

const initial = { reviewPage: '1', text: '', stage: '', due: '0', page: '1' }
export default function Sales() {
  const [board, setBoard] = useState<SalesBoard>()
  const [filter, setFilter] = useState(initial)
  const [current, setCurrent] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const writing = useRef(false)
  async function load(query: typeof initial) {
    const seq = ++sequence.current
    setBusy(true)
    setError('')
    try {
      const result = await request<SalesBoard>('/sales?' + new URLSearchParams(query))
      if (seq === sequence.current) {
        setBoard(result)
        setFilter(query)
      }
    } catch (e) {
      if (seq === sequence.current) {
        setBoard(undefined)
        setError(label(e))
      }
    } finally {
      if (seq === sequence.current) setBusy(false)
    }
  }
  useEffect(() => {
    void load(initial)
    const conceal = () => {
      if (document.hidden) {
        ++sequence.current
        setCurrent('')
        setBoard(undefined)
        setFilter(initial)
      } else if (!writing.current) void load(initial)
    }
    document.addEventListener('visibilitychange', conceal)
    return () => {
      ++sequence.current
      document.removeEventListener('visibilitychange', conceal)
    }
  }, [])
  useEffect(() => {
    if (!board || busy) return
    const seq = sequence.current
    let current = true
    let pending = false
    const valid = () => current && seq === sequence.current && !writing.current && !document.hidden
    function clearView(message: string) {
      if (!valid()) return
      ++sequence.current
      setCurrent('')
      setBoard(undefined)
      setFilter(initial)
      setError(message)
    }
    // 只核对当前会话与可见范围。权限没变时保留未提交的跟进草稿。
    const timer = window.setInterval(async () => {
      if (!valid() || pending) return
      pending = true
      try {
        const next = await request<{ allowed: boolean; admin: boolean }>('/sales/access', {
          actor: board.actor,
          ids: board.leads.map((row) => row.id),
        })
        if (!valid()) return
        if (!next.allowed || next.admin !== board.admin) {
          clearView('账号或可查看的咨询列表已变化，请刷新后核对。')
        }
      } catch {
        clearView('无法确认当前查看权限，已隐藏咨询信息。请重新连接并刷新。')
      } finally {
        pending = false
      }
    }, 15000)
    return () => {
      current = false
      window.clearInterval(timer)
    }
  }, [board, busy])
  const save: Command = async (post, question) => {
    if (writing.current || (question && !window.confirm(question))) return false
    writing.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await request<{ remaining?: number }>('/sales', { ...post, confirmed: !!question })
      setMessage(result.remaining == null ? '已保存' : '待轮换记录还有 ' + result.remaining + ' 条')
      if (!document.hidden) await load(filter)
      return true
    } catch (e) {
      setError(label(e))
      return false
    } finally {
      setBusy(false)
      writing.current = false
    }
  }
  async function switchAccount() {
    if (busy || writing.current) return
    ++sequence.current
    writing.current = true
    setBusy(true)
    setError('')
    setMessage('')
    setCurrent('')
    setBoard(undefined)
    setFilter(initial)
    try {
      await request('/logout', {})
      location.replace('/login')
    } catch {
      writing.current = false
      setBusy(false)
      setError('未能确认退出登录。请检查网络，重新切换账号后再离开。')
    }
  }
  const selected = board?.leads.find((l) => l.id === current)
  return (
    <main className="sales-home">
      <header>
        <div>
          <a href="/">基连互动</a> / 销售工作台
        </div>
        <div>
          {board?.user}　
          <button onClick={() => void load(filter)} disabled={busy}>
            刷新
          </button>
          <button onClick={() => void switchAccount()} disabled={busy}>
            切换账号
          </button>
        </div>
      </header>
      <h1>{board?.admin ? '销售管理' : '我的客户咨询'}</h1>
      <p>仅供授权人工复核，联系方式默认隐藏。跟进提醒只在此处显示，不自动联系客户。</p>
      <div className="sales-notice" aria-live="polite">
        {error ? <p role="alert">{error}</p> : busy ? '正在更新…' : message}
      </div>
      {board && (
        <fieldset disabled={busy}>
          {board.overview && (
            <Metrics
              board={board.overview}
              save={save}
              reviewPage={(page) => void load({ ...filter, reviewPage: String(page) })}
            />
          )}
          {board.admin && <Team board={board} save={save} />}
          <form
            className="sales-filter"
            onSubmit={(e) => {
              const get = fields(e)
              if (/1[3-9]\d{9}|@/.test(get('text'))) {
                setError('仅按企业名称或线索编号筛选')
                return
              }
              setCurrent('')
              void load({ ...initial, text: get('text'), stage: get('stage'), due: get('due') || '0' })
            }}
          >
            <label>
              搜索线索
              <input
                name="text"
                defaultValue={filter.text}
                maxLength={100}
                placeholder="企业名称或线索编号"
              />
            </label>
            <label>
              筛选阶段
              <select name="stage" defaultValue={filter.stage}>
                <option value="">全部阶段</option>
                {board.stages.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="sales-due">
              <input type="checkbox" name="due" value="1" defaultChecked={filter.due === '1'} />
              只看已到提醒时间
            </label>
            <button className="sales-primary">查询</button>
          </form>
          <h2>咨询列表 · {board.total}</h2>
          {!board.leads.length && <p>暂无符合条件的线索。您可以稍后刷新或调整筛选。</p>}
          <div className="sales-split">
            <div>
              {board.leads.map((l) => (
                <button
                  className="sales-row"
                  key={l.id}
                  aria-pressed={l.id === current}
                  onClick={() => setCurrent(current === l.id ? '' : l.id)}
                >
                  <strong>{l.company}</strong>
                  <span>{l.stage}</span>
                  <small>
                    {l.id} · {l.channel} · {l.masked}
                  </small>
                  {board.admin && (
                    <small>
                      负责人 · {board.sellers.find((s) => s.id === l.owner)?.displayName || '待分配'}
                      {l.duplicate ? '　同一企业与电话有重复申请' : ''}
                    </small>
                  )}
                  {l.reminder && (
                    <small>
                      {l.reminder <= board.now ? '到期提醒' : '下次联系'} · {fmt(l.reminder, true)}
                    </small>
                  )}
                  {l.due && <small>服务到期 · {fmt(l.due)}</small>}
                </button>
              ))}
            </div>
            {selected ? (
              <Follow
                key={selected.id + ':' + selected.revision}
                lead={selected}
                board={board}
                save={save}
              />
            ) : (
              <p>点选线索查看详情，电话和跟进记录仅临时显示。</p>
            )}
          </div>
          <div className="sales-actions">
            <button
              disabled={board.page <= 1}
              onClick={() => void load({ ...filter, page: String(board.page - 1) })}
            >
              上一页
            </button>
            <span>第 {board.page} 页</span>
            <button
              disabled={board.page * 25 >= board.total}
              onClick={() => void load({ ...filter, page: String(board.page + 1) })}
            >
              下一页
            </button>
          </div>
        </fieldset>
      )}
    </main>
  )
}
