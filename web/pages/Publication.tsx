import { useState } from 'react'
import { ArrowRight, CalendarClock, ExternalLink, Link2, Search } from 'lucide-react'
import { issueStates, defaultChannels } from '../../shared/content'
import { entries, platformNames, type Platform } from '../../shared/coverage'
import type { Workspace } from '../../server/commands'
import { useApp, fmt } from '../api'
import { Alert, Button, Card, CheckBox, Empty, Field, Form, KV, Modal, Tag, Title } from '../components/UI'
type Release = Workspace['releases'][number]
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
  const article = articles.find((a) => a.versions.some((v) => v.id === l.versionId))!
  const v = article.versions.find((x) => x.id === l.versionId)!
  function evidence(rid: string, qid: string, platform?: Platform) {
    const r = rounds.find((x) => x.id === rid)!
    select({ round: rid, entry: r.entry, page: 'monitor', focus: platform ? qid + ':' + platform : qid })
  }
  return (
    <Modal title="发布核验与引用反查" close={close} drawer>
      <div className="row">
        <Tag tone={l.verified ? 'good' : 'warn'}>{l.verified ? '已核验' : '待核验'}</Tag>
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
                <Field name="days" label="复测日（以发布时间为起点）" required defaultValue="7,30" />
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
export function Publication() {
  const {
    route,
    state: { releases, reminders, rounds, channels, articles },
    act,
    ops,
    select,
    go,
  } = useApp()
  const [mode, set] = useState(route.focus),
    [search, find] = useState('')
  const close = () => set('')
  const l = releases.find((x) => x.id === mode)
  const links = releases.filter((l) =>
    (l.url + l.channel + l.sections.map((x) => x.qid).join()).toLowerCase().includes(search.toLowerCase()),
  )
  const now = Date.now()
  return (
    <>
      <Title title="发布与复测" sub="核对实际发布页面，跟进同一原问、入口与配置的复测">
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
                    题，实际引用 {x.citations.length} 格，复测提及 {x.hits.length} 条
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
            title={search ? '没有匹配链接' : '尚未发布文章'}
            info="请在已审文稿中回填人工发布记录。没有文章也能做基线和常规监测。"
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
            const after = rounds.filter(
              (x) => x.sealed && x.starts >= m.due && x.signature === r.signature && x.no > r.no,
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
                  {entries[r.entry]} · {r.config.region} · {r.config.strategy} · {r.config.params} · 题库 V
                  {r.version}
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
                      <Button
                        className="small"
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
          <p>内置渠道 · {defaultChannels.join('、')}</p>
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
