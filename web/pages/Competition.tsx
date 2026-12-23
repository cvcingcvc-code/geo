import { useEffect, useState } from 'react'
import { ScanSearch } from 'lucide-react'
import { entries, platformNames, platforms, type Platform } from '../../shared/coverage'
import { list } from '../../shared/project'
import type { CompetitionSummary } from '../../server/services/competition'
import { useApp, request, errorText } from '../api'
import { Alert, Button, Card, Choice, Empty, Modal, Tag } from '../components/UI'
import { RoundChooser } from '../components/Measurement'
import { Evidence } from '../components/Evidence'
import './competition.css'

const labels = { exclusive: '仅竞品出现', together: '同问共现', pending: '待核实' }
type Score = CompetitionSummary['scores'][number]
function Samples({ score, close }: { score: Score; close: () => void }) {
  const {
    state: { rows },
    select,
  } = useApp()
  const [filter, choose] = useState(''),
    [domain, setDomain] = useState(''),
    [size, more] = useState(15)
  const [open, show] = useState<{ qid: string; platform: Platform }>()
  const samples = score.matches.filter(
    (item) =>
      (!filter || item.kind === filter) &&
      (!domain || item.signals.some((signal) => signal.domains.includes(domain))),
  )
  const aligned = new Map(rows.map((row) => [row.qid, row]))
  const row = open && aligned.get(open.qid)
  return (
    <Modal drawer close={close} title={score.name + ' · 原问与来源'}>
      <p>
        涉及 {score.questions} 个原问，正文出现 {score.cells} 格，其中同一回答同时提及本企业{' '}
        {score.sameAnswer} 格。
      </p>
      <div className="row">
        <Choice
          label="对比结果"
          value={filter}
          change={(v) => {
            choose(v)
            more(15)
          }}
          options={{ '': '全部原问', ...labels }}
        />
        <Choice
          label="引用域名"
          value={domain}
          change={(v) => {
            setDomain(v)
            more(15)
          }}
          options={Object.fromEntries([
            ['', '全部引用域名'],
            ...score.domains.map((d) => [d.host, d.host + ' · ' + d.cells + ' 格']),
          ])}
        />
      </div>
      <Alert kind="info">
        域名来自提及该名称的回答所列引用。无法确认站点归属，也无法据此确定哪条引用支持该名称。
      </Alert>
      {!samples.length && <Empty title="没有符合条件的原问" />}
      {samples.slice(0, size).map((item) => (
        <div className="box stack tight" key={item.qid}>
          <div className="row">
            <Tag tone={item.kind === 'pending' ? 'warn' : 'info'}>{labels[item.kind]}</Tag>
            <small>{item.qid}</small>
          </div>
          <b>{aligned.get(item.qid)?.text}</b>
          {item.signals.map((s) => (
            <div className="competition-source" key={s.platform}>
              <Button className="small" onClick={() => show({ qid: item.qid, platform: s.platform })}>
                {platformNames[s.platform]} · 查看证据
              </Button>
              <small>{s.domains.length ? s.domains.join('、') : '未登记可用引用域名'}</small>
            </div>
          ))}
          <div className="row">
            {item.own.length > 0 && (
              <small>本企业出现于 {item.own.map((p) => platformNames[p]).join('、')}</small>
            )}
            <Button className="link" onClick={() => select({ page: 'analysis', focus: item.qid })}>
              查看本题诊断
            </Button>
          </div>
        </div>
      ))}
      {samples.length > size && (
        <Button onClick={() => more(size + 15)}>继续查看 · 剩余 {samples.length - size} 项</Button>
      )}
      {row && open && (
        <Evidence
          key={row.qid + open.platform}
          row={row}
          platform={open.platform}
          close={() => show(undefined)}
        />
      )}
    </Modal>
  )
}

function Result({ data }: { data: CompetitionSummary }) {
  const {
    state: { rows },
    select,
  } = useApp()
  const [name, pick] = useState('')
  const selected = data.scores.find((s) => s.name === name)
  const [limit, more] = useState(10)
  const texts = new Map(rows.map((r) => [r.qid, r.text]))
  return (
    <>
      <p>
        本轮 {data.questions} 个原问中，{data.complete} 题四平台证据均可分析。已核对 {data.eligible} /{' '}
        {data.questions * platforms.length} 格，本企业在其中出现于 {data.own} 个原问。
      </p>
      {data.skipped.length > 0 && (
        <Alert>
          {data.skipped.map((x) => (
            <div key={x.name}>
              {x.name} · {x.reason}
            </div>
          ))}
        </Alert>
      )}
      {data.scores.map((s) => (
        <div className="competition-line" key={s.name}>
          <div>
            <b>{s.name}</b>
            <small>
              {s.cells} 格正文 · {s.domains.length} 个引用域名
            </small>
          </div>
          <div className="competition-counts">
            {[
              ['涉及原问', s.questions],
              ['仅竞品', s.exclusive],
              ['同问共现', s.together],
              ['待核实', s.pending],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <b>{value}</b>
              </div>
            ))}
          </div>
          <Button className="small" onClick={() => pick(s.name)} disabled={!s.questions}>
            原问与来源
          </Button>
        </div>
      ))}
      <small>
        仅竞品表示四平台证据均可分析、出现该竞品且未出现本企业。同问共现可来自不同平台。同一原问多次出现仍计一题。资料不全时不会判为仅竞品。
      </small>
      {data.missing.length > 0 && (
        <details>
          <summary>证据不全或待消歧 · {data.missing.length} 题</summary>
          <small>
            无效、未获分析授权、超过留存期或校验异常的记录不参与对比。查看原始记录仍需具备相应权限。
          </small>
          {data.missing.slice(0, limit).map((m) => (
            <div className="list-row" key={m.qid}>
              <div className="grow">
                <b>
                  {m.qid} · {texts.get(m.qid)}
                </b>
                <p>未计入 · {m.platforms.map((p) => platformNames[p]).join('、')}</p>
              </div>
              <Button className="small" onClick={() => select({ page: 'monitor', focus: m.qid })}>
                检查采样
              </Button>
            </div>
          ))}
          {data.missing.length > limit && <Button onClick={() => more(limit + 10)}>继续查看</Button>}
        </details>
      )}
      {selected && <Samples score={selected} close={() => pick('')} />}
    </>
  )
}

export function Competition() {
  const {
    state: { project: p, round: r, role },
    go,
    ops,
  } = useApp()
  const [active, set] = useState(false),
    [data, save] = useState<CompetitionSummary>(),
    [error, fail] = useState('')
  const rid = r?.id
  const candidates = list(p.competitors || '')
  const allowed = role !== 'customer'
  useEffect(() => {
    save(undefined)
    fail('')
    if (!active || !p.competitors || !allowed || !rid) return
    let alive = true
    request<CompetitionSummary>('/projects/' + p.id + '/competition/' + rid)
      .then((d) => {
        if (alive) save(d)
      })
      .catch((e) => {
        if (alive) fail(errorText(e))
      })
    return () => {
      alive = false
    }
  }, [active, rid, p.competitors, p.id, role, allowed])
  if (!allowed) return null
  return (
    <Card
      title={
        <>
          <ScanSearch />
          竞品对比
        </>
      }
      extra={<RoundChooser />}
    >
      {candidates.length ? (
        <div className="row">
          <div className="grow">
            <b>
              {candidates.slice(0, 4).join('、')}
              {candidates.length > 4 ? ' 等 ' + candidates.length + ' 项' : ''}
            </b>
            <p>
              {r
                ? '第 ' +
                  r.no +
                  ' 轮 · ' +
                  entries[r.entry] +
                  ' · ' +
                  (r.scope === 'formal' ? '正式检测' : '探索检测') +
                  ' · ' +
                  (r.sealed ? '已封存' : '采样中')
                : '请先建立对应入口的检测轮次。'}
            </p>
          </div>
          {r && (
            <Button className="small" onClick={() => set(!active)}>
              {active ? '收起对比' : '按原问对比'}
            </Button>
          )}
        </div>
      ) : (
        <div className="row">
          <p className="grow">档案未登记竞争对手。请核实企业名称，多个名称用逗号分隔。</p>
          {ops && (
            <Button className="small" onClick={() => go('company')}>
              完善企业档案
            </Button>
          )}
        </div>
      )}
      {active &&
        r &&
        candidates.length > 0 &&
        (error ? (
          <Alert>{error}</Alert>
        ) : data && data.rid === rid ? (
          <Result key={rid} data={data} />
        ) : (
          <small>正在核对本轮可分析的正文…</small>
        ))}
      <small>
        只按当前档案名称核对本轮授权正文，不抓取站外资料。名称出现不代表平台推荐或企业能力。名称相近、同名主体与实际引用关系请逐项核实。
      </small>
    </Card>
  )
}
