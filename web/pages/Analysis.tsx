import PlatformMetrics from '../components/PlatformMetrics'
import { useEffect, useState } from 'react'
import { ArrowRight, Lightbulb, Search } from 'lucide-react'
import { actions, canWrite, defaultChannels, guidance } from '../../shared/content'
import { entries, platformNames, results } from '../../shared/coverage'
import type { Advice } from '../../server/services/content'
import { useApp, request, fmt, errorText } from '../api'
import { Alert, Button, Card, Choice, Empty, Field, Form, KV, Modal, Title, Tag } from '../components/UI'
import { ResultTag, RoundChooser } from '../components/Measurement'
import { Evidence, Links } from '../components/Evidence'
function Diagnose({ qid, close }: { qid: string; close: () => void }) {
  const {
    state: { round: r, channels, validFacts, materials, decisions },
    ops,
    route,
    act,
    go,
  } = useApp()
  const [info, set] = useState<Advice>(),
    [error, fail] = useState(''),
    [action, choose] = useState<string>('')
  useEffect(() => {
    let active = true
    request<Advice>(`/projects/${route.pid}/advice/${r!.id}/${qid}`)
      .then((a) => {
        if (active) {
          set(a)
          choose(a.action)
        }
      })
      .catch((e) => fail(errorText(e)))
    return () => {
      active = false
    }
  }, [qid, route.pid, r?.id])
  const prior = decisions.filter((d) => d.qid === qid && d.rid === r!.id)
  const writing = canWrite(action)
  return (
    <Modal title={'优化建议 · ' + qid} drawer close={close}>
      {error && <Alert kind="bad">{error}</Alert>}
      {!info && !error && <small>正在核对需求、采样记录与可用材料…</small>}
      {info && (
        <>
          <h2>{info.text}</h2>
          <div className="box stack tight">
            <h3 className="accent">建议 · {info.action}</h3>
            <p>{guidance[info.action]}</p>
          </div>
          <KV
            data={{
              已验证观察: info.observation,
              待验证推测: info.assumption,
              未知原因: info.unknown,
              建议页面: info.task?.page,
              排期优先分: info.task?.score + ' / 100',
              建议补充: info.task?.needed.join(' ') || info.brief?.needs,
              页面核对: info.task?.assumption,
              缺失记录: info.missing.join('；') || '无缺测',
              提问人: info.audience || '未记录',
              需求证据: info.demand
                ? `${info.demand.id} · ${info.demand.category} · ${fmt(info.demand.occurred)} · ${info.demand.locator} · ${info.demand.unit}，${info.demand.dedup}`
                : '缺少需求资料',
              实际引用: info.refs.length
                ? info.refs.map((x) => (
                    <div key={x.url}>
                      {platformNames[x.platform]} · {x.attempt}
                      <Links values={[x.url]} />
                    </div>
                  ))
                : '未知',
              同行资料:
                info.peerIds.map((id) => materials.find((m) => m.id === id)?.content).join('；') ||
                '尚无可与实际引用对应的同行资料',
              旧页记录:
                info.pages.map((id) => materials.find((m) => m.id === id)?.locator).join('；') ||
                '未登记，不能认定不存在',
              关联发布: info.releases.length + ' 条',
              样本索引: info.attempts.join('、'),
            }}
          />
          {!info.sealed && <Alert>尚未封存。请先完成本轮核查，封存后再保存发文决策。</Alert>}
          {prior.map((d) => (
            <details key={d.id}>
              <summary>
                既有决策 · {d.plan.action} · {fmt(d.created, true)}
              </summary>
              <KV
                data={{
                  页面缺口: d.plan.gap,
                  选题理由: d.plan.why,
                  相反证据: d.plan.counter,
                  提纲: d.plan.outline,
                  复测: d.plan.retest,
                  负责人: d.plan.owner,
                }}
              />
            </details>
          ))}
          {ops && (
            <Form
              label="保存优化决策"
              submit={async (v, form) => {
                const data = new FormData(form)
                await act('保存决策', {
                  ...v,
                  rid: r!.id,
                  qid,
                  action,
                  facts: data.getAll('facts'),
                  materials: data.getAll('materials'),
                })
                close()
              }}
            >
              <h3>选题审批卡</h3>
              <Choice
                label="处理方式"
                value={action}
                change={choose}
                options={Object.fromEntries(
                  actions
                    .filter(
                      (a) =>
                        !canWrite(a) || (info.ready && (info.risk ? a === '纠正信息' : a !== '纠正信息')),
                    )
                    .map((a) => [a, a]),
                )}
              />
              {writing && !info.ready && (
                <Alert>当前证据尚不满足发文条件。可选择补测、补调研或暂不行动。</Alert>
              )}
              <Field name="owner" label="责任人" required />
              <Field
                name="gap"
                label="公开资料缺口或待办"
                rows={2}
                required={writing}
                placeholder="标明缺失段落、原页与还需核实的材料"
              />
              <Field name="counter" label="相反证据或限制" defaultValue="尚未确认" />
              {writing && (
                <>
                  <Field
                    name="channel"
                    label="计划渠道"
                    defaultValue={info.brief?.channel}
                    options={[...defaultChannels, ...channels.map((x) => x.name)]}
                  />
                  <Field
                    name="why"
                    label="渠道理由"
                    defaultValue={info.brief?.why}
                    required
                    placeholder="结合用户阅读场景，不假设平台偏好"
                  />
                  <Field
                    name="outline"
                    label="选题与文章大纲"
                    defaultValue={info.brief?.outline}
                    hint="本地编辑建议，提交前请结合实际渠道和证据核对。"
                    rows={5}
                    required
                  />
                  <Field
                    name="retest"
                    label="复测计划"
                    required
                    defaultValue={`核验发布后第 7、30 天，通过${entries[r!.entry]}按原问「${info.text}」复测`}
                  />
                  <h3>选用可公开事实</h3>
                  {validFacts.length ? (
                    validFacts.map((f) => (
                      <label className="check" key={f.id}>
                        <input type="checkbox" name="facts" value={f.id} />
                        <span>
                          {f.label} · {f.content}
                          <small>
                            {f.id} · V{f.version}
                          </small>
                        </span>
                      </label>
                    ))
                  ) : (
                    <Alert>
                      没有有效公开事实。可保留待补材料的决策，补齐后须重新提交，不能倒填为原选题依据。
                      <Button className="link" onClick={() => go('research')}>
                        去核实事实
                      </Button>
                    </Alert>
                  )}
                  {materials.some((m) => m.kind === 'supply') && (
                    <details>
                      <summary>关联页面与供给资料</summary>
                      {materials
                        .filter((m) => m.kind === 'supply')
                        .map((m) => (
                          <label key={m.id} className="check">
                            <input type="checkbox" name="materials" value={m.id} />
                            {m.category} · {m.locator}
                          </label>
                        ))}
                    </details>
                  )}
                </>
              )}
            </Form>
          )}
        </>
      )}
    </Modal>
  )
}
export function Analysis() {
  const {
    state: { rows, round: r, decisions, corrections, contentScope },
    route,
    go,
    canReview,
    ops,
    act,
  } = useApp()
  const [id, set] = useState(route.focus),
    [evidence, open] = useState(''),
    [filter, choose] = useState(''),
    [search, find] = useState('')
  const selected = rows.find((x) => x.qid === evidence)
  const signed = contentScope?.scope?.platform
  const content = new Map(contentScope?.items.map((item) => [item.qid, item] as const))
  const list = rows
    .filter(
      (row) =>
        (!filter || (content.get(row.qid)?.result ?? row.result) === filter) &&
        (row.text + row.qid).toLowerCase().includes(search.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(content.get(b.qid)?.risk ?? b.risk) - Number(content.get(a.qid)?.risk ?? a.risk) ||
        ['NOT_FOUND', 'PENDING', 'FOUND'].indexOf(content.get(a.qid)?.result ?? a.result) -
          ['NOT_FOUND', 'PENDING', 'FOUND'].indexOf(content.get(b.qid)?.result ?? b.result),
    )
  return (
    <>
      <Title title="优化分析" sub={<RoundChooser />}>
        {ops && <Button onClick={() => go('production', 'new')}>批量安排选题</Button>}
        <Button onClick={() => go('content')}>
          查看选题与文稿
          <ArrowRight />
        </Button>
      </Title>
      <Alert kind="info">
        先核实需求和有效样本，再检查可访问性、实际引用与企业事实。规则建议会分别列出观察、推测和未知，不能据此断言平台偏好。
      </Alert>
      <PlatformMetrics />
      {signed && (
        <Alert kind="info">
          本轮选题与复测按客户签认的{platformNames[signed]}
          独立分析。四平台状态仅供核对正式验收，勾选统计不会更改选题范围。
        </Alert>
      )}
      {corrections.length > 0 && (
        <Card title="纠错任务">
          {corrections.map((f) => (
            <div key={f.id} className="issue">
              <b>{f.note}</b>
              <small>
                计划格 {f.cell} · {fmt(f.created, true)}
              </small>
              {f.resolution ? (
                <p>{f.resolution}</p>
              ) : canReview ? (
                <Form label="记录纠正结果" submit={(v) => act('处理纠错', { id: f.id, ...v })}>
                  <Field name="resolution" label="已核实事实与复测安排" required />
                </Form>
              ) : (
                <Tag tone="warn">待核查</Tag>
              )}
            </div>
          ))}
        </Card>
      )}
      <Card
        title="逐题诊断"
        extra={
          <>
            <label className="search">
              <Search />
              <input
                aria-label="搜索诊断问题"
                placeholder="搜索问题或编号"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </label>
            <Choice
              label="诊断范围"
              value={filter}
              change={choose}
              options={
                signed && content.size
                  ? {
                      '': '全部内容状态',
                      FOUND: '签认平台已提及',
                      NOT_FOUND: '签认平台未提及',
                      PENDING: '签认平台待核实',
                    }
                  : { '': '全部状态', ...results }
              }
            />
          </>
        }
      >
        {list.length ? (
          list.map((row) => {
            const d = decisions.find((d) => d.rid === r?.id && d.qid === row.qid)
            const single = content.get(row.qid)
            const status = single?.result ?? row.result
            return (
              <div key={row.qid} className="list-row">
                <div className="grow">
                  <small>
                    {row.qid} · {row.topic}　
                    {d
                      ? '已决策 · ' + d.plan.action
                      : (single?.risk ?? row.risk)
                        ? '存在负面或事实风险'
                        : status === 'PENDING'
                          ? '先核查缺测'
                          : status === 'NOT_FOUND'
                            ? '检查资料与页面缺口'
                            : '核对现有信息'}
                  </small>
                  <b>{row.text}</b>
                  {single && <small>{single.description}</small>}
                </div>
                <div className="actions">
                  <button onClick={() => open(row.qid)}>
                    {signed && '四平台验收 · '}
                    <ResultTag result={row.result} short />
                  </button>
                  <Button className="small" onClick={() => set(row.qid)}>
                    <Lightbulb />
                    生成建议
                  </Button>
                </div>
              </div>
            )
          })
        ) : (
          <Empty title={r ? '没有匹配项' : '尚未检测'} info="基线检测完成后，可按实际结果生成诊断。" />
        )}
      </Card>
      {selected && <Evidence row={selected} platform={signed ?? 'doubao'} close={() => open('')} />}
      {r && id && rows.some((x) => x.qid === id) && <Diagnose qid={id} close={() => set('')} />}
    </>
  )
}
