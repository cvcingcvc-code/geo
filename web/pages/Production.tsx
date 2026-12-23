import { useState } from 'react'
import { CalendarClock, ClipboardList, Download, Plus, Search, Upload } from 'lucide-react'
import { batchSources, channelNotes, publicationIntervals, type BatchSource } from '../../shared/production'
import { importLabels, listCSV, releaseRows, channelDraft } from '../../shared/production-files'
import { defaultChannels, formats } from '../../shared/content'
import { entries } from '../../shared/coverage'
import type { Workspace } from '../../server/commands'
import { useApp, fmt, localInput, request, timeOf } from '../api'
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
import './production.css'

type Batch = Workspace['production']['batches'][number]
type Task = Workspace['production']['items'][number]
type Version = Workspace['articles'][number]['versions'][number]
const sizes = [10, 30, 50, 100]
const workflow = ['全部', '待补充', '可起草', '待确认', '待审核', '已批准', '已发布']
const isFormal = (source: string) => source === 'opportunities' || source === 'decisions'
const status = (task: Task, v?: Version, published?: boolean) =>
  !v
    ? task.reason
      ? '待补充'
      : '可起草'
    : !v.valid
      ? '待补充'
      : published
        ? '已发布'
        : v.approved
          ? '已批准'
          : v.confirmed
            ? '待审核'
            : '待确认'

function collect(state: Workspace, batch: Batch) {
  const versions = new Map(state.articles.map((a) => [a.id, a.versions[0]]))
  const releases = new Map<string, Workspace['releases']>()
  for (const x of state.releases) releases.set(x.versionId, [...(releases.get(x.versionId) || []), x])
  return state.production.items
    .filter((t) => t.batch === batch.id)
    .map((t) => {
      const v = versions.get(t.article || '')
      const current = v ? releases.get(v.id) || [] : []
      return { t, v, current, label: status(t, v, !!current.length) }
    })
}
type Row = ReturnType<typeof collect>[number]

function download(name: string, content: string | Uint8Array) {
  const blob =
    typeof content === 'string'
      ? new Blob([content], { type: 'text/csv;charset=utf-8' })
      : new Blob([new Uint8Array(content)], { type: 'application/zip' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function ScheduleFields({ batch }: { batch?: Batch }) {
  const { session } = useApp()
  return (
    <>
      <Field
        name="owner"
        label="负责人"
        defaultValue={batch?.owner || session.user?.displayName}
        required
        maxLength={100}
      />
      <div className="grid2">
        <Field
          name="start"
          label="首篇计划时间"
          type="datetime-local"
          defaultValue={localInput(batch?.start)}
          required
        />
        <Field
          name="days"
          label="排期跨度（天）"
          type="number"
          min={1}
          max={365}
          defaultValue={batch?.days || 30}
          required
        />
      </div>
    </>
  )
}

function NewBatch({ size, close, done }: { size: number; close: () => void; done: (id: string) => void }) {
  const {
    state: { rounds, round, channels },
    route,
    act,
  } = useApp()
  const picked = route.focus.startsWith('picked:')
    ? route.focus.slice(7).split(',').filter(Boolean)
    : undefined
  const available = rounds.filter((r) => r.sealed && r.scope === 'formal')
  const [source, choose] = useState<BatchSource>(
    route.focus === 'career' ? 'career' : picked || !available.length ? 'candidates' : 'opportunities',
  )
  const [count, setCount] = useState(picked?.length ?? size)
  const [channel, setChannel] = useState(route.focus === 'career' ? '百度百家号' : '官网')
  const official = isFormal(source)
  const options = [...new Set([...defaultChannels, ...channels.filter((c) => c.active).map((c) => c.name)])]
  return (
    <Modal title="新建生产批次" close={close} drawer>
      <Form
        label="创建批次"
        submit={async (data) => {
          const id = await act(
            '创建生产批次',
            {
              ...data,
              qids: picked,
              count: Number(data.count),
              days: Number(data.days),
              start: timeOf(data.start),
              draft: !!data.draft,
            },
            '已创建，请核对本批数量和资料缺口',
          )
          done(id)
        }}
      >
        {picked && <Alert kind="info">已选 {picked.length} 条，仅处理本项目中符合来源的独立问题。</Alert>}
        <Field
          name="source"
          label="选题来源"
          defaultValue={source}
          options={batchSources}
          onChange={(v) => {
            choose(v as BatchSource)
            if (v === 'career') {
              setChannel('百度百家号')
              setCount(100)
            }
          }}
        />
        {official ? (
          <Field
            name="rid"
            label="正式封存轮次"
            required
            defaultValue={round?.sealed && round.scope === 'formal' ? round.id : available[0]?.id}
            options={Object.fromEntries(
              available.map((r) => [r.id, '第 ' + r.no + ' 轮 · ' + entries[r.entry] + ' · ' + r.label]),
            )}
            hint={
              available.length
                ? '按问题价值、未覆盖情况和证据完整程度排序。'
                : '请先完成客户签认及正式检测，或切换为候选排期。'
            }
          />
        ) : (
          <Alert kind="info">仅创建选题与排期。签认、原问检测和公开资料核实后，再按正式轮次起草。</Alert>
        )}
        <div className="row">
          {sizes.map((n) => (
            <Button className={'small ' + (count === n ? 'soft' : '')} key={n} onClick={() => setCount(n)}>
              {n} 篇
            </Button>
          ))}
        </div>
        <Field
          key={count}
          name="count"
          label="计划篇数"
          required
          type="number"
          min={1}
          max={500}
          defaultValue={count}
          hint="可自定义 1 至 500 篇。问题不足时保留实际数量，不填充重复内容。"
        />
        <div className="grid2">
          <Field
            name="format"
            label="内容类型"
            options={[...formats]}
            key={source}
            defaultValue={source === 'career' ? '职场知识' : '官网文章'}
          />
          <Field
            name="channel"
            label="目标渠道"
            key={channel}
            options={options}
            defaultValue={channel}
            onChange={setChannel}
          />
        </div>
        <small>{channelNotes[channel] || channels.find((c) => c.name === channel)?.note}</small>
        <ScheduleFields />
        {official && (
          <CheckBox name="draft" checked label="按已保存的本渠道决策起草，缺少公开事实时仅列待补项" />
        )}
      </Form>
    </Modal>
  )
}

function Import({ close, rows }: { close: () => void; rows: Row[] }) {
  const { act } = useApp()
  const valid = rows.filter((x) => x.v?.approved && x.v.valid && !x.current.length)
  return (
    <Modal title="批量回填发布链接" close={close}>
      <p>
        当前批次有 {valid.length}{' '}
        个已批准、尚未回填的版本。下载模板后填写公开链接、正文位置与北京时间，删除未发布的空行。
      </p>
      <Button
        onClick={() =>
          download('发布回填模板.csv', listCSV([importLabels, ...valid.map((x) => [x.v!.id, '', '', ''])]))
        }
      >
        <Download />
        下载回填模板
      </Button>
      <Form
        label="核对并登记"
        submit={async (_, form) => {
          const file = form.querySelector('input')?.files?.[0]
          if (!file || file.size > 2000000) throw Error('请上传不超过 2 MB 的 UTF-8 CSV 文件。')
          const records = await releaseRows(await file.text())
          const ids = new Set(rows.map((x) => x.v?.id))
          if (records.some((x) => !ids.has(x.versionId)))
            throw Error('模板中存在非本批次版本，请核对版本编号。')
          await act(
            '批量回填发布',
            { rows: records },
            '已登记 ' + records.length + ' 条发布链接，请安排独立核验',
          )
          close()
        }}
      >
        <label className="field">
          <span>上传回填 CSV</span>
          <input type="file" accept=".csv,text/csv" required />
        </label>
        <Alert kind="info">
          请填写实际发布时间，如 2026-12-23 16:20:30。整批核对通过才会保存，链接仍需独立审核。
        </Alert>
      </Form>
    </Modal>
  )
}

function Export({ close, batch }: { close: () => void; batch: Batch }) {
  const { route } = useApp()
  return (
    <Modal title="导出排期与渠道稿件" close={close}>
      <Form
        label="下载 ZIP"
        submit={async (data) => {
          const state = await request<Workspace>(
            '/projects/' + route.pid + '?' + new URLSearchParams(route),
          )
          const b = state.production.batches.find((x) => x.id === batch.id)
          if (!b || !['admin', 'operator'].includes(state.role))
            throw Error('批次不可访问，请检查项目与权限。')
          const { zipSync, strToU8 } = await import('fflate')
          const files: Record<string, Uint8Array> = {}
          const lines = [
            [
              '企业',
              '问题编号',
              '原问',
              '关键词',
              '意图',
              '类型',
              '选题',
              '目标渠道',
              '北京时间',
              '负责人',
              '优先分',
              '状态',
              '待补项',
              '版本编号',
              '版本',
              '事实编号',
              '发布链接',
              '复测关联轮次',
              '来源排期任务',
              '任务编号',
            ],
          ]
          for (const { t, v, label, current } of collect(state, b)) {
            const urls = new Set(current.map((c) => c.id))
            const after = state.reminders
              .filter((m) => urls.has(m.release) && m.completedRound)
              .map((m) => m.completedRound)
              .join('、')
            lines.push([
              state.project.name,
              t.qid,
              t.plan.text,
              t.plan.keyword,
              t.plan.intent,
              b.format,
              t.title,
              b.channel,
              fmt(t.scheduled, true),
              t.owner,
              String(t.plan.score),
              label,
              t.reason || t.plan.needed.join(' '),
              v?.id || '',
              v ? String(v.version) : '',
              v?.facts.join('、') || '',
              current.map((c) => c.url).join('、'),
              after,
              t.plan.originItem || '',
              t.id,
            ])
            if (!v?.valid || !data.include || (!v.approved && !data.drafts)) continue
            const converted = channelDraft(
              v,
              b.channel,
              data.kind === 'Markdown' ? 'Markdown' : data.kind === '纯文本' ? '纯文本' : '自动',
              state.channels.find((c) => c.name === b.channel)?.note,
            )
            files[
              '稿件/' +
                String(t.position).padStart(3, '0') +
                '-' +
                t.qid +
                '-V' +
                v.version +
                '-' +
                label +
                '.' +
                converted.ext
            ] = strToU8(converted.body)
          }
          files['内部排期与发布清单.csv'] = strToU8(listCSV(lines))
          download('内容生产-' + fmt(b.start) + '.zip', zipSync(files))
          close()
        }}
      >
        <Field
          name="kind"
          label="稿件格式"
          options={{ 自动: '自动适配渠道', Markdown: 'Markdown', 纯文本: '纯文本' }}
        />
        <CheckBox name="include" checked label="附带事实有效的已批准稿件" />
        <CheckBox name="drafts" label="同时附带内部待审稿件（标注请勿发布）" />
        <Alert kind="info">
          含内部排期和资料缺口清单。稿件排版会移除内部编号，请人工比对后再发稿。失效事实与原始采样证据不会导出。
        </Alert>
      </Form>
    </Modal>
  )
}

function InspectTask({ batch, row, close }: { batch: Batch; row: Row; close: () => void }) {
  const { state, go, select, ops, act } = useApp()
  const { t, v, current, label } = row,
    p = t.plan
  const baseline = state.rounds.find((r) => r.id === batch.rid)
  const sources = state.facts.filter((f) => v?.facts.includes(f.id))
  return (
    <Modal title={t.qid + ' · 选题与依据'} close={close} drawer>
      <div className="row">
        <Tag tone={t.reason ? 'warn' : 'info'}>{label}</Tag>
        <small>
          {t.owner} · {fmt(t.scheduled, true)} · {batch.channel}
        </small>
      </div>
      <h2>{v?.title || t.title}</h2>
      {t.reason && <Alert>{t.reason}</Alert>}
      <KV
        data={{
          企业: state.project.name,
          客户疑问: p.text,
          核心关键词: p.keyword || '待核对',
          用户意图: p.intent || '待核对',
          优先分: p.score + ' / 100',
          观察: p.observation,
          推测: p.assumption,
          未知: p.unknown,
          建议页面: p.page,
          建议动作: p.next,
          复测建议: '核验发布后第 ' + publicationIntervals.join('、') + ' 天，同问同入口复测。',
        }}
      />
      {!!p.needed.length && (
        <details open={!v}>
          <summary>准备与核对清单 · {p.needed.length}</summary>
          <ul>
            {p.needed.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      )}
      {sources.map((f) => (
        <div key={f.id} className="box">
          <b>
            {f.label} · V{f.version}
          </b>
          <p>{f.content}</p>
          <small>
            来源 · {state.materials.find((m) => m.id === f.material)?.locator} · 有效至 {fmt(f.expires)}
          </small>
        </div>
      ))}
      {current.map((l) => {
        const due = state.reminders.filter((m) => m.release === l.id)
        return (
          <div key={l.id} className="box stack tight">
            <b>
              {l.checks[0]?.result === '通过' ? '页面可读' : '页面待核验'} · {fmt(l.published, true)}
            </b>
            <p>{l.url}</p>
            <small>
              搜索结果 {l.searched.length} 格 · 引用 {l.citations.length} 格 · 提及 {l.hits.length} 条 ·
              推荐 {l.recommendations.length} 格
            </small>
            <Button className="link" onClick={() => go('publication', l.id)}>
              查看发布与复测 · 已关联 {due.filter((m) => m.completedRound).length} / {due.length}
            </Button>
          </div>
        )
      })}
      <div className="actions">
        {v ? (
          <Button className="primary" onClick={() => go('content', t.article!)}>
            查看文稿与审核 · V{v.version}
          </Button>
        ) : (
          ops &&
          baseline && (
            <Action
              className="primary"
              run={() => act('按批起草', { batch: batch.id, item: t.id }, '已重新核实选题条件')}
            >
              核对并起草
            </Action>
          )
        )}
        {baseline ? (
          <Button
            onClick={() =>
              select({ page: 'analysis', entry: baseline.entry, round: baseline.id, focus: t.qid })
            }
          >
            查看原问决策
          </Button>
        ) : (
          <Button onClick={() => go('questions', t.qid)}>核对候选问题</Button>
        )}
        <Button onClick={() => go('research')}>查看调研资料</Button>
      </div>
    </Modal>
  )
}

export function Production() {
  const { ops, state, route, act } = useApp()
  const { batches } = state.production
  const [mode, set] = useState(
    ['career', 'new'].includes(route.focus) || route.focus.startsWith('picked:') ? 'new' : '',
  )
  const [count, size] = useState(route.focus === 'career' ? 100 : 10)
  const [id, choose] = useState(route.focus)
  const [query, find] = useState('')
  const [filter, show] = useState('全部')
  const [page, change] = useState(0)
  const batch = batches.find((b) => b.id === id) || batches[0]
  const rows = batch ? collect(state, batch) : []
  const available = state.rounds.filter((r) => r.scope === 'formal' && r.sealed)
  const sourceItem = rows[0]?.t.plan.originItem
  const sourceBatch = sourceItem && state.production.items.find((t) => t.id === sourceItem)?.batch
  const visible = rows.filter(
    ({ t, v, label }) =>
      (filter === '全部' || label === filter) &&
      [t.qid, t.title, v?.title, t.plan.keyword, t.plan.text, t.owner]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const pages = Math.ceil(visible.length / 15)
  const start = Math.max(0, Math.min(pages - 1, page)) * 15
  const close = () => set('')
  const selected = rows.find((x) => x.t.id === mode)
  const create = (n: number) => {
    size(n)
    set('new')
  }
  const pick = (id: string) => {
    choose(id)
    change(0)
    find('')
    show('全部')
    close()
  }
  return (
    <>
      <Title title="批量生产" sub="从原问和证据安排选题，逐版审核，人工发布后回填">
        {ops && (
          <Button className="primary" onClick={() => create(10)}>
            <Plus />
            新建批次
          </Button>
        )}
      </Title>
      {ops && (
        <Card className="production-quick">
          <div>
            <b>快速安排选题</b>
            <p>仅用经过审核的事实起草。材料不足时，保留待补清单。</p>
          </div>
          <div className="actions">
            {sizes.map((n) => (
              <Button key={n} onClick={() => create(n)}>
                {n} 篇
              </Button>
            ))}
            <Button onClick={() => create(1)}>自定义</Button>
          </div>
        </Card>
      )}
      {batch ? (
        <Card
          title={
            <>
              <ClipboardList />
              生产排期
            </>
          }
          extra={
            <select
              className="production-chooser"
              aria-label="切换生产批次"
              value={batch.id}
              onChange={(e) => pick(e.target.value)}
            >
              {batches.map((b, i) => (
                <option key={b.id} value={b.id}>
                  第 {batches.length - i} 批 · {b.format} · {b.channel} · {fmt(b.created)}
                </option>
              ))}
            </select>
          }
        >
          <div className="row">
            <Tag tone="info">{batchSources[batch.source]}</Tag>
            <small>
              {fmt(batch.start)} 起 · {batch.days} 天 · {batch.owner} · 计划 {batch.requested} 篇
            </small>
          </div>
          <div className="production-stats">
            {Object.entries({
              实际选题: rows.length,
              待补充: rows.filter((x) => x.label === '待补充').length,
              已成稿: rows.filter((x) => x.v).length,
              已批准: rows.filter((x) => x.v?.approved && x.v.valid).length,
              已发布: rows.filter((x) => x.current.length).length,
              页面核验通过: rows.filter((x) => x.current.some((c) => c.checks[0]?.result === '通过'))
                .length,
            }).map(([k, v]) => (
              <div key={k}>
                <span>{k}</span>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          {rows.length < batch.requested && (
            <Alert kind="info">符合条件的独立问题只有 {rows.length} 条，未重复使用同一问题补足数量。</Alert>
          )}
          {ops && (
            <div className="actions">
              {!batch.rid && <Button onClick={() => set('promote')}>转入执行批次</Button>}
              {sourceBatch && <Button onClick={() => pick(sourceBatch)}>查看原排期</Button>}
              {batch.rid && (
                <Action
                  className="primary"
                  disabled={rows.every((x) => x.v)}
                  run={() => act('按批起草', { batch: batch.id }, '已核实尚未起草的选题，请查看资料缺口')}
                >
                  核对资料并起草
                </Action>
              )}
              <Button onClick={() => set('schedule')}>
                <CalendarClock />
                调整排期
              </Button>
              <Button onClick={() => set('export')}>
                <Download />
                导出清单与稿件
              </Button>
              <Button onClick={() => set('import')} disabled={!rows.some((x) => x.v?.approved)}>
                <Upload />
                回填发布
              </Button>
            </div>
          )}
          <p>
            <small>
              {channelNotes[batch.channel] || state.channels.find((c) => c.name === batch.channel)?.note}{' '}
              发布量与检索覆盖分开统计。
            </small>
          </p>
          <div className="production-tools">
            <label className="search">
              <Search />
              <input
                value={query}
                placeholder="问题、编号或负责人"
                aria-label="查找选题"
                onChange={(e) => {
                  find(e.target.value)
                  change(0)
                }}
              />
            </label>
            <select
              aria-label="稿件进度"
              value={filter}
              onChange={(e) => {
                show(e.target.value)
                change(0)
              }}
            >
              {workflow.map((label) => (
                <option key={label}>{label}</option>
              ))}
            </select>
            <small>共 {visible.length} 项</small>
          </div>
          {visible.slice(start, start + 15).map(({ t, v, label }) => (
            <div className="production-task" key={t.id}>
              <div>
                <b>{fmt(t.scheduled, true)}</b>
                <small>{t.owner}</small>
              </div>
              <div className="stack tight">
                <small>
                  {t.qid} · {t.plan.keyword || t.plan.topic} · 优先分 {t.plan.score}
                </small>
                <b>{v?.title || t.title}</b>
                {t.reason && <small>{t.reason}</small>}
              </div>
              <Tag tone={label === '待补充' ? 'warn' : v?.approved ? 'good' : 'info'}>{label}</Tag>
              <Button className="small" onClick={() => set(t.id)}>
                查看任务
              </Button>
            </div>
          ))}
          {!visible.length && <Empty title="没有符合条件的选题" />}
          {pages > 1 && (
            <div className="actions">
              <Button className="small" disabled={!start} onClick={() => change(start / 15 - 1)}>
                上一页
              </Button>
              <small>
                {start / 15 + 1} / {pages}
              </small>
              <Button
                className="small"
                disabled={start + 15 >= visible.length}
                onClick={() => change(start / 15 + 1)}
              >
                下一页
              </Button>
            </div>
          )}
          <details>
            <summary>优先分如何计算</summary>
            <p>
              当前未覆盖 30 分，可用公开事实 25 分，有独立需求 15 分，选购问题 10 分，建议查验顺序最高 20
              分。仅供安排内部工作。
            </p>
          </details>
        </Card>
      ) : (
        <Card>
          <Empty
            title="还没有生产批次"
            info="有正式检测时，可从未覆盖的问题开始。尚未签认时，可以先按候选问题安排资料准备。"
          />
        </Card>
      )}
      {ops && mode === 'new' && <NewBatch size={count} close={close} done={pick} />}
      {ops && batch && mode === 'promote' && !batch.rid && (
        <Modal title="从候选排期转入执行" close={close}>
          <p>
            原排期保留。仅转入与封存原问一致、签认有效、已有有效事实和「{batch.channel}
            」发文决策的选题。每条保留选题、负责人和排期时间，确认后仍需核对资料并起草。
          </p>
          {available.length ? (
            <Form
              label="确认转入"
              submit={async (data) => {
                const next = await act(
                  '转入执行批次',
                  { batch: batch.id, rid: data.rid },
                  '符合条件的选题已转入，其他选题保留在原排期',
                )
                pick(next)
              }}
            >
              <Field
                name="rid"
                label="正式封存轮次"
                required
                defaultValue={available[0].id}
                options={Object.fromEntries(
                  available.map((r) => [
                    r.id,
                    '第 ' + r.no + ' 轮 · ' + entries[r.entry] + ' · ' + r.label,
                  ]),
                )}
              />
            </Form>
          ) : (
            <Alert kind="info">请先完成客户签认、正式检测和封存。探索轮次不能用于起草。</Alert>
          )}
        </Modal>
      )}
      {ops && batch && mode === 'schedule' && (
        <Modal title="调整未发布选题排期" close={close}>
          <Form
            label="确认排期"
            submit={async (v) => {
              await act('批量排期', {
                batch: batch.id,
                start: timeOf(v.start),
                days: Number(v.days),
                owner: v.owner,
              })
              close()
            }}
          >
            <ScheduleFields batch={batch} />
            <Alert kind="info">按选题顺序均匀分配到指定时段。已发布记录保持原样。</Alert>
          </Form>
        </Modal>
      )}
      {ops && batch && mode === 'import' && <Import close={close} rows={rows} />}
      {ops && batch && mode === 'export' && <Export close={close} batch={batch} />}
      {batch && selected && <InspectTask batch={batch} row={selected} close={close} />}
    </>
  )
}
