import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react'
import type { CockpitData } from '../../server/services/cockpit'
import type { Detail } from '../../server/services/evidence'
import { platformNames, platforms, type Platform } from '../../shared/coverage'
import { errorText, fmt, request, useApp } from '../api'
import { Evidence, Links } from '../components/Evidence'
import { Delta, PlatformName, ResultTag, Verdict } from '../components/Measurement'
import { Alert, Button, Empty, Modal, Tag } from '../components/UI'

type Row = CockpitData['rows'][number]
type Snapshot = CockpitData['baselineRows'][number]
type Item = Row | Snapshot
export type Drill = {
  title: string
  rows: Item[]
  basis?: 'previous' | 'baseline'
  platform?: Platform
  matches?: Map<string, Platform[]>
  hint?: string
}

export function useRead<T>(path: string) {
  const [rev, set] = useState(0)
  const [state, update] = useState<{ data?: T; error?: string }>({})
  useEffect(() => {
    update({})
    if (!path) return
    let current = true
    const timer = window.setTimeout(() => {
      if (current) {
        current = false
        update({ error: '读取超时，请重试。' })
      }
    }, 15000)
    request<T>(path)
      .then((data) => {
        if (current) update({ data })
      })
      .catch((error) => {
        if (current) update({ error: errorText(error) })
      })
      .finally(() => window.clearTimeout(timer))
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [path, rev])
  return { ...state, retry: () => set(rev + 1) }
}

function Proof({ cell, title }: { cell?: string | null; title: string }) {
  const { route } = useApp()
  const { data, error, retry } = useRead<Detail>(cell ? `/projects/${route.pid}/cells/${cell}` : '')
  const answer = data?.attempts.find((a) => a.id === data.cell.selected)
  const reviewed = data?.revisions.some((r) => r.attempt === answer?.id)
  return (
    <section className="cp-proof stack tight">
      <div className="row">
        <h3>{title}</h3>
        {data && <Verdict value={data.cell.verdict} />}
      </div>
      {!cell ? (
        <small>{cell === null ? '权限受限' : '该轮无对应问题或采样'}</small>
      ) : error ? (
        <Alert>
          {error}{' '}
          <Button className="small" onClick={retry}>
            重试
          </Button>
        </Alert>
      ) : !data ? (
        <small role="status">正在核对回答…</small>
      ) : (
        <>
          <small>
            第 {data.r.no} 轮 · {fmt(answer?.observed, true)} · {reviewed ? '已人工复核' : '未人工复核'}
          </small>
          {data.cell.risk ? <Alert kind="bad">这条提及存在风险，请核实。</Alert> : null}
          {answer?.proof ? (
            <>
              <p className="answer prose">{answer.proof.body || '无完整正文'}</p>
              <small>{answer.proof.network || '联网依据未知'}</small>
              <h3>实际引用</h3>
              {answer.proof.citations.length ? (
                <Links values={answer.proof.citations} />
              ) : (
                <small>未记录实际引用</small>
              )}
              {answer.proof.url && (
                <>
                  <h3>原始链接</h3>
                  <Links values={[answer.proof.url]} />
                </>
              )}
            </>
          ) : (
            <small>{answer?.status || data.cell.reason}</small>
          )}
        </>
      )}
    </section>
  )
}

function Work({ row, data }: { row: Row; data: CockpitData }) {
  const { state } = useApp()
  const scope = new Set(data.trend.map((t) => t.id))
  const related = (s: { qid: string; rid: string }) => s.qid === row.qid && scope.has(s.rid)
  const tasks = state.decisions.filter(related)
  const articles = state.articles.flatMap((a) => a.versions.filter((v) => v.sections.some(related)))
  const publications = state.releases.filter((l) => l.sections.some(related))
  return (
    <div className="cp-work stack tight">
      <h3>关联优化动作</h3>
      {tasks.length ? (
        tasks.map((d) => (
          <div key={d.id}>
            <b>{d.plan.action}</b> · {d.plan.owner || '未指定负责人'} · {fmt(d.created)}
            <p>{d.plan.gap || d.plan.why}</p>
            {d.plan.retest && <small>复测计划 · {d.plan.retest}</small>}
          </div>
        ))
      ) : (
        <small>尚未登记优化动作</small>
      )}
      <h3>关联文章</h3>
      {articles.length ? (
        articles.map((v) => (
          <div key={v.id}>
            {v.title} · V{v.version} <Tag>{v.approved ? '审核通过' : '待审核'}</Tag>
          </div>
        ))
      ) : (
        <small>暂无关联文章</small>
      )}
      <h3>发布地址</h3>
      {publications.length ? (
        publications.map((l) => {
          const citations = data.signals.items.filter(
            (i) => i.qid === row.qid && i.verified.includes(l.url) && l.published <= i.observed,
          )
          return (
            <div key={l.id}>
              {fmt(l.published)} ·{' '}
              {l.checks[0]?.result === '通过' ? '最近核验通过' : l.checks[0]?.result || '待核验'}
              <Links values={[l.url]} />
              <small>
                {l.checks[0]?.result === '通过' && citations.length
                  ? '本轮引用 · ' + citations.map((i) => platformNames[i.platform]).join('、')
                  : '暂无已核验的本轮引用'}
              </small>
            </div>
          )
        })
      ) : (
        <small>暂无发布记录</small>
      )}
      <small>关联记录用于核对服务过程，无法据此推断覆盖变化的原因。</small>
    </div>
  )
}

function defaultPlatform(row: Item, drill: Drill) {
  if (drill.platform) return drill.platform
  const matched = drill.matches?.get(row.qid)?.[0]
  if (matched) return matched
  const old = 'ids' in row ? null : row[drill.basis ?? 'previous']
  return (
    platforms.find((p) => row.cells[p] === (row.result === 'PENDING' ? 'UNKNOWN' : 'HIT')) ??
    platforms.find((p) => old?.cells[p] === 'HIT') ??
    platforms[0]
  )
}

function Compare({
  row,
  drill,
  data,
  back,
  close,
}: {
  row: Item
  drill: Drill
  data: CockpitData
  back: () => void
  close: () => void
}) {
  const { state, select, client } = useApp()
  const [p, choose] = useState<Platform>(() => defaultPlatform(row, drill))
  const [full, show] = useState(false)
  const live = 'ids' in row ? null : state.rows.find((x) => x.qid === row.qid && x.text === row.text)
  const base = drill.basis === 'baseline'
  const before = 'ids' in row ? null : base ? row.baseline : row.previous
  const basis = base ? '服务前' : '上次'
  const rid = 'ids' in row ? data.baseline?.id : data.current.id
  const objections = state.feedback.filter((x) => x.rid === rid && x.platform === p && x.qid === row.qid)
  if (full && live) return <Evidence row={live} platform={p} close={() => show(false)} />
  return (
    <Modal title={row.qid + ' · ' + ('ids' in row ? '基线证据' : '优化前后对比')} close={close} wide>
      <div className="row">
        <Button className="link" onClick={back}>
          <ArrowLeft />
          返回清单
        </Button>
        <span className="spacer" />
        {'ids' in row ? '基线判定' : '本轮判定'} <ResultTag result={row.result} />
        {!('ids' in row) && (
          <>
            <span>较{basis}</span>
            <Delta value={base ? row.baselineChange : row.change} />
          </>
        )}
      </div>
      <h2>{row.text}</h2>
      <div className="row">
        <Tag>{row.topic}</Tag>
        <Tag>{row.kind}</Tag>
        {!('ids' in row) && (
          <>
            所属关键词 · {row.keyword || '未登记'}
            <small>
              首次发现 ·{' '}
              {row.firstPlatform
                ? platformNames[row.firstPlatform] + ' ' + fmt(row.firstSeen, true)
                : '暂无有效提及'}
            </small>
          </>
        )}
      </div>
      {before && before.text !== row.text && (
        <Alert>原问已变更，不能计入新增或丢失。此前原问为「{before.text}」</Alert>
      )}
      <div className="cp-switch">
        {platforms.map((k) => (
          <button key={k} aria-pressed={k === p} onClick={() => choose(k)}>
            <PlatformName p={k} />
            <Verdict value={row.cells[k]} />
          </button>
        ))}
      </div>
      <div className={'cp-side ' + ('ids' in row ? 'cp-single' : '')}>
        {!('ids' in row) && (
          <Proof key={'old-' + p} cell={before?.ids[p]} title={basis + '回答 · ' + platformNames[p]} />
        )}
        <Proof
          key={p}
          cell={'ids' in row ? row.ids[p] : live?.meta[p].limited ? null : live?.meta[p].id}
          title={('ids' in row ? '服务前' : '本轮') + '回答 · ' + platformNames[p]}
        />
      </div>
      {base && 'repeatedGain' in row && row.repeatedGain && (
        <details>
          <summary>
            核对上轮回答 · 搜到平台为
            {platforms
              .filter((key) => row.previous?.cells[key] === 'HIT')
              .map((key) => platformNames[key])
              .join('、')}
          </summary>
          <Proof key={'prior-' + p} cell={row.previous?.ids[p]} title={'上轮回答 · ' + platformNames[p]} />
        </details>
      )}
      <div className="row">
        {live && (
          <Button className="primary" onClick={() => show(true)}>
            {client ? '完整证据与异议' : '完整证据与复核'}
            <ChevronRight />
          </Button>
        )}
        {('ids' in row || before) && (
          <Button
            onClick={() =>
              select({
                page: 'monitor',
                round: ('ids' in row || base ? data.baseline : data.previous)!.id,
                focus: row.qid + ':' + p,
              })
            }
          >
            查看{'ids' in row ? '服务前' : basis}证据
            <ChevronRight />
          </Button>
        )}
      </div>
      {objections.map((x) => (
        <div key={x.id}>
          <Tag>{x.resolved ? '异议已处理' : '异议待处理'}</Tag> {x.detail} {x.resolution}
        </div>
      ))}
      {!('ids' in row) && <Work row={row} data={data} />}
    </Modal>
  )
}

export function CockpitDetail({
  drill,
  data,
  close,
}: {
  drill: Drill
  data: CockpitData
  close: () => void
}) {
  const [row, open] = useState<Item>()
  const [keyword, filter] = useState('')
  const [page, move] = useState(0)
  if (row) return <Compare row={row} drill={drill} data={data} close={close} back={() => open(undefined)} />
  const rows = drill.rows.filter((x) =>
    [x.qid, x.text, x.topic, x.kind, 'keyword' in x ? x.keyword : ''].some((t) =>
      t.toLowerCase().includes(keyword.trim().toLowerCase()),
    ),
  )
  const n = 8
  return (
    <Modal title={drill.title + ' · 问题明细'} close={close} wide>
      <small>{drill.hint || '按原始问题去重。选择一条问题，查看各平台回答和核验记录。'}</small>
      <div className="row cp-search">
        <b>共 {rows.length} 个独立问题</b>
        <input
          type="search"
          aria-label="搜索问题"
          placeholder="编号、原问、关键词或分类"
          value={keyword}
          onChange={(e) => {
            filter(e.target.value)
            move(0)
          }}
        />
      </div>
      {!rows.length && <Empty title={keyword ? '没有匹配的问题' : '没有符合该口径的问题'} />}
      <div className="cp-list">
        {rows.slice(page * n, page * n + n).map((x) => (
          <button key={x.qid} onClick={() => open(x)}>
            <div>
              <div className="row">
                <b>{x.qid}</b>
                <Tag>{x.topic}</Tag>
                <ResultTag result={x.result} short />
                {!('ids' in x) && (
                  <Delta value={drill.basis === 'baseline' ? x.baselineChange : x.change} />
                )}
                {drill.matches?.get(x.qid)?.map((p) => (
                  <small key={p}>{platformNames[p]}</small>
                ))}
              </div>
              <p>{x.text}</p>
            </div>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
      {rows.length > n && (
        <div className="actions">
          <Button onClick={() => move(page - 1)} disabled={!page}>
            <ArrowLeft />
            上一页
          </Button>
          {page + 1} / {Math.ceil(rows.length / n)}
          <Button onClick={() => move(page + 1)} disabled={(page + 1) * n >= rows.length}>
            下一页
            <ArrowRight />
          </Button>
        </div>
      )}
    </Modal>
  )
}
