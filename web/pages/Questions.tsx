import { WordbankReview } from './WordbankReview'
import { ideasFor } from '../../shared/editorial'
import { Renewals } from '../components/Renewals'
import { RoundChooser } from '../components/Measurement'
import { useState, useEffect, useMemo } from 'react'
import { ArrowRight, Download, FileUp, ListChecks, Plus, Search, Sparkles } from 'lucide-react'
import { questionStates, keywordTypes, reviewIndex, similar, type QState } from '../../shared/questions'
import { platformNames, entries } from '../../shared/coverage'
import type { Question } from '../../server/services/questions'
import { useApp, fmt } from '../api'
import {
  Action,
  Alert,
  Button,
  Card,
  CheckBox,
  Choice,
  Empty,
  Field,
  Form,
  KV,
  Modal,
  Tag,
  Title,
} from '../components/UI'
import { MaterialForm } from './Research'

export function Status({ value }: { value: QState }) {
  return (
    <Tag
      tone={
        ['frozen', 'confirmed'].includes(value)
          ? 'good'
          : value === 'ready'
            ? 'info'
            : ['candidate', 'pending'].includes(value)
              ? 'warn'
              : ''
      }
    >
      {questionStates[value]}
    </Tag>
  )
}
export function QuestionDrawer({
  q,
  close,
  jump,
}: {
  q: Question
  close: () => void
  jump: (id: string) => void
}) {
  const {
    state: { materials, questions, history, consents, renewals },
    ops,
    client,
    route,
    act,
  } = useApp()
  const m = materials.find((m) => m.id === q.demand)
  const demands = materials.filter((m) => m.kind === 'demand')
  const inReview = renewals.some(
    (r) => r.status === 'pending' && (r.original === q.qid || r.replacement === q.qid),
  )
  const variants = questions.filter((item) => item.parent === q.qid)
  const [adding, set] = useState(false)
  const others = questions.filter(
    (x) => x.qid !== q.qid && !['retired', 'excluded', 'variant'].includes(x.status),
  )
  const review = useMemo(
    () =>
      ops && ['candidate', 'pending'].includes(q.status) ? reviewIndex(questions).get(q.qid) : undefined,
    [ops, questions, q.status, q.qid],
  )
  const peers = review?.filter((x) => x.qid !== q.qid) ?? []
  const reviewed = review?.map(({ qid, demand }) => ({ qid, demand }))
  const primary = peers.find((x) => x.confirmedAt) ?? peers.find((x) => x.demand) ?? peers[0]
  const peerIds = new Set(peers.map((x) => x.qid))
  const sources = new Map(demands.map((d) => [d.id, d]))
  const near = others.filter((x) => !peerIds.has(x.qid) && similar(q.signature, x.signature))
  const trigger = (action: string, data = {}) =>
    act('词条处理', { qid: q.qid, entry: route.entry, action, ...data })
  return (
    <Modal drawer title={q.qid + ' · ' + q.topic} close={close}>
      <div>
        <div className="row">
          <Status value={q.status} />
          <Tag>{q.kind}</Tag>
          {q.keyword && <Tag>{q.keyword}</Tag>}
        </div>
        <h2 style={{ marginTop: 14 }}>{q.text}</h2>
      </div>
      <KV
        data={{
          提问人: q.audience || '待补充',
          关注决策: q.intent || q.topic,
          自然点名:
            q.original['是否自然需要点名企业'] ||
            (q.kind === '选购题' ? '可能需要供应商名称' : '通常无需点名企业'),
          计划入口: entries[route.entry] + ' · ' + Object.values(platformNames).join(' / '),
          处理说明: q.reason,
          确认时间: fmt(q.confirmedAt, true),
        }}
      />
      {q.parent && (
        <Button onClick={() => jump(q.parent!)}>
          归入 {q.parent} · 查看主问题
          <ArrowRight />
        </Button>
      )}
      {!!variants.length && (
        <div>
          <h3>不计数的变体 · {variants.length}</h3>
          {variants.map((v) => (
            <div key={v.qid}>
              <Button className="link wrap" onClick={() => jump(v.qid)}>
                {v.text} · {v.qid}
              </Button>
            </div>
          ))}
        </div>
      )}
      {q.original['变体'] && !variants.length && (
        <span className="muted">原表建议变体 · {q.original['变体']}（不计数）</span>
      )}
      {q.status !== 'variant' && q.status !== 'excluded' && (
        <>
          <h3>需求依据</h3>
          {m ? (
            <div className="box">
              <b>{m.content}</b>
              <KV
                data={{
                  资料编号: m.id,
                  来源: m.category + ' · ' + m.locator,
                  原始时间: fmt(m.occurred, true),
                  样本口径: m.unit + ' · ' + m.dedup,
                  授权: m.permission,
                }}
              />
            </div>
          ) : (
            <Alert>
              尚无可核验需求。请查找{q.original['建议查验的需求资料'] || '脱敏咨询、采购资料或公开提问'}
              ，不能据此安排发文。
            </Alert>
          )}
          {ops && ['candidate', 'pending'].includes(q.status) && (
            <>
              {demands.length > 0 && (
                <Form submit={(v) => trigger('link', v)} label="关联已有依据">
                  <Field
                    name="demand"
                    label="选择需求资料"
                    defaultValue={q.demand}
                    options={Object.fromEntries(
                      demands.map((m) => [m.id, m.locator + ' · ' + m.content.slice(0, 32)]),
                    )}
                  />
                </Form>
              )}
              <Button className={m ? '' : 'primary'} onClick={() => set(true)}>
                <Plus />
                补充需求依据
              </Button>
              {adding && (
                <MaterialForm
                  onlyDemand
                  close={() => set(false)}
                  done={async (id) => {
                    await trigger('link', { demand: id })
                  }}
                />
              )}
              <h3>相似问句对照</h3>
              {!!peers.length && (
                <>
                  <Alert>
                    发现 {peers.length}{' '}
                    条近义问句。同一需求请将重复项合并为变体。若决策不同，请对照下列问题说明差异。
                  </Alert>
                  {peers.map((x) => (
                    <div className="box" key={x.qid}>
                      <Button className="link wrap" onClick={() => jump(x.qid)}>
                        {x.qid} · {questionStates[x.status]} · {x.text}
                      </Button>
                      <p>{(x.demand && sources.get(x.demand)?.content) || '尚未关联需求资料'}</p>
                      {x.demand && <small>需求资料 {x.demand}</small>}
                    </div>
                  ))}
                </>
              )}
              {near.map((x) => (
                <Button key={x.qid} className="link wrap" onClick={() => jump(x.qid)}>
                  {x.qid} · {x.text}
                </Button>
              ))}
              {!near.length && !peers.length && (
                <p className="muted">未发现高度相似的问法，仍需人工核对独立意图。</p>
              )}
              {q.status === 'pending' && (
                <Form
                  key={JSON.stringify(reviewed)}
                  label="去重通过，提交客户"
                  submit={(v) =>
                    trigger('approve', {
                      reason: v.reason,
                      checked: v.checked === 'on',
                      reviewed,
                    })
                  }
                >
                  <Field
                    name="reason"
                    label={peers.length ? '与近义问句的业务差异' : '人工去重理由'}
                    hint={peers.length ? '至少 4 个字，请逐条说明独立需求和证据。' : undefined}
                    maxLength={600}
                    placeholder="说明独立的需求、客群或采购决策"
                    required
                  />
                  <CheckBox
                    name="checked"
                    required
                    label={
                      peers.length
                        ? '已逐条核对近义问句与需求依据，确认决策独立'
                        : '已确认需求依据、自然问法和业务差异'
                    }
                  />
                </Form>
              )}
              {others.length > 0 && (
                <details open={peers.length > 0 || undefined}>
                  <summary>合并为其他问题的变体</summary>
                  <Form label="合并为变体" submit={(v) => trigger('merge', v)}>
                    <Field
                      name="parent"
                      label="主问题"
                      defaultValue={primary?.qid}
                      options={Object.fromEntries(
                        [...peers, ...near, ...others].map((x) => [
                          x.qid,
                          x.qid + ' · ' + questionStates[x.status] + ' · ' + x.text,
                        ]),
                      )}
                    />
                    <Field name="reason" label="合并理由" required />
                  </Form>
                </details>
              )}
            </>
          )}
          {inReview && <Alert>已有本题相关的变更申请，请在“下期变更”中查看或处理。</Alert>}
          {!inReview &&
            ['confirmed', 'frozen'].includes(q.status) &&
            !consents.includes(q.qid) &&
            (client ? (
              <Action className="primary" run={() => trigger('confirm')}>
                追加签认 · {entries[route.entry]}
              </Action>
            ) : (
              <Alert>此入口尚未获客户签认。</Alert>
            ))}
          {!inReview &&
            q.status === 'ready' &&
            (client ? (
              <>
                <Form label="确认纳入监测" submit={() => trigger('confirm')}>
                  <CheckBox
                    name="consent"
                    label="已核对需求、原问和入口，确认这是独立词条。签认后不能删除。"
                    required
                  />
                </Form>
                <details>
                  <summary>退回运营补充</summary>
                  <Form label="退回" submit={(v) => trigger('return', v)}>
                    <Field name="reason" label="说明" required />
                  </Form>
                </details>
              </>
            ) : (
              <Alert kind="info">已完成去重，等待客户账号签认。</Alert>
            ))}
        </>
      )}
      {ops && q.status === 'variant' && (
        <details>
          <summary>存在实质业务差异？申请拆分</summary>
          <Form label="拆分并重新验证" submit={(v) => trigger('split', v)}>
            <Field label="独立需求说明" name="reason" required />
          </Form>
        </details>
      )}
      {Object.keys(q.original).length > 0 && (
        <details>
          <summary>原始候选资料</summary>
          <KV data={q.original} />
        </details>
      )}
      <details>
        <summary>处理记录</summary>
        {history
          .filter((h) => h.qid === q.qid)
          .map((h, i) => (
            <div className="list-row" key={i}>
              <div>
                {h.action} · {h.reason}
                <small>
                  {h.displayName} · {fmt(h.created, true)}
                </small>
              </div>
            </div>
          ))}
      </details>
    </Modal>
  )
}

function Candidate({ close, done }: { close: () => void; done: (s: string) => void }) {
  const {
    act,
    state: { project: p },
  } = useApp()
  const ideas = ideasFor(p)
  const [idea, set] = useState<(typeof ideas)[number]>()
  return (
    <Modal title="添加候选问题" close={close}>
      {ideas.length > 0 && (
        <details>
          <summary>
            <Sparkles size={16} /> 从档案生成探索问题
          </summary>
          <p className="muted">本地规则建议，未验证。请检查是否包含企业暗示。</p>
          <div className="stack tight">
            {ideas.map((x) => (
              <Button
                key={x.type}
                className="link wrap"
                onClick={(e) => {
                  set(x)
                  e.currentTarget.closest('details')!.open = false
                }}
              >
                {x.type} · {x.text}
              </Button>
            ))}
          </div>
        </details>
      )}
      <Form
        key={idea?.type}
        label="添加候选"
        cancel={close}
        submit={async (v) => {
          const id = await act('添加候选', {
            ...v,
            qid: v.qid || undefined,
            keyword: [v.keywordType, v.keyword].filter(Boolean).join(' · '),
            original: idea ? { 生成方式: '本地档案规则 · 尚需真实需求验证' } : {},
          })
          done(id)
        }}
      >
        <Field
          name="text"
          label="自然问句"
          defaultValue={idea?.text}
          required
          rows={2}
          placeholder="不要提前写入企业名称、网址或指向性暗示"
        />
        <div className="grid2">
          <Field name="qid" label="问题编号" placeholder="留空自动分配" />
          <Field name="kind" label="问题类型" defaultValue={idea?.kind} options={['知识题', '选购题']} />
          <Field name="topic" label="主题" defaultValue={idea?.topic} required />
          <Field name="audience" label="谁会提问" defaultValue={p.audience} required />
          <Field name="keywordType" label="关键词类型" defaultValue={idea?.type} options={keywordTypes} />
          <Field name="keyword" label="核心关键词" defaultValue={idea?.keyword} />
        </div>
        <Field name="intent" label="要做的决策或实际场景" defaultValue={idea?.intent} />
      </Form>
    </Modal>
  )
}
export function Questions() {
  const {
    state: { questions, counts: c, project: p, trial, renewals },
    go,
    client,
    ops,
    route,
    act,
  } = useApp()
  const [mode, set] = useState(route.focus),
    [search, find] = useState(''),
    [limit, show] = useState(100),
    [status, choose] = useState('all'),
    [topic, group] = useState('all')
  useEffect(() => {
    set(route.focus)
  }, [route.focus])
  useEffect(() => show(100), [search, status, topic])
  const close = () => set('')
  const pending = renewals.filter((r) => r.status === 'pending').length
  const q = questions.find((x) => x.qid === mode)
  const shown = questions.filter(
    (x) =>
      (status === 'all' ||
        x.status === status ||
        (status === 'accepted' && ['confirmed', 'frozen'].includes(x.status))) &&
      (topic === 'all' || x.topic === topic) &&
      [x.qid, x.text, x.keyword].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )
  return (
    <>
      <Title
        title={client ? '词单签认' : '智能词库'}
        sub={`已纳入 ${c.confirmed} / ${p.target}，待补 ${Math.max(0, p.target - c.confirmed)} 条。变体与未签认的问题不计入验收。`}
      >
        {(renewals.length > 0 || (ops && c.confirmed > 0)) && (
          <Button onClick={() => set('@renewals')}>
            下期变更{pending ? ' · ' + pending + ' 待处理' : ''}
          </Button>
        )}
        {client && c.ready > 0 && (
          <Button className="primary" onClick={() => set('@confirm')}>
            批量签认
          </Button>
        )}
        {!!trial.length && (
          <Button onClick={() => set('@trial')}>
            <ListChecks />
            试问预览
          </Button>
        )}
        {ops && (
          <>
            <Button onClick={() => go('wordbank')}>批量词库</Button>
            <Button onClick={() => set('@import')}>
              <FileUp />
              导入候选
            </Button>
            <Button className="primary" onClick={() => set('@add')}>
              <Plus />
              手工建题
            </Button>
          </>
        )}
      </Title>
      <RoundChooser />
      <div className="grid4 stats">
        {[
          ['all', '全部记录', c.total],
          ['variant', '不计数变体', c.variants],
          ['ready', '待客户选择', c.ready],
          ['accepted', '已纳入监测', c.confirmed],
        ].map(([k, l, n]) => (
          <button
            className={'card ' + (status === k ? 'highlight' : '')}
            key={k}
            onClick={() => choose(String(k))}
          >
            <small>{l}</small>
            <strong>{n}</strong> 条
          </button>
        ))}
      </div>
      <Card
        title={`${c.topics} 个主题 · 选购 ${c.buying} / 知识 ${c.knowledge}`}
        extra={
          <>
            <label className="search">
              <Search />
              <input placeholder="搜索编号、问句" value={search} onChange={(e) => find(e.target.value)} />
            </label>
            <Choice
              label="主题"
              value={topic}
              change={group}
              options={{ all: '全部主题', ...Object.fromEntries(questions.map((x) => [x.topic, x.topic])) }}
            />
            <Choice
              label="状态"
              value={status}
              change={choose}
              options={{ all: '全部状态', accepted: '已纳入监测', ...questionStates }}
            />
          </>
        }
      >
        {shown.length ? (
          <div className="records">
            {shown.slice(0, limit).map((item) => (
              <button className="record question" key={item.qid} onClick={() => set(item.qid)}>
                <div className="grow">
                  <small>
                    {item.qid}　{item.topic} · {item.kind}
                  </small>
                  <strong>{item.text}</strong>
                </div>
                <Status value={item.status} />
                <ArrowRight size={16} />
              </button>
            ))}
            {shown.length > limit && (
              <Button onClick={() => show(limit + 100)}>加载更多（剩余 {shown.length - limit} 条）</Button>
            )}
          </div>
        ) : (
          <Empty
            title={c.total ? '未找到匹配问题' : '从第一条候选问题开始'}
            info="导入候选后补充需求资料并人工去重，由客户逐条签认。"
          >
            <a href="/GEO_template.csv" download>
              下载 CSV 模板
            </a>
          </Empty>
        )}
      </Card>
      {mode === '@confirm' && client && <WordbankReview close={close} done={close} />}
      {mode === '@import' && (
        <Modal title="导入候选词单" close={close}>
          <Alert kind="info">按项目和问题 ID 去重。原表建议查验的材料只作为待办，不代表已有依据。</Alert>
          <a href="/GEO_template.csv" download>
            <Download size={16} /> 下载 16 列模板（含 Q011 示例）
          </a>
          <Form
            label="导入 CSV"
            cancel={close}
            submit={async (_, form) => {
              const file = (form.elements.namedItem('file') as HTMLInputElement).files?.[0]
              if (!file || !file.name.toLowerCase().endsWith('.csv') || file.size > 1_000_000)
                throw new Error('请选择不超过 1 MB 的 CSV')
              const csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
              await act('导入候选', { csv }, '词单已导入，相同编号自动跳过')
              close()
              choose('all')
              group('all')
              find('')
            }}
          >
            <label className="field">
              UTF-8 CSV 文件
              <input type="file" name="file" accept=".csv,text/csv" required />
            </label>
          </Form>
        </Modal>
      )}
      {mode === '@trial' && (
        <Modal title={`试问预览 · ${trial.length} 条 / ${trial.length * 4} 格`} close={close}>
          <Alert kind="info">按建议顺序列出最多 6 条选购题、4 条知识题。预览不会发起检测或生成结果。</Alert>
          {trial.map((x) => (
            <div key={x.qid}>
              <b>
                {x.qid} · {x.kind}
              </b>
              <p>{x.text}</p>
              <small>{Object.values(platformNames).join('　·　')}　待试问</small>
            </div>
          ))}
        </Modal>
      )}
      {mode === '@renewals' && <Renewals close={close} />}
      {mode === '@add' && <Candidate close={close} done={set} />}
      {q && <QuestionDrawer key={q.qid} q={q} close={close} jump={set} />}
    </>
  )
}
