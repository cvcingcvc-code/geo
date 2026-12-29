import { useState } from 'react'
import { factGap } from '../../shared/editorial'
import { ArrowRight, Download, FilePenLine, History, PenLine, Plus } from 'lucide-react'
import { canWrite, formats } from '../../shared/content'
import type { Workspace } from '../../server/commands'
import { entries, platformNames } from '../../shared/coverage'
import { RoundChooser } from '../components/Measurement'
import { useApp, fmt, downloadLink, localInput, timeOf } from '../api'
import {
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
type Article = Workspace['articles'][number]
type Version = Article['versions'][number]
function ScopeCard() {
  const {
    state: { round, contentScope },
    client,
    ops,
    act,
    go,
  } = useApp()
  if (!round || !contentScope) return null
  const { scope, blocked, options } = contentScope
  return (
    <Card title="选题与复测范围">
      <RoundChooser />
      {scope ? (
        <>
          <p>
            <Tag tone="info">{platformNames[scope.platform]}独立内容口径</Tag>{' '}
            {scope.source === round.id ? '客户签认于' : '沿用原轮签认'} {fmt(scope.signed, true)}
          </p>
          <p className="muted">仅用于本轮选题及关联发布的复测。检测中心和合同验收仍按四平台展示。</p>
          {ops && round.sealed && <Button onClick={() => go('analysis')}>按原问查看建议</Button>}
        </>
      ) : (
        <>
          <p>默认按四平台分析。需以单平台结果指导内容时，客户可在检测任务提交前单独签认。</p>
          {blocked ? (
            <small>{blocked}。</small>
          ) : !options.length ? (
            <small>没有符合条件的平台。请管理员核对模型、搜索策略、分析授权、合同、费用与调用预算。</small>
          ) : client ? (
            <Form
              key={round.id}
              label="签认独立内容平台"
              submit={async (values) => {
                await act('签认内容平台', {
                  rid: round.id,
                  platform: values.platform,
                  accepted: !!values.accepted,
                  version: 'content-v1',
                })
              }}
            >
              <p className="muted">
                第 {round.no} 轮 · {entries[round.entry]} · {round.config.models} · {round.config.region} ·{' '}
                {round.config.strategy}
              </p>
              <Field
                name="platform"
                label="选择已约定的平台"
                required
                options={{ '': '请选择', ...Object.fromEntries(options.map((p) => [p, platformNames[p]])) }}
              />
              <CheckBox
                name="accepted"
                required
                label="同意本轮全部选题和关联发布复测仅依据所选平台。签认后本轮锁定，不改变四平台验收，也不授权付费调用。"
              />
            </Form>
          ) : (
            <small>如需独立口径，请客户登录后在此签认，再启动采样。</small>
          )}
        </>
      )}
    </Card>
  )
}
function VersionTag({ v }: { v: Version }) {
  return (
    <Tag tone={!v.valid ? 'bad' : v.approved ? 'good' : 'warn'}>
      {!v.valid ? '事实已失效' : v.approved ? '已批准' : v.confirmed ? '待审核' : '待企业确认'}
    </Tag>
  )
}
function Generate({
  close,
  initial,
  done,
}: {
  close: () => void
  initial?: string
  done: (id: string) => void
}) {
  const {
    state: { decisions, validFacts },
    act,
    go,
  } = useApp()
  const options = decisions.filter((d) => canWrite(d.plan.action) && d.plan.evidence.ready)
  const [chosen, set] = useState<string[]>(initial ? [initial] : [])
  const [format, select] = useState<string>(formats[0])
  const selected = options.filter((x) => chosen.includes(x.id))
  const materials = validFacts.filter((f) => selected.some((x) => x.plan.facts.includes(f.id)))
  return (
    <Modal title="按证据生成文稿" close={close} wide>
      {options.length ? (
        <Form
          label="生成草稿"
          disabled={!selected.length || !materials.length}
          submit={async (_, form) => {
            const id = await act('生成文稿', {
              decisions: chosen,
              facts: new FormData(form).getAll('fact'),
              format,
            })
            done(id)
          }}
        >
          <Alert kind="info">
            本地规则起草，不会调用付费模型。可合并同一渠道的多个问题，各小节独立标明词条与事实编号。
          </Alert>
          <h3>选择发文决策</h3>
          <div className="stack tight scroll-box">
            {options.map((d) => (
              <CheckBox
                key={d.id}
                name={d.id}
                checked={chosen.includes(d.id)}
                onChange={(on) => set(on ? [...chosen, d.id] : chosen.filter((x) => x !== d.id))}
                label={
                  <span>
                    {d.qid} · {d.plan.evidence.text}
                    <small>
                      {d.plan.evidence.contentPlatform
                        ? platformNames[d.plan.evidence.contentPlatform] + '独立口径'
                        : '四平台'}{' '}
                      · {fmt(d.created, true)} · {d.plan.channel} · {d.plan.outline}
                    </small>
                  </span>
                }
              />
            ))}
          </div>
          <Field label="稿件形式" name="format" options={[...formats]} onChange={select} />
          <h3>可引用的企业事实</h3>
          {materials.length ? (
            materials.map((f) => (
              <label key={f.id} className="check">
                <input name="fact" type="checkbox" defaultChecked value={f.id} />
                <span>
                  {f.content}
                  <small>
                    {f.label} · {f.id} · 版本 {f.version}
                  </small>
                </span>
              </label>
            ))
          ) : (
            <Alert>
              {selected.length
                ? '选题时未确认有效事实。请先补齐材料并重新保存决策。'
                : '请先选择一个发文决策。'}
            </Alert>
          )}
        </Form>
      ) : (
        <Empty
          title="没有符合条件的发文决策"
          info="审核企业事实后，从有证据的正式封存轮次中选择问题并保存发文决策。"
        >
          <Button onClick={() => go('analysis')}>去优化分析</Button>
        </Empty>
      )}
    </Modal>
  )
}
function Editor({ article: a, close }: { article: Article; close: () => void }) {
  const {
    state: { project, facts, releases, decisions, articles },
    handle,
    session,
    act,
    ops,
    client,
    canReview,
    go,
    select,
  } = useApp()
  const [index, set] = useState(0),
    [edit, change] = useState(false),
    [publish, show] = useState(false),
    [opened, setOpened] = useState(Date.now)
  const v = a.versions[index] || a.versions[0]
  const used = facts.filter((x) => v.facts.includes(x.id))
  const variants = articles.filter(
    (x) =>
      x.id !== a.id &&
      x.channel === a.channel &&
      x.versions[0].sections.length === v.sections.length &&
      x.versions[0].sections.every((s) => v.sections.some((t) => t.decision === s.decision)),
  )
  const registered = releases.filter((l) => l.versionId === v.id)
  return (
    <Modal drawer title={a.channel + ' · 文稿详情'} close={close}>
      <div className="row">
        <VersionTag v={v} />
        <small>{v.origin}</small>
        <span className="spacer" />
        <Choice
          label="切换文稿版本"
          icon={<History />}
          options={Object.fromEntries(a.versions.map((x, i) => [i, '版本 ' + x.version]))}
          value={String(index)}
          change={(s) => {
            set(+s)
            change(false)
            show(false)
          }}
        />
      </div>
      {!!variants.length && (
        <Alert>
          同一渠道还有 {variants.length} 篇同组选题的备选稿。只可批准其中一篇，后续更新请修订批准稿。
        </Alert>
      )}
      {index > 0 && <Alert>此版本已归档，仅供回看。</Alert>}
      {!v.valid && <Alert kind="bad">事实已过期或新增版本。需依据有效事实重新决策和起草。</Alert>}
      {edit ? (
        <Form
          label="保存为新版本"
          cancel={() => change(false)}
          submit={async (data) => {
            await act('修订文稿', { id: v.id, ...data })
            change(false)
          }}
        >
          <Field label="标题" name="title" required defaultValue={v.title} />
          <Field label="正文" name="body" rows={16} required defaultValue={v.body} />
          <small>保留每个问题小节标题和事实原句、编号。任何改稿都将重启审核。</small>
        </Form>
      ) : (
        <>
          <h2>{v.title}</h2>
          <p className="prose box">{v.body}</p>
        </>
      )}
      {ops && index === 0 && v.valid && !edit && (
        <Button onClick={() => change(true)}>
          <PenLine />
          修订文稿
        </Button>
      )}
      <h3>选题与段落依据</h3>
      {v.sections.map((x) => {
        const d = decisions.find((d) => d.id === x.decision)!
        return (
          <div className="box stack tight" key={x.decision}>
            <b>{x.heading}</b>
            <small>
              {d.plan.outline} · {d.plan.why}
            </small>
            <small>
              需求 {d.plan.evidence.demand?.id} · 基线 {x.rid}
            </small>
            <Button
              className="link"
              onClick={() =>
                select({ page: 'monitor', entry: d.plan.evidence.entry, round: x.rid, focus: x.qid })
              }
            >
              查看当时的检测
              <ArrowRight />
            </Button>
          </div>
        )
      })}
      <h3>事实检查</h3>
      {used.map((f) => (
        <div key={f.id}>
          <b>
            {f.label} · V{f.version}
          </b>
          <p>{f.content}</p>
          <small>
            {f.id} · {f.material} · 有效至 {fmt(f.expires)}
          </small>
        </div>
      ))}
      <Alert kind="info">
        规则检查覆盖事实原句、编号、有效期、重复正文、敏感信息及部分价格与宣传风险。对企业事实、引用准确性和适用边界仍需人工审核。
      </Alert>
      <KV
        data={{
          编辑时间: fmt(v.created, true),
          企业确认: fmt(v.confirmed, true),
          审核通过: fmt(v.approved, true),
          审核意见: v.comment,
        }}
      />
      {v.valid && !index && !edit && (
        <>
          {client && !v.confirmed && (
            <Form label="确认企业事实" submit={() => act('确认文稿', { id: v.id })}>
              <CheckBox name="yes" required label="企业已核对本版本全部事实、授权与公开范围" />
            </Form>
          )}
          {canReview &&
            v.confirmed &&
            !v.approved &&
            (v.author === session.user?.id ? (
              <Alert>请由其他审核人批准。</Alert>
            ) : (
              <Form label="批准文稿" submit={(data) => act('批准文稿', { id: v.id, ...data })}>
                <Field name="comment" label="审核意见" rows={2} />
                <CheckBox name="agree" required label="已核对原始事实、正文及渠道许可" />
              </Form>
            ))}
          {v.approved && (
            <>
              <a
                className="btn"
                href={`/api/projects/${project.id}/article/${v.id}`}
                download
                onClick={(e) => downloadLink(e, handle)}
              >
                <Download />
                导出已审文稿
              </a>
              {ops && (
                <Button
                  className="primary"
                  onClick={() => {
                    setOpened(Date.now())
                    show(!publish)
                  }}
                >
                  <Plus />
                  回填发布记录
                </Button>
              )}
              {publish && (
                <Form
                  label="登记人工发布"
                  submit={async (data) => {
                    await act(
                      '登记发布',
                      {
                        ...data,
                        channel: a.channel,
                        published: data.published === localInput(opened) ? opened : timeOf(data.published),
                        versionId: v.id,
                      },
                      '发布记录已登记，待人工核验',
                    )
                    go('publication')
                  }}
                >
                  <Alert>仅记录已由人发布的链接，系统不会对外发文。回填不增加覆盖，须另行核验正文。</Alert>
                  <Field label="发布网址" name="url" type="url" required />
                  <Field
                    label="发布时间"
                    name="published"
                    type="datetime-local"
                    defaultValue={localInput(opened)}
                    required
                  />
                  <Field label="正文位置" name="position" required placeholder="如 第二节第一个问答" />
                </Form>
              )}
            </>
          )}
        </>
      )}
      {registered.map((l) => (
        <Button key={l.id} className="wrap" onClick={() => go('publication', l.id)}>
          {l.verified ? '已核验' : '待核验'} · {l.url}
        </Button>
      ))}
    </Modal>
  )
}
export function Content() {
  const {
    state: { articles, decisions, rounds, validFacts },
    route,
    ops,
    go,
    select,
  } = useApp()
  const [id, set] = useState(route.focus),
    [draft, choose] = useState<string>()
  const active = articles.find((a) => a.id === id)
  return (
    <>
      <Title title="内容生产" sub="选题、事实、文稿与审核记录逐版留存">
        {ops && <Button onClick={() => go('production', 'new')}>新建生产批次</Button>}
        {ops && (
          <Button className="primary" onClick={() => choose('')}>
            <FilePenLine />
            生成文稿
          </Button>
        )}
      </Title>
      <ScopeCard />
      <Card
        title="文稿与审核"
        extra={
          <Button className="link" onClick={() => go('publication')}>
            发布管理
            <ArrowRight />
          </Button>
        }
      >
        {articles.length ? (
          articles.map((a) => (
            <div className="list-row" key={a.id}>
              <div className="grow">
                <b>{a.versions[0].title}</b>
                <small>
                  {a.channel} · V{a.version} · {fmt(a.updated, true)} ·{' '}
                  {a.versions[0].sections.map((t) => t.qid).join('、')}
                </small>
              </div>
              <VersionTag v={a.versions[0]} />
              <Button className="small" onClick={() => set(a.id)}>
                查看文稿
              </Button>
            </div>
          ))
        ) : (
          <Empty title="还没有文稿" info="先按检测结果保存优化决策，再关联企业核实过的公开事实。" />
        )}
      </Card>
      <Card
        title="优化决策与选题"
        extra={
          <Button className="small" onClick={() => go('analysis')}>
            按问题分析
          </Button>
        }
      >
        {decisions.length ? (
          decisions.map((d) => {
            const p = d.plan,
              r = rounds.find((x) => x.id === d.rid)!
            const gap = factGap(
              p.evidence.text,
              validFacts.filter((f) => p.facts.includes(f.id)),
            )
            return (
              <div className="issue stack tight" key={d.id}>
                <div className="row">
                  <Tag tone="info">{p.action}</Tag>
                  <b>
                    {d.qid} · {p.evidence.text}
                  </b>
                  <small>
                    {fmt(d.created, true)} · {p.owner}
                  </small>
                </div>
                <p>{p.outline || p.gap || p.evidence.observation}</p>
                <small>
                  第 {r.no} 轮 · {entries[r.entry]} ·{' '}
                  {p.evidence.contentPlatform
                    ? platformNames[p.evidence.contentPlatform] + '独立口径'
                    : '四平台'}{' '}
                  · {p.channel || '尚未选择渠道'} · {p.facts.length} 条已关联事实
                </small>
                <details>
                  <summary>查看选题依据与复测安排</summary>
                  <KV
                    data={{
                      提问人: p.evidence.audience,
                      需求编号: p.evidence.demand?.id,
                      基线: p.evidence.observation,
                      缺口: p.gap,
                      相反证据: p.counter,
                      渠道理由: p.why,
                      提纲: p.outline,
                      复测: p.retest,
                      事实: p.facts.join('、'),
                      材料: p.materials.join('、'),
                    }}
                  />
                </details>
                <div className="actions">
                  <Button
                    className="small"
                    onClick={() => select({ entry: r.entry, round: r.id, page: 'analysis', focus: d.qid })}
                  >
                    回看分析
                  </Button>
                  {ops &&
                    canWrite(p.action) &&
                    (!gap ? (
                      <Button className="small" onClick={() => choose(d.id)}>
                        按此选题起草
                      </Button>
                    ) : (
                      <Tag tone="warn">待确认材料 · {gap}，需重新决策</Tag>
                    ))}
                </div>
              </div>
            )
          })
        ) : (
          <Empty title="暂无决策记录" />
        )}
      </Card>
      {draft !== undefined && (
        <Generate
          initial={draft}
          close={() => choose(undefined)}
          done={(s) => {
            choose(undefined)
            set(s)
          }}
        />
      )}
      {active && <Editor article={active} close={() => set('')} />}
    </>
  )
}
