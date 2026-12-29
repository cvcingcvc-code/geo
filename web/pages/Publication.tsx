import { useState } from 'react'
import { sameContentConfig } from '../../shared/content-comparison'
import { ArrowRight, CalendarClock, ExternalLink, Link2, Search } from 'lucide-react'
import { channelNotes, publicationIntervals, retestLabels } from '../../shared/production'
import { issueStates, defaultChannels } from '../../shared/content'
import { entries, platformNames, type Platform } from '../../shared/coverage'
import type { Workspace } from '../../server/commands'
import { useApp, fmt } from '../api'
import {
  Action,
  Alert,
  Button,
  Card,
  CheckBox,
  Empty,
  Field,
  Form,
  KV,
  Modal,
  Tag,
  Title,
} from '../components/UI'
type Release = Workspace['releases'][number]
function RetestSettings({ record: l }: { record: Release }) {
  const {
    state: { production, role, reminders, rounds },
    session,
    ops,
    act,
  } = useApp()
  const remaining = reminders.filter((m) => m.release === l.id && !m.completedRound)
  const jobs = production.retests.filter((d) => remaining.some((m) => m.id === d.reminder))
  const admin = role === 'admin' && !!session.user?.admin
  const [api, enable] = useState(false)
  if (!ops || !remaining.length) return null
  const pending = remaining.filter(
    (m) => !jobs.some((d) => d.reminder === m.id && d.rid && d.state === 'started'),
  )
  const eligible =
    admin &&
    !session.demo &&
    pending.length > 0 &&
    pending.every((m) => rounds.find((r) => r.id === m.rid)?.entry === 'api')
  const active = jobs.filter((d) => !d.rid && d.state === 'scheduled')
  return (
    <div className="box stack">
      <h3>复测调度</h3>
      <small>
        采样范围 ·{' '}
        {l.contentPlatforms.map((p) => (p ? platformNames[p] + '独立内容口径' : '四平台')).join('、')}
      </small>
      <small>
        待复测 {remaining.length} 项 · 已排队 {active.length} 项 · 已建轮{' '}
        {jobs.filter((d) => !!d.rid).length} 项
      </small>
      {session.demo ? (
        <Alert kind="info">
          仅演练建轮、人工录入和审核。不会访问真实平台。
          {import.meta.env.MODE === 'netlify' ? '浏览器演示请到期后手动执行。' : ''}
        </Alert>
      ) : (
        <p>
          启用后按原入口和配置创建正式轮，默认由运营采样，审核封存后关联复测。相同时间和配置可共用一轮。
        </p>
      )}
      {active.some((d) => !!d.api) && (
        <Alert>
          已授权官方 API。每轮上限 {active.find((d) => d.api)?.maxCalls} 次，
          {(active.find((d) => d.api)?.maxCents || 0) / 100} 元。暂停仅影响未建轮的计划。
        </Alert>
      )}
      {l.checks[0]?.result === '通过' && pending.length > 0 && (!jobs.some((d) => !!d.api) || admin) && (
        <Form
          label={api ? '授权并启用自动复测' : session.demo ? '启用演练计划' : '启用到期建轮'}
          submit={async (v) => {
            await act(
              '自动复测设置',
              {
                release: l.id,
                enabled: true,
                api,
                approved: !!v.approved,
                maxCalls: Number(v.maxCalls || 0),
                maxCents: Number(v.maxCents || 0),
              },
              '已更新到期计划',
            )
            enable(false)
          }}
        >
          {eligible && (
            <CheckBox
              key={String(api)}
              name="api"
              checked={api}
              onChange={enable}
              label="同时授权未建轮计划自动提交官方 API（可能产生费用）"
            />
          )}
          {api && (
            <>
              <div className="grid2">
                <Field name="maxCalls" type="number" label="每轮调用次数上限" min={1} max={8000} required />
                <Field
                  name="maxCents"
                  label="每轮费用上限（分）"
                  type="number"
                  min={0}
                  max={10000000}
                  required
                />
              </div>
              <CheckBox
                name="approved"
                required
                label={
                  '我已核对 ' +
                  pending.length +
                  ' 个到期计划的授权、预算、地区和单价，授权按以上逐轮上限提交官方 API。'
                }
              />
            </>
          )}
        </Form>
      )}
      {!!active.length && (admin || active.every((d) => !d.api)) && (
        <Action run={() => act('自动复测设置', { release: l.id, enabled: false }, '已暂停未建轮计划')}>
          暂停未建轮计划
        </Action>
      )}
    </div>
  )
}
function Inspect({ record: l, close }: { record: Release; close: () => void }) {
  const {
    canReview,
    session,
    act,
    go,
    select,
    state: { articles, rounds },
  } = useApp()
  const [result, set] = useState('通过')
  const [days, preset] = useState('7,30')
  const article = articles.find((a) => a.versions.some((v) => v.id === l.versionId))!
  const v = article.versions.find((x) => x.id === l.versionId)!
  function evidence(rid: string, qid: string, platform?: Platform) {
    const r = rounds.find((x) => x.id === rid)!
    select({ round: rid, entry: r.entry, page: 'monitor', focus: platform ? qid + ':' + platform : qid })
  }
  return (
    <Modal title="发布核验与引用反查" close={close} drawer>
      <div className="row">
        <Tag tone={l.checks[0]?.result === '通过' ? 'good' : 'warn'}>
          {l.checks[0]?.result === '通过' ? '已核验' : l.checks[0]?.result || '待核验'}
        </Tag>
        {l.late && <Tag tone="warn">事后补录</Tag>}
        <strong>
          {l.channel} · V{v.version}
        </strong>
      </div>
      <h2>{v.title}</h2>
      <a href={l.url} target="_blank" rel="noopener noreferrer nofollow">
        {l.url} <ExternalLink size={14} />
      </a>
      <KV
        data={{
          选题依据: l.contentPlatforms
            .map((p) => (p ? platformNames[p] + '独立内容口径' : '四平台'))
            .join('、'),
          发布时间: fmt(l.published, true),
          记录时间: fmt(l.created, true),
          审批时间: fmt(v.approved, true),
          段落位置: l.position,
          核验依据: l.verification,
        }}
      />
      <details>
        <summary>对照已批准版本正文</summary>
        <p className="prose">{v.body}</p>
        <Button className="link" onClick={() => go('content', article.id)}>
          文稿历史
        </Button>
      </details>
      <div className="stack tight">
        <h3>原计划回答的问题 · {l.sections.length}</h3>
        {l.sections.map((t) => (
          <Button key={t.decision} className="link wrap" onClick={() => evidence(t.rid, t.qid)}>
            {t.heading}
          </Button>
        ))}
      </div>
      <div className="stack tight">
        <h3>回答实际引用 · {l.citations.length} 个格</h3>
        {l.citations.length ? (
          l.citations.map((c) => (
            <Button
              className="link wrap"
              key={c.attempt}
              onClick={() => evidence(c.rid, c.qid, c.platform)}
            >
              {c.qid} · {platformNames[c.platform]} · 第 {rounds.find((r) => r.id === c.rid)?.no} 轮 ·{' '}
              {entries[rounds.find((r) => r.id === c.rid)!.entry]} · {fmt(c.observed, true)}
            </Button>
          ))
        ) : (
          <small>暂无获准核查的直接引用，不推断该页面是否被抓取。</small>
        )}
      </div>
      <div className="stack tight">
        <h3>相同条件下复测提及企业 · {l.hits.length} 条记录</h3>
        {l.hits.map((x) => (
          <Button
            className="link wrap"
            key={x.rid + x.qid}
            onClick={() => evidence(x.rid, x.qid, x.platform)}
          >
            {x.qid} · 第 {rounds.find((r) => r.id === x.rid)?.no} 轮 ·{' '}
            {entries[rounds.find((r) => r.id === x.rid)!.entry]} · {platformNames[x.platform]} ·{' '}
            {fmt(x.observed, true)}
          </Button>
        ))}
        <small>
          每轮每题一条，点击查看该轮最近一次命中。跨轮记录不能相加为覆盖数，也不能据此归因于该篇内容。
        </small>
      </div>
      <div className="box stack tight">
        <h3>检索与推荐</h3>
        <p>
          同题搜索列表出现文章 {l.searched.length} 格，明确推荐企业 {l.recommendations.length} 格。
        </p>
        {l.searched.map((x) => (
          <Button key={x.attempt} className="link wrap" onClick={() => evidence(x.rid, x.qid, x.platform)}>
            检索列表 · {platformNames[x.platform]} · {x.qid} · {fmt(x.observed, true)}
          </Button>
        ))}
        {l.recommendations.map((x) => (
          <Button key={x.attempt} className="link wrap" onClick={() => evidence(x.rid, x.qid, x.platform)}>
            明确推荐 · {platformNames[x.platform]} · {x.qid} · {fmt(x.observed, true)}
          </Button>
        ))}
        <small>
          仅统计发布后同问、同入口、同配置且证据可分析的记录。搜索列表、直接引用、正文提及和明确推荐分别统计。零条表示暂无符合条件的证据。
        </small>
      </div>
      <RetestSettings record={l} />
      <h3>页面核验记录</h3>
      {l.checks.map((c) => (
        <div className="box" key={c.id}>
          <b>
            {c.result} · {fmt(c.created, true)}
          </b>
          <p>{c.note}</p>
        </div>
      ))}
      {canReview && l.author !== session.user?.id && (
        <Form
          label="提交页面核验"
          submit={async (v) => {
            await act('核验发布', {
              id: l.id,
              ...v,
              public: !!v.public,
              matched: !!v.matched,
              days: v.days ? v.days.split(/[，,、]/).map(Number) : undefined,
            })
            close()
          }}
        >
          <Field
            name="result"
            label="核验结果"
            defaultValue="通过"
            options={[...issueStates]}
            onChange={set}
          />
          <Field
            name="note"
            label="核验依据与前后差异"
            required
            rows={3}
            placeholder="写明无需登录、原文位置及与审核版本的比对结果"
          />
          {result === '通过' && (
            <>
              {!l.verified && (
                <>
                  <Field
                    key={days}
                    name="days"
                    label="复测日（以发布时间为起点）"
                    required
                    defaultValue={days}
                    hint="可自定义 1 至 365 天，最多 8 个时间点，以逗号分隔。"
                  />
                  <Button className="small" onClick={() => preset('7,15,30')}>
                    使用第 7、15、30 天
                  </Button>
                  <Button className="small" onClick={() => preset(publicationIntervals.join(','))}>
                    使用第 1、3、7、14、30 天
                  </Button>
                </>
              )}
              <CheckBox name="public" required label="已检查页面可公开访问且正文可读" />
              <CheckBox name="matched" required label="逐段核对过正文、版本与问题对应关系" />
            </>
          )}
        </Form>
      )}
    </Modal>
  )
}
const effects = [
  ['已登记', (_: Release) => true],
  ['页面通过', (x: Release) => x.checks[0]?.result === '通过'],
  ['进入搜索', (x: Release) => x.searched.length > 0],
  ['回答引用', (x: Release) => x.citations.length > 0],
  ['提及品牌', (x: Release) => x.hits.length > 0],
  ['推荐品牌', (x: Release) => x.recommendations.length > 0],
] as const
export function Publication() {
  const {
    route,
    state: { releases, reminders, rounds, channels, articles, production, contentPlatformByRound },
    act,
    ops,
    select,
    go,
  } = useApp()
  const [mode, set] = useState(route.focus),
    [search, find] = useState('')
  const close = () => set('')
  const l = releases.find((x) => x.id === mode)
  const [effect, showEffect] = useState(0)
  const [scope, selectScope] = useState<string>('all')
  const inScope = new Set(rounds.filter((x) => x.entry === scope).map((x) => x.id))
  const seen = ({ rid }: { rid: string }) => inScope.has(rid)
  const scoped =
    scope === 'all'
      ? releases
      : releases
          .filter((l) => l.sections.some(seen))
          .map((l) => ({
            ...l,
            sections: l.sections.filter(seen),
            searched: l.searched.filter(seen),
            citations: l.citations.filter(seen),
            hits: l.hits.filter(seen),
            recommendations: l.recommendations.filter(seen),
          }))
  const matches = scoped.filter((l) =>
    (l.url + l.channel + l.sections.map((x) => x.qid).join()).toLowerCase().includes(search.toLowerCase()),
  )
  const links = matches.filter(effects[effect][1])
  const now = Date.now()
  return (
    <>
      <Title title="发布与复测" sub="核对实际发布页面，跟进同一原问、入口与配置的复测">
        {ops && <Button onClick={() => go('production')}>渠道排期与回填</Button>}
        <Button onClick={() => set('channel')}>
          <Link2 />
          渠道管理
        </Button>
        <Button className="primary" onClick={() => go('content')}>
          查看已审文稿
          <ArrowRight />
        </Button>
      </Title>
      <Card
        title="发布记录"
        extra={
          <label className="search">
            <Search />
            <input
              aria-label="反查发布记录"
              value={search}
              onChange={(e) => find(e.target.value)}
              placeholder="网址、渠道或问题编号"
            />
          </label>
        }
      >
        {!!releases.length && (
          <div className="stack tight">
            <div className="row">
              <label>
                关注入口　
                <select
                  aria-label="发布效果检测入口"
                  value={scope}
                  onChange={(e) => selectScope(e.target.value)}
                >
                  <option value="all">全部入口</option>
                  {[...new Set(rounds.map((r) => r.entry))].map((key) => (
                    <option key={key} value={key}>
                      {entries[key]}
                    </option>
                  ))}
                </select>
              </label>
              <small>按当前检索条件统计，每条发布记录在同一指标内只计一次。</small>
            </div>
            <div role="group" aria-label="发布效果筛选" className="release-effects">
              {effects.map(([label, match], i) => (
                <Button
                  key={label}
                  aria-pressed={i === effect}
                  className={i === effect ? 'primary' : ''}
                  onClick={() => showEffect(i)}
                >
                  <span>{label}</span>
                  <strong>{matches.filter(match).length}</strong>
                </Button>
              ))}
            </div>
            <small>
              仅展示最近核验通过且原轮及相应复测证据仍可分析的效果。搜索和引用按复测结果中的网址统计，品牌提及和推荐按关联原问统计，均不证明发布带来了变化。
            </small>
          </div>
        )}
        {links.length ? (
          links.map((x) => {
            const article = articles.find((a) => a.versions.some((v) => v.id === x.versionId))!
            const v = article.versions.find((v) => v.id === x.versionId)!
            return (
              <div key={x.id} className="list-row">
                <div className="grow">
                  <div className="row">
                    <Tag tone={x.checks[0]?.result === '通过' ? 'good' : 'warn'}>
                      {x.checks[0]?.result === '通过' ? '已核验' : x.checks[0]?.result || '待核验'}
                    </Tag>
                    <b>{v.title}</b>
                  </div>
                  <p>{x.url}</p>
                  <small>
                    {x.channel} · V{v.version} · {fmt(x.published, true)} · 关联 {x.sections.length}{' '}
                    题，实际引用 {x.citations.length} 格，复测提及 {x.hits.length} 条，搜索出现{' '}
                    {x.searched.length} 格，明确推荐 {x.recommendations.length} 格
                  </small>
                </div>
                <Button className="small" onClick={() => set(x.id)}>
                  核验与反查
                </Button>
              </div>
            )
          })
        ) : (
          <Empty
            title={releases.length ? '没有符合条件的发布记录' : '尚未发布文章'}
            info={
              releases.length
                ? '可切换到「已登记」、选择全部入口或清空搜索。'
                : '请在已审文稿中回填人工发布记录。没有文章也能做基线和常规监测。'
            }
          />
        )}
      </Card>
      <Card
        title={
          <>
            <CalendarClock />
            复测日历
          </>
        }
        extra={
          <Button className="small" onClick={() => go('monitor')}>
            常规监测
          </Button>
        }
      >
        {reminders.length ? (
          reminders.map((m) => {
            const l = releases.find((x) => x.id === m.release)!
            const r = rounds.find((x) => x.id === m.rid)!
            const task = production.retests.find((d) => d.reminder === m.id)
            const platform = contentPlatformByRound[m.rid]
            const after = rounds.filter(
              (x) =>
                x.sealed &&
                x.starts >= m.due &&
                contentPlatformByRound[x.id] === platform &&
                sameContentConfig(r, x, platform) &&
                x.no > r.no &&
                x.entry === r.entry &&
                x.scope === 'formal' &&
                !reminders.some(
                  (other) =>
                    other.release === m.release && other.rid === m.rid && other.completedRound === x.id,
                ),
            )
            return (
              <div className="issue stack tight" key={m.id}>
                <div className="row">
                  <b>
                    {fmt(m.due, true)} · 发布后第 {m.days} 天
                  </b>
                  <Tag tone={m.completedRound ? 'good' : m.due <= now ? 'warn' : 'info'}>
                    {m.completedRound ? '已完成' : m.due <= now ? '已到期' : '待复测'}
                  </Tag>
                </div>
                <p>{l.url}</p>
                <small>
                  {platform ? platformNames[platform] + '独立内容口径' : '四平台'} · {entries[r.entry]} ·{' '}
                  {r.config.region} · {r.config.strategy} · {r.config.params} · 题库 V{r.version}
                </small>
                {l.sections
                  .filter((t) => t.rid === m.rid)
                  .map((s) => (
                    <Button
                      className="link wrap"
                      key={s.decision}
                      onClick={() => select({ page: 'monitor', entry: r.entry, round: r.id, focus: s.qid })}
                    >
                      {s.heading}
                    </Button>
                  ))}
                {task && !m.completedRound && (
                  <div className="stack tight">
                    <div className="row">
                      <Tag tone={task.state === 'blocked' ? 'warn' : 'info'}>
                        {retestLabels[task.state]}
                      </Tag>
                      <small>{task.note}</small>
                    </div>
                    <div className="actions">
                      {task.rid && (
                        <Button
                          className="small"
                          onClick={() => select({ page: 'monitor', entry: r.entry, round: task.rid! })}
                        >
                          进入复测轮
                        </Button>
                      )}
                      {ops &&
                        !task.api &&
                        m.due <= now &&
                        (task.state === 'scheduled' ||
                          (task.state === 'started' && after.some((x) => x.id === task.rid))) && (
                          <Action
                            className="small"
                            run={() => act('执行到期复测', { id: m.id }, '已执行到期任务')}
                          >
                            {task.rid ? '关联封存轮次' : '执行到期建轮'}
                          </Action>
                        )}
                    </div>
                  </div>
                )}
                {m.completedRound ? (
                  <Button
                    className="link wrap"
                    onClick={() => select({ page: 'home', entry: r.entry, round: m.completedRound! })}
                  >
                    查看复测 · {m.note}
                  </Button>
                ) : (
                  ops && (
                    <div className="actions">
                      <Button className="small" onClick={() => set(l.id)}>
                        管理复测计划
                      </Button>
                      <Button
                        className="small"
                        disabled={task?.state === 'scheduled' || task?.state === 'started'}
                        onClick={() =>
                          select({ page: 'monitor', entry: r.entry, round: r.id, focus: '@repeat:' + m.id })
                        }
                      >
                        按原配置安排检测
                      </Button>
                      {after.length > 0 && (
                        <Button className="small" onClick={() => set(m.id)}>
                          关联已完成复测
                        </Button>
                      )}
                    </div>
                  )
                )}
                {mode === m.id && (
                  <Modal title="关联复测" close={close}>
                    <Form
                      label="保存复测"
                      submit={async (v) => {
                        await act('关联复测', { id: m.id, ...v })
                        close()
                      }}
                    >
                      <Field
                        label="匹配轮次"
                        name="rid"
                        options={Object.fromEntries(
                          after.map((x) => [x.id, '第 ' + x.no + ' 轮 · ' + x.label]),
                        )}
                      />
                      <Field name="note" rows={3} required label="同期改站、活动或平台变化" />
                    </Form>
                  </Modal>
                )}
              </div>
            )
          })
        ) : (
          <Empty title="暂无发布后复测计划" info="完成网页正文核验后，按核验人指定的日期生成提醒。" />
        )}
      </Card>
      {l && <Inspect record={l} close={close} />}
      {mode === 'channel' && (
        <Modal title="发布渠道" close={close}>
          <p>可在批量生产中选择目标渠道、调整排期并导出适配稿件。发布操作由获授权人员手动完成。</p>
          {defaultChannels.map((channel) => (
            <div key={channel}>
              <b>{channel}</b>
              <p>{channelNotes[channel]}</p>
            </div>
          ))}
          {channels.map((c) => (
            <div key={c.id}>
              <b>
                {c.name} · {c.domain}
              </b>
              <small>{c.note}</small>
            </div>
          ))}
          {ops && (
            <Form
              label="添加渠道"
              submit={async (v) => {
                await act('新建渠道', v)
                close()
              }}
            >
              <Field label="渠道名称" name="name" required />
              <Field name="domain" label="核准域名" required placeholder="news.example" />
              <Field label="受众与授权范围" name="note" rows={2} required />
              <Alert kind="info">只登记人工发布渠道，不会自动对外发稿。</Alert>
            </Form>
          )}
        </Modal>
      )}
    </>
  )
}
