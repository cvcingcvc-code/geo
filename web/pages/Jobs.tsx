import { ExpenseAnalysis } from '../components/ExpenseAnalysis'
import { SamplingProgress } from '../components/SamplingProgress'
import { useEffect, useState } from 'react'
import { CircleDollarSign, Clock, Pause, Play, Plus, RefreshCcw, Settings2, Sparkles } from 'lucide-react'
import { agents, statuses, jobTypes, type Agent } from '../../shared/jobs'
import { formats, canWrite } from '../../shared/content'
import { platforms, platformNames, entries, type Platform } from '../../shared/coverage'
import { readable } from '../../shared/monitor'
import { useApp, localInput, fmt, timeOf } from '../api'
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
  Title,
  Tag,
} from '../components/UI'
import { PlatformName, RoundChooser } from '../components/Measurement'
type Close = { close: () => void }
const price = (n: number) => '¥' + (n / 100).toFixed(2)
function Limits({ close }: Close) {
  const {
    state: {
      queue: { limits: l },
    },
    act,
    session,
  } = useApp()
  return (
    <Modal title="设置调用限额" close={close}>
      <Form
        label="保存限额"
        submit={async (v) => {
          await act('保存限额', {
            ...Object.fromEntries(Object.keys(v).map((k) => [k, +v[k]])),
            active: !!v.active,
          })
          close()
        }}
      >
        <Alert>
          按北京时间自然日计。每次外发前按单次费用上界预占，不是实际账单。账号限制统计该账号跨企业调用。不能核实价格时不要启用。
        </Alert>
        <div className="grid2">
          {(
            [
              ['maxCalls', '企业每日次数', 100000],
              ['maxCents', '企业每日金额（分）', 10000000],
              ['accountCalls', '账号每日次数', 100000],
              ['accountCents', '账号每日金额（分）', 10000000],
              ['concurrent', '项目最大并发', 8],
              ['perMinute', '项目每分钟请求数', 600],
            ] as const
          ).map(([k, label, max]) => (
            <Field
              key={k}
              name={k}
              type="number"
              label={label}
              defaultValue={l[k]}
              min={['concurrent', 'perMinute'].includes(k) ? 1 : 0}
              max={max}
              required
            />
          ))}
        </div>
        {!session.demo && <CheckBox label="启用已审批的调用预算" name="active" checked={l.active} />}
      </Form>
    </Modal>
  )
}
function AgentForm({ close, model = false }: Close & { model?: boolean }) {
  const {
    state: { materials, validFacts, round: r, rows, articles, decisions, queue, contentScope },
    act,
  } = useApp()
  const [agent, set] = useState<Agent>(model ? 'C' : 'A')
  const demands = materials.filter((x) => x.kind === 'demand')
  const plans = decisions.filter((x) => canWrite(x.plan.action) && x.plan.facts.length)
  const needsForLocal =
    agent === 'C' && !demands.length
      ? '请先录入一份有授权的脱敏需求。'
      : ['D', 'E', 'H'].includes(agent) && !r
        ? '请先选择一个检测轮次。'
        : agent === 'H' && !r?.sealed
          ? '交付检查需要已封存的轮次。'
          : agent === 'F' && !model && !plans.length
            ? '请先在优化分析保存有事实依据的发文决策。'
            : (agent === 'G' || (agent === 'F' && model)) && !articles.length
              ? '请先在内容生产创建文稿。'
              : ''
  const useFact = model && (agent === 'A' || agent === 'B')
  const useSummary = model && (agent === 'E' || agent === 'H')
  const needs =
    useFact && !validFacts.length
      ? '请先审核一条在有效期内且允许公开的事实。'
      : useSummary && (!r?.sealed || r.scope !== 'formal')
        ? '请选择已封存的正式轮次，核对分析与导出授权。'
        : needsForLocal
  const options = model
    ? {
        C: agents.C,
        A: '行业与公开资料初判',
        B: '需求与竞品差异分析',
        E: agents.E,
        F: '文稿修订与优化',
        H: '报告总结与可比复测',
      }
    : agents
  const provider = 'generationProvider' in queue ? String(queue.generationProvider) : '已授权的生成服务'
  const disclosure = {
    A: '所选公开事实原文和标签',
    B: '所选公开事实原文和标签，无证据时不比较竞品',
    C: '该条脱敏需求原文、类别和样本口径',
    D: '',
    E: contentScope?.scope
      ? '原问与签认平台（' + platformNames[contentScope.scope.platform] + '）获准的单题汇总'
      : '原问与获准的摘要统计，不含回答原文',
    F: '选定稿件的标题、全文、事实编号与渠道',
    G: '',
    H: '已获准的四平台汇总及可比变化，不含企业名称或回答原文',
  }
  return (
    <Modal title={model ? '模型辅助' : '新建本地任务'} close={close}>
      <Form
        disabled={!!needs}
        label={model ? '授权并提交单次生成' : '加入本地队列'}
        submit={async (v) => {
          const plan = plans.find((x) => x.id === v.plan)
          if (model)
            await act(
              '模型辅助',
              { agent, rid: r?.id, ref: agent === 'H' ? r?.id : v.ref, approved: true },
              '生成任务已排队',
            )
          else
            await act(
              '本地任务',
              {
                agent,
                rid: r?.id,
                id: v.ref,
                qid: v.ref,
                due: timeOf(v.due),
                format: v.format,
                ...(plan ? { decisions: [plan.id], facts: plan.plan.facts } : {}),
              },
              '已加入任务队列',
            )
          close()
        }}
      >
        <Field
          label="执行模块"
          name="agent"
          options={Object.fromEntries(Object.entries(options).map(([k, v]) => [k, k + ' · ' + v]))}
          onChange={(s) => {
            set(s as Agent)
          }}
        />
        {needs && <Alert>{needs}</Alert>}
        {useFact && !needs && (
          <Field
            name="ref"
            label="已审核的公开事实"
            required
            options={Object.fromEntries(
              validFacts.map((f) => [f.id, f.label + ' · 第 ' + f.version + ' 版']),
            )}
          />
        )}
        {agent === 'C' && !needs && (
          <Field
            label="脱敏需求"
            name="ref"
            required
            options={Object.fromEntries(demands.map((m) => [m.id, m.category + ' · ' + m.locator]))}
            hint="提取原问并排查重复，不自动签认。"
          />
        )}
        {['D', 'H', 'E'].includes(agent) && (
          <Alert kind="info">
            {r ? `第 ${r.no} 轮 · ${entries[r.entry]} · ${r.label}` : '当前没有轮次，请先创建检测计划。'}
            {agent === 'D' ? '仅检查计划格完成度，不执行真实调用。' : ''}
          </Alert>
        )}
        {agent === 'E' && !needs && (
          <Field
            label="问题"
            name="ref"
            required
            options={Object.fromEntries(rows.map((q) => [q.qid, q.qid + ' · ' + q.text]))}
          />
        )}
        {agent === 'F' && !model && !needs && (
          <>
            <Field
              label="已核实选题"
              name="plan"
              required
              options={Object.fromEntries(plans.map((d) => [d.id, d.qid + ' · ' + d.plan.outline]))}
            />
            <Field label="稿件形式" name="format" options={[...formats]} />
          </>
        )}
        {(agent === 'G' || (agent === 'F' && model)) && !needs && (
          <Field
            name="ref"
            label="文稿版本"
            required
            options={Object.fromEntries(articles.map((a) => [a.versions[0].id, a.versions[0].title]))}
          />
        )}
        {model ? (
          <>
            <Alert>
              向{provider}（{queue.model}）发送{disclosure[agent]}。预计 1 次，费用上界{' '}
              {price(queue.price || 0)}。输出仅供人工核验，不自动发文或修改正式报告。
            </Alert>
            <CheckBox name="approved" label="已确认外发范围、生成许可及本次付费额度" required />
          </>
        ) : (
          <Field type="datetime-local" label="执行时间" name="due" required defaultValue={localInput()} />
        )}
      </Form>
    </Modal>
  )
}
function ApiQueue({ close }: Close) {
  const {
    state: { round: r, rows, rules, queue, contentScope },
    act,
  } = useApp()
  const [ps, set] = useState<Platform[]>([]),
    [retry, toggle] = useState(false),
    [qid, choose] = useState('')
  if (!r || r.entry !== 'api' || r.sealed) return null
  const batch = rows
    .filter((row) => !qid || row.qid === qid)
    .flatMap((row) =>
      ps
        .filter((p) => !row.meta[p].locked && row.meta[p].count <= r.config.retries)
        .map((p) => ({
          cell: row.meta[p].id,
          price: r.config.rules[p].unitCents,
          tries: retry ? r.config.retries + 1 - row.meta[p].count : 1,
        })),
    )
  const cost = batch.reduce((n, x) => n + x.tries * (x.price ?? 0), 0)
  const total = batch.reduce((n, x) => n + x.tries, 0)
  return (
    <Modal title="官方 API 检测计划" close={close} wide>
      <Form
        label="确认提交检测"
        disabled={!queue.limits.active || !batch.length || batch.some((x) => x.price === null)}
        submit={async (v) => {
          await act(
            '提交检测任务',
            {
              rid: r.id,
              cells: batch.map((x) => x.cell),
              approved: true,
              autoRetry: retry,
              due: timeOf(v.due),
            },
            '已提交计划格',
          )
          close()
        }}
      >
        {contentScope?.scope && (
          <Alert kind="info">
            客户签认的内容平台为{platformNames[contentScope.scope.platform]}
            。其他平台不参与独立选题，另行检测须单独核准费用。
          </Alert>
        )}
        <Field
          name="qid"
          label="任务范围"
          options={{
            '': '本轮所有可采样问题',
            ...Object.fromEntries(rows.map((row) => [row.qid, row.qid + ' · ' + row.text])),
          }}
          onChange={choose}
        />
        <div className="grid2">
          {platforms.map((p) => {
            const modeOK =
              p === 'doubao'
                ? r.config.strategy === '强制搜索'
                : p === 'qwen' || r.config.strategy === '自然触发'
            const rule = r.config.rules[p],
              ok =
                modeOK &&
                queue.connections[p].enabled &&
                rule.paid &&
                rules[p].paid &&
                readable(rule) &&
                readable(rules[p]) &&
                rule.unitCents !== null &&
                rules[p].unitCents === rule.unitCents
            return (
              <label className="check box" key={p}>
                <input
                  type="checkbox"
                  disabled={!ok}
                  onChange={(e) => set(e.target.checked ? [...ps, p] : ps.filter((x) => x !== p))}
                />
                <span>
                  {platformNames[p]}
                  <small>
                    {rule.unitCents === null ? '费用未知' : price(rule.unitCents) + ' / 次'} ·{' '}
                    {!modeOK ? '策略不匹配' : ok ? '可用' : '配置或权限不全'}
                  </small>
                </span>
              </label>
            )
          })}
        </div>
        <Field
          label="预约执行"
          name="due"
          type="datetime-local"
          defaultValue={localInput(Math.max(Date.now(), r.starts))}
          required
        />
        <CheckBox
          name="auto"
          label={`仅限明确限流（429），最多自动重试 ${r.config.retries} 次`}
          onChange={toggle}
        />
        <Alert>
          已选 {batch.length} 个计划格，含重试上限 {total} 次。费用上界 {price(cost)}
          ，未知费用项不可提交。未提及为有效结果，不再检测。
        </Alert>
        <CheckBox
          name="approved"
          label="已核对本轮授权、自然原问、联网策略与付费上限，允许向选定平台发送"
          required
        />
      </Form>
    </Modal>
  )
}
export function ResearchPage({ close }: Close) {
  const {
      act,
      state: { queue },
    } = useApp(),
    [remote, set] = useState(false)
  return (
    <Modal title="授权网页调研" close={close}>
      <Alert kind="info">
        只收录获准使用、可在项目内展示的公开资料。提取的网页仅作为供给信息，不作为真实需求或发文许可。
      </Alert>
      <Form
        label={remote ? '读取授权页面' : '提取本地网页正文'}
        submit={async (v) => {
          await act(
            remote ? '网页调研' : '离线网页',
            { ...v, approved: true },
            remote ? '已提交读取任务' : '已提取供给资料',
          )
          close()
        }}
      >
        {queue.web && <CheckBox name="remote" label="由服务器读取获准的公开 HTTPS 页面" onChange={set} />}
        {remote ? (
          <>
            <Field name="url" type="url" label="授权网页" required />
            <Field
              name="category"
              label="供给类型"
              options={['行业资料', '同行页面', '企业官网', '产品页', '报价页']}
            />
          </>
        ) : (
          <>
            <Field name="locator" label="原始网址或授权存档编号" required />
            <Field
              name="html"
              label="脱敏 HTML 或正文"
              rows={6}
              required
              hint="本地解析，不执行脚本，不对外发起请求。"
            />
          </>
        )}
        <Field name="permission" label="留存与使用许可" required />
        <CheckBox
          name="consent"
          required
          label={
            remote ? '已获准单次访问及项目内留存，确认不含敏感信息' : '已完成脱敏，允许项目内分析与留存'
          }
        />
      </Form>
    </Modal>
  )
}
function Settle({ close }: Close) {
  const {
    state: {
      queue: { pendingBills },
    },
    act,
  } = useApp()
  const [id, set] = useState(pendingBills[0]?.id)
  const j = pendingBills.find((item) => item.id === id)
  return (
    <Modal title="人工核对费用" close={close}>
      <Alert>
        请先核实平台账单并准确填写。已核账任务不会自动重发，也不改变检测结论。若金额超过上界，会停用本企业的付费预算。
      </Alert>
      {j ? (
        <Form
          label="确认核账"
          submit={async (v) => {
            await act('核对费用', { ...v, cents: Number(v.cents) })
            close()
          }}
        >
          <Field
            name="id"
            label="待核对任务"
            defaultValue={id}
            onChange={set}
            options={Object.fromEntries(
              pendingBills.map((b) => [
                b.id,
                fmt(b.created, true) +
                  ' · ' +
                  (b.platform ? platformNames[b.platform] : jobTypes[b.kind]) +
                  ' · ' +
                  b.id,
              ]),
            )}
          />
          <KV data={{ 任务编号: j.id, 任务状态: statuses[j.status], 预占上界: price(j.reserved) }} />
          <Field label="实付金额（分）" name="cents" type="number" min={0} max={100000000} required />
          <Field
            label="核账依据"
            name="reference"
            required
            maxLength={160}
            placeholder="脱敏的账单行号，不含凭据或账单原文"
          />
          <CheckBox name="accept" label="已核对平台账单，了解本次记录无法重复提交" required />
        </Form>
      ) : (
        <p>暂无待核账任务</p>
      )}
      <small>按执行状态优先显示最早 200 条待核账任务，跨日保留。</small>
    </Modal>
  )
}
export function Jobs() {
  const {
    state: { role, queue: q, round: r },
    session,
    reload,
    act,
    go,
  } = useApp()
  const [mode, set] = useState(''),
    [filter, choose] = useState('')
  const close = () => set('')
  const running = q.counts.active
  const batch = q.roundJobs.find((x) => x.rid === r?.id)
  useEffect(() => {
    if (!running || mode) return
    const timer = setTimeout(() => reload().catch(() => {}), 5000)
    return () => clearTimeout(timer)
  }, [q, mode])
  const jobs = q.jobs.filter((x) => !filter || x.status === filter)
  return (
    <>
      <Title title="任务调度" sub={<RoundChooser />}>
        <Action run={reload}>
          <RefreshCcw />
          刷新
        </Action>
        <Button onClick={() => set('agent')}>
          <Clock />
          本地任务
        </Button>
        {q.generation && (
          <Button onClick={() => set('ai')}>
            <Sparkles />
            模型辅助
          </Button>
        )}
        {r?.entry === 'api' && !r.sealed && (
          <Button className="primary" onClick={() => set('api')}>
            <Plus />
            提交检测
          </Button>
        )}
      </Title>
      <SamplingProgress />
      {session.demo && (
        <Alert kind="info">
          演示库只运行本地任务。真实检测、网页读取和在线生成均已隔离，不会产生外部费用。
        </Alert>
      )}
      <Card
        title={
          <>
            <CircleDollarSign />
            今日预算与用量
          </>
        }
        extra={
          role === 'admin' &&
          (session.demo || !!session.user?.admin) && (
            <Button className="small" onClick={() => set('limits')}>
              <Settings2 />
              限额设置
            </Button>
          )
        }
      >
        <div className="grid2">
          <KV
            data={{
              企业请求: q.spent.calls + ' / ' + q.limits.maxCalls + ' 次',
              企业预占: price(q.spent.cents) + ' / ' + price(q.limits.maxCents),
              限速: q.limits.perMinute + ' 次 / 分 · ' + q.limits.concurrent + ' 并发',
            }}
          />
          <KV
            data={{
              账号请求: q.accountSpent.calls + ' / ' + q.limits.accountCalls + ' 次',
              账号预占: price(q.accountSpent.cents) + ' / ' + price(q.limits.accountCents),
              付费调用: q.limits.active ? '已启用预算，仍需逐次授权' : '已关闭',
            }}
          />
        </div>
        <div className="row">
          <small>
            今日调用已核实 {price(q.bill.actual)} · 待核账 {q.bill.unchecked}{' '}
            项。预算按预占和实付较高者累计。
          </small>
          {q.pendingBills.length > 0 && (
            <Button className="small" onClick={() => set('bill')}>
              核对费用
            </Button>
          )}
        </div>
        <small>预占依据核定的单次费用上界，实际扣费以平台账单为准。未知费用不能发起调用。</small>
      </Card>
      <ExpenseAnalysis />
      <Card
        title="官方连接状态"
        extra={
          role === 'admin' &&
          (session.demo || !!session.user?.admin) && (
            <Button className="link" onClick={() => go('permissions')}>
              采样授权
            </Button>
          )
        }
      >
        <div className="grid4">
          {platforms.map((p) => (
            <div key={p} className="box stack tight">
              <PlatformName p={p} />
              <Tag tone={q.connections[p].enabled ? 'good' : ''}>{q.connections[p].status}</Tag>
              <small>{q.connections[p].enabled ? '服务端已启用' : '未开放调用'} · 本地解析用例已提供</small>
              {q.connections[p].lastChecked && (
                <small>
                  最近任务{' '}
                  {new Date(q.connections[p].lastChecked!).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Shanghai',
                  })}{' '}
                  · {statuses[q.connections[p].lastOutcome!]}
                </small>
              )}
            </div>
          ))}
        </div>
        <p className="muted">
          豆包助手仅开放强制搜索，元宝和 DeepSeek 只支持自然触发。千问可分别发起两种模式。不同策略不可混算。
          未联调的连接不表示平台已经开通。元宝 API 默认禁用留存和导出。
        </p>
        <p className="muted">
          {q.generation ? '模型辅助已配置，按任务单独授权。' : '模型辅助未开放，本地任务不依赖外部模型。'}
          官方接口数据只代表本次接口检测，不能替代应用或网页实测。
        </p>
        <small>预留接入 · 百度文心、Kimi、腾讯混元、智谱清言、百度 AI 搜索。暂不参与四平台验收。</small>
      </Card>
      {batch && r && (
        <Card
          title={'第 ' + r.no + ' 轮可调度任务'}
          extra={
            <>
              {!!batch.waiting && (
                <Action run={() => act('按轮调度', { rid: r.id, action: 'pause' })}>
                  <Pause />
                  暂停排队 {batch.waiting} 项
                </Action>
              )}
              {!!batch.paused && (
                <Action run={() => act('按轮调度', { rid: r.id, action: 'resume' })}>
                  <Play />
                  恢复 {batch.paused} 项
                </Action>
              )}
              <Button onClick={() => set('cancel')}>取消本轮排队任务</Button>
            </>
          }
        >
          <small>运营只能调度自己创建的任务，管理员可调度本企业任务。正在请求的任务不会被中断。</small>
        </Card>
      )}
      <Card
        title={'执行记录 · ' + running + ' 项排队或执行中'}
        extra={
          <Choice
            label="任务状态"
            value={filter}
            options={{ '': '所有状态', ...statuses }}
            change={choose}
          />
        }
      >
        {q.counts.total > q.jobs.length && (
          <small>
            以下显示最近 {q.jobs.length} 条，共 {q.counts.total} 条。每个问题的全部尝试可从检测中心核对。
          </small>
        )}
        {jobs.length ? (
          jobs.map((j) => (
            <div className="list-row" key={j.id}>
              <div className="grow">
                <b>
                  {j.agent} · {agents[j.agent]}
                </b>{' '}
                <Tag>{jobTypes[j.kind]}</Tag> {j.platform && <PlatformName p={j.platform} />} {j.qid}
                <small>
                  计划 {fmt(j.due, true)} · 执行 {j.tries} 次 · {j.id}
                </small>
                {j.reserved !== null && (
                  <small>
                    预占 {price(j.reserved)} · {j.billed === null ? '未核账' : '实付 ' + price(j.billed)}
                  </small>
                )}
                <p>{j.note}</p>
              </div>
              <div className="actions">
                <Tag
                  tone={
                    j.status === 'done'
                      ? 'good'
                      : ['failed', 'uncertain'].includes(j.status)
                        ? 'bad'
                        : 'warn'
                  }
                >
                  {statuses[j.status]}
                </Tag>
                {j.status === 'waiting' && (
                  <Action className="small" run={() => act('队列操作', { id: j.id, action: 'pause' })}>
                    <Pause />
                    暂停
                  </Action>
                )}
                {j.status === 'paused' && (
                  <Action className="small" run={() => act('队列操作', { id: j.id, action: 'resume' })}>
                    <Play />
                    恢复
                  </Action>
                )}
                {['waiting', 'paused'].includes(j.status) && (
                  <Action className="small" run={() => act('队列操作', { id: j.id, action: 'cancel' })}>
                    取消
                  </Action>
                )}
                {j.status === 'failed' && j.reserved === null && (
                  <Action className="small" run={() => act('队列操作', { id: j.id, action: 'retry' })}>
                    重试
                  </Action>
                )}
              </div>
            </div>
          ))
        ) : (
          <Empty
            title="暂无匹配的任务"
            info="可在本地运行企业信息整理、调研、问句提取、采样核对和内容检查等任务。"
          />
        )}
      </Card>
      {q.suggestions.length > 0 && (
        <Card title="模型建议 · 待人工核验">
          {q.suggestions.map((s) => (
            <div className="issue" key={s.id}>
              <b>
                {agents[s.agent]} · {s.ref}
              </b>
              {Object.values(s.output).map((v, i) => (
                <p className="prose" key={i}>
                  {v}
                </p>
              ))}
              {s.applied ? (
                <Tag>已采纳 · {s.applied}</Tag>
              ) : (
                (s.agent === 'C' || s.agent === 'F') && (
                  <Action run={() => act('采纳建议', { id: s.id })}>
                    {s.agent === 'C' ? '加入待验证词库' : '保存为待审新版本'}
                  </Action>
                )
              )}
            </div>
          ))}
        </Card>
      )}
      {mode === 'bill' && <Settle close={close} />}
      {mode === 'cancel' && r && (
        <Modal title="取消本轮排队任务" close={close}>
          <Form
            label="确认取消"
            cancel={close}
            submit={async () => {
              await act('按轮调度', { rid: r.id, action: 'cancel' })
              close()
            }}
          >
            <CheckBox
              name="approval"
              required
              label="确认取消本轮权限范围内所有等待和暂停的任务，已执行的结果和费用继续保留。"
            />
          </Form>
        </Modal>
      )}
      {mode === 'limits' && <Limits close={close} />}
      {(mode === 'agent' || mode === 'ai') && <AgentForm close={close} model={mode === 'ai'} />}
      {mode === 'api' && <ApiQueue close={close} />}
    </>
  )
}
