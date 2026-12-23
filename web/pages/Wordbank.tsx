import { WordbankReview } from './WordbankReview'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, FileUp, History, Search, Sparkles } from 'lucide-react'
import { actionLabels, questionRank, questionSheet, type Batch } from '../../shared/wordbank'
import { questionStates } from '../../shared/questions'
import { fmt, useApp } from '../api'
import { Action, Button, Card, Choice, Empty, Modal, Tag, Title } from '../components/UI'
import { QuestionDrawer, Status } from './Questions'
import { BulkOperation, Expansion, Exports, ImportSheet } from './WordbankForms'
import { CareerReport, MetricStrip, Pager } from './WordbankStats'
import './wordbank.css'

type Operation = '' | 'consultation' | 'import' | 'expand' | 'history' | 'edit' | 'approve' | 'explore'
const describe = (b: Batch) =>
  b.kind === 'edit'
    ? '整理 ' + b.qids.length + ' 条'
    : '新增 ' +
      b.added +
      ' 条，含同义变体 ' +
      b.merged +
      ' 条、品牌自查 ' +
      b.blocked +
      ' 条，跳过 ' +
      b.skipped +
      ' 条'
const perPage = 25
const options = (label: string, values: string[]) => ({
  '': label,
  ...Object.fromEntries(values.filter(Boolean).map((s) => [s, s])),
})

export function Wordbank() {
  const { state, session, ops, route, go, select, act, handle, ready } = useApp()
  const { questions: all, wordbank: bank } = state
  const [op, set] = useState<Operation>(''),
    [page, turn] = useState(0)
  const [scope, group] = useState('全部问题'),
    [batch, version] = useState('')
  const [query, search] = useState(''),
    [status, match] = useState(''),
    [topic, filter] = useState(''),
    [kind, categorize] = useState('')
  const [sort, order] = useState('priority')
  const [selection, choose] = useState(new Set<string>())
  const [reviewId, inspect] = useState('')
  const reviewing = reviewId && all.find((q) => q.qid === reviewId)
  const [entering, pending] = useState(false)
  const requested = useRef(false)
  const career = !!bank.rid
  async function enter() {
    pending(true)
    try {
      const pid = bank.career || (await act('建立博百家职场演示', {}, '已建立独立演示项目'))
      select({ pid, page: 'wordbank' })
    } finally {
      pending(false)
    }
  }
  useEffect(() => {
    if (ready !== true || route.focus !== 'career' || career || !ops || !session.demo || requested.current)
      return
    requested.current = true
    void enter().catch(handle)
  }, [ready, route.focus, career, ops, session.demo])

  const ranked = useMemo(() => all.map((q) => ({ q, ...questionRank(q) })), [all])
  const independent = all.filter((q) => !['excluded', 'retired', 'variant'].includes(q.status))
  const groups: Record<string, string[]> = {
    全部问题: all.map((q) => q.qid),
    规则去重后: independent.map((q) => q.qid),
    ...(career
      ? { 高价值候选: bank.high, 首批重点: bank.focus }
      : { 同义变体: all.filter((q) => q.status === 'variant').map((q) => q.qid) }),
    已确认: all.filter((q) => ['confirmed', 'frozen'].includes(q.status)).map((q) => q.qid),
  }
  const active = bank.batches.find((b) => b.id === batch)
  const ids = new Set(active?.qids || groups[scope])
  const term = query.trim().toLowerCase()
  const items = ranked
    .filter(
      ({ q }) =>
        ids.has(q.qid) &&
        (!status || q.status === status) &&
        (!topic || q.topic === topic) &&
        (!kind || q.original['关键词类型'] === kind) &&
        (!term ||
          [q.qid, q.text, q.keyword, q.topic, q.audience, q.intent, q.parent]
            .join(' ')
            .toLowerCase()
            .includes(term)),
    )
    .sort((a, b) => {
      if (sort === 'newest') return b.q.created - a.q.created
      if (sort === 'value') return b.value - a.value
      if (sort === 'intent') return b.intent - a.intent
      return (a.q.priority ?? Infinity) - (b.q.priority ?? Infinity) || b.value - a.value
    })
  const offset = items.length ? Math.min(page, Math.floor((items.length - 1) / perPage)) : 0
  const visible = items.slice(offset * perPage, (offset + 1) * perPage)
  const picked = items.filter((i) => selection.has(i.q.qid)).map((i) => i.q)
  const checked = visible.length > 0 && visible.every((i) => selection.has(i.q.qid))
  const sheet = () => questionSheet(picked.length ? picked : items.map((i) => i.q))
  const toggle = (ids: string[], add: boolean) => {
    const next = new Set(selection)
    for (const id of ids)
      if (add) next.add(id)
      else next.delete(id)
    choose(next)
  }
  function reset() {
    turn(0)
    choose(new Set())
  }
  function apply(change: (s: string) => void) {
    return (s: string) => {
      reset()
      change(s)
    }
  }
  function show(title: string, id = '') {
    reset()
    group(title)
    version(id)
    match('')
    filter('')
    categorize('')
    search('')
    set('')
  }
  const form = { close: () => set(''), done: (id: string) => show('全部问题', id) }
  const metrics = Object.entries(groups).map(([title, qids]) => ({
    title,
    n: qids.length,
    onClick: () => show(title),
  }))
  const contentReady =
    !!picked.length &&
    picked.length <= 500 &&
    picked.every((q) => !['variant', 'excluded', 'retired'].includes(q.status))
  return (
    <>
      <Title
        title={career ? '博百家职场 · 专项词库' : '批量词库'}
        sub={
          career
            ? '品牌和业务待核实。高价值与首批清单按初始化时的场景和分数确定。'
            : '按企业档案拓展候选，核实需求后提交客户确认。'
        }
      >
        <Button onClick={() => set('history')}>
          <History />
          版本记录
        </Button>
        <Button onClick={() => set('consultation')}>提取询盘</Button>
        <Button onClick={() => set('import')}>
          <FileUp />
          批量导入
        </Button>
        <Button className="primary" onClick={() => set('expand')}>
          <Sparkles />
          批量拓词
        </Button>
      </Title>
      {session.demo && !career && ops && (
        <section className="wb-intro">
          <div>
            <h2>
              博百家职场 <Tag tone="info">独立演示项目</Tag>
            </h2>
            <small>从职场候选问题到四平台探索与内容排期。模拟数据，不调用外部平台。</small>
          </div>
          <Action className="primary" run={enter} disabled={entering || !ready}>
            {entering ? '正在准备专项' : '进入职场专项'}
            <ChevronRight />
          </Action>
        </section>
      )}
      <Card className="wb-summary">
        <MetricStrip metrics={metrics} current={batch ? '' : scope} />
        <small>
          去重后保留独立问题，排除同义变体、品牌自查和历史题。合同只计算客户已确认或冻结的独立问题。
        </small>
      </Card>
      {career && <CareerReport />}
      <Card
        className="wb-list"
        title={
          <>
            {active ? 'V' + active.version + ' · ' + actionLabels[active.kind] : scope}
            <Tag>{items.length} 条</Tag>
          </>
        }
        extra={<Exports name="候选问题" rows={sheet} disabled={!items.length} />}
      >
        {active && (
          <div className="row">
            <small>{describe(active)}。清单展示该批次涉及的问题现状。</small>
            <Button className="link small" onClick={() => show('全部问题')}>
              返回全部
            </Button>
          </div>
        )}
        <div className="actions wb-filters">
          <label className="search">
            <Search />
            <input
              value={query}
              onChange={(e) => apply(search)(e.target.value)}
              placeholder="编号、关键词或自然问句"
            />
          </label>
          <Choice
            label="筛选主题"
            value={topic}
            options={options(
              '全部主题',
              all.map((q) => q.topic),
            )}
            change={apply(filter)}
          />
          <Choice
            label="关键词类型"
            value={kind}
            options={options(
              '全部词类',
              all.map((q) => q.original['关键词类型']),
            )}
            change={apply(categorize)}
          />
          <Choice
            label="问题状态"
            value={status}
            options={{ '': '全部状态', ...questionStates }}
            change={apply(match)}
          />
          <Choice
            label="排序依据"
            value={sort}
            options={{
              priority: '建议优先级',
              value: '问题价值优先',
              intent: '商业意向优先',
              newest: '最近录入优先',
            }}
            change={(s) => {
              order(s)
              turn(0)
            }}
          />
          {(topic || kind || query || status) && (
            <Button className="small link" onClick={() => show(scope, batch)}>
              清除筛选
            </Button>
          )}
        </div>
        <div className="wb-bar">
          <div className="actions">
            <Button
              className="link small"
              disabled={!items.length}
              onClick={() =>
                choose(picked.length === items.length ? new Set() : new Set(items.map((i) => i.q.qid)))
              }
            >
              {picked.length && picked.length === items.length ? '取消全选' : '全选筛选结果'}
            </Button>
            <small>
              {picked.length ? '已选 ' + picked.length + ' 条，导出所选' : '未勾选时导出筛选结果'}
            </small>
            {picked.length > 0 && (
              <Button className="small link" onClick={() => choose(new Set())}>
                清空选择
              </Button>
            )}
          </div>
          <div className="actions">
            <Button
              className="small"
              disabled={!picked.length || picked.length > 3000}
              onClick={() => set('edit')}
            >
              批量修改
            </Button>
            <Button
              className="small"
              disabled={!picked.length || picked.length > 3000}
              onClick={() => set('approve')}
            >
              去重复核
            </Button>
            <Button
              className="small"
              disabled={!picked.length || picked.length > 2000}
              onClick={() => set('explore')}
            >
              批量检测
            </Button>
            <Button
              className="small"
              disabled={!contentReady}
              onClick={() => go('production', 'picked:' + picked.map((q) => q.qid).join(','))}
            >
              批量生产
            </Button>
          </div>
        </div>
        {picked.length > 0 && !contentReady && (
          <small>
            单批生产限 500 条独立问题，探索检测限 2000 条，修改或复核限 3000 条。可按主题或类型缩小范围。
          </small>
        )}
        <details className="wb-rules">
          <summary>查看评分与去重规则</summary>
          <p>
            商业意向从交易、决策、选购和执行意图累加。问题价值从意向分的 36%
            起算，关键词、客群、行动、风险及关联需求分别加 10、8、14、12、20 分，最高 100
            分。仅用于排序，不代表真实流量。
          </p>
          <p>
            系统用常见地名、语气词、同义词与等价句式识别重复问法。打开原问可核实来源、合并相似问题、申请拆分并补充需求材料。职场首批优先选场景主问，平衡工作场景与角度后再按价值排序。
          </p>
        </details>
        {visible.length ? (
          <>
            <div className="scroller">
              <table className="wb-table">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="选择本页"
                        checked={checked}
                        onChange={(e) =>
                          toggle(
                            visible.map((i) => i.q.qid),
                            e.target.checked,
                          )
                        }
                      />
                    </th>
                    <th>自然问句</th>
                    <th>核心词与主题</th>
                    <th>价值 / 意向</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ q, value, intent, reason }) => (
                    <tr key={q.qid} className={selection.has(q.qid) ? 'wb-selected' : ''}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={'选择 ' + q.qid}
                          checked={selection.has(q.qid)}
                          onChange={(e) => toggle([q.qid], e.target.checked)}
                        />
                      </td>
                      <td>
                        <div>
                          <small>
                            {q.qid} · {q.kind}
                            {q.priority ? ' · 建议顺序 ' + q.priority : ''}
                          </small>
                          <Button className="link wrap" onClick={() => go('questions', q.qid)}>
                            {q.text}
                          </Button>
                        </div>
                      </td>
                      <td>
                        <span>{q.keyword || '待补关键词'}</span>
                        <small>
                          {q.topic}
                          {q.original['关键词类型'] ? ' · ' + q.original['关键词类型'] : ''}
                        </small>
                      </td>
                      <td>
                        <details>
                          <summary>
                            {value} / {intent}
                          </summary>
                          <small>{reason}</small>
                        </details>
                      </td>
                      <td>
                        <Status value={q.status} />
                        {q.parent && (
                          <Button className="link small" onClick={() => go('questions', q.parent!)}>
                            {q.parent}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={offset} total={items.length} size={perPage} change={turn} />
          </>
        ) : (
          <Empty
            title={all.length ? '没有匹配的问题' : '开始建立企业词库'}
            info={
              all.length
                ? '切换上方统计或清除筛选条件。'
                : '可批量生成、导入 CSV / Excel，或从真实咨询中提取问题。'
            }
          >
            {all.length ? (
              <Button onClick={() => show('全部问题')}>查看全部</Button>
            ) : (
              <Button onClick={() => go('research')}>进入市场调研</Button>
            )}
          </Empty>
        )}
      </Card>
      {op === 'consultation' && <WordbankReview {...form} />}
      {op === 'expand' && <Expansion {...form} />}
      {op === 'import' && <ImportSheet {...form} />}
      {reviewing ? (
        <QuestionDrawer
          key={reviewing.qid}
          q={reviewing}
          jump={inspect}
          close={() => {
            inspect('')
            const pending = picked.filter((q) => q.status === 'pending' && q.demand)
            choose(new Set(pending.map((q) => q.qid)))
            if (!pending.length) form.close()
          }}
        />
      ) : (
        (op === 'edit' || op === 'approve' || op === 'explore') && (
          <BulkOperation {...form} op={op} chosen={picked} inspect={inspect} keepOnly={choose} />
        )
      )}
      {op === 'history' && (
        <Modal title="词库版本记录" close={form.close}>
          <p>按时间列出最近 50 批。点击查看本批涉及的问题，逐题变更记录保留在原问详情。</p>
          {bank.batches.length ? (
            bank.batches.map((b) => (
              <div className="list-row" key={b.id}>
                <div>
                  <b>
                    V{b.version} · {actionLabels[b.kind]}
                  </b>
                  <p>{describe(b)}</p>
                  <small>
                    {fmt(b.created, true)} · {b.actor}
                  </small>
                </div>
                <Button className="small" onClick={() => show('全部问题', b.id)}>
                  查看清单
                </Button>
              </div>
            ))
          ) : (
            <Empty title="还没有批量版本" />
          )}
        </Modal>
      )}
    </>
  )
}
