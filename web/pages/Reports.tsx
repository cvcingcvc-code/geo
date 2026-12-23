import { useState, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { ArrowRight, ClipboardList, Download, FileCheck, Link2, Printer, Shuffle } from 'lucide-react'
import { entries, platformNames, platforms, changes, results, verdicts } from '../../shared/coverage'
import type { ExportData } from '../../server/services/reports'
import { useApp, fmt, request, downloadFile } from '../api'
import {
  Action,
  Alert,
  Button,
  Card,
  Choice,
  Copy,
  Empty,
  Field,
  Form,
  KV,
  Modal,
  Tag,
  Title,
} from '../components/UI'
import { ExportPanel, RoundChooser } from '../components/Measurement'
import { Evidence } from '../components/Evidence'
function Shared({ id }: { id: string }) {
  const { route } = useApp()
  const [data, set] = useState<ExportData>(),
    [error, fail] = useState('')
  const print = useRef<() => void>(() => {})
  useEffect(() => {
    let active = true
    let sequence = 0
    let timer: number | undefined
    function hide() {
      window.clearTimeout(timer)
      set(undefined)
      fail('分享已过期、被撤销或无权访问，请重新核对登录状态和网络。')
    }
    async function check(printing = false) {
      const current = ++sequence
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (active && current === sequence) {
          ++sequence
          hide()
        }
      }, 15000)
      try {
        const d = await request<ExportData & { expires: number }>(`/projects/${route.pid}/shares/${id}`)
        if (!active || sequence !== current) return
        const remaining = d.expires - Date.now()
        if (!(remaining > 0)) return hide()
        window.clearTimeout(timer)
        const update = () => {
          set(d)
          fail('')
        }
        if (printing) flushSync(update)
        else update()
        timer = window.setTimeout(
          () => {
            if (Date.now() >= d.expires) hide()
            else void check()
          },
          Math.min(remaining, 60000),
        )
        if (printing) window.print()
      } catch {
        if (active && sequence === current) hide()
      }
    }
    const revisit = () => {
      if (document.visibilityState === 'visible') void check()
    }
    print.current = () => {
      void check(true)
    }
    window.addEventListener('focus', revisit)
    document.addEventListener('visibilitychange', revisit)
    void check()
    return () => {
      active = false
      window.clearTimeout(timer)
      window.removeEventListener('focus', revisit)
      document.removeEventListener('visibilitychange', revisit)
    }
  }, [id, route.pid])
  if (error) return <Alert>{error}</Alert>
  if (!data) return <p>正在核对分享权限…</p>
  const s = data.summary
  return (
    <>
      <Title title={data.title} sub={data.context}>
        <Button onClick={() => print.current()}>
          <Printer />
          打印报告
        </Button>
      </Title>
      <Card>
        <p>{data.stamp}</p>
        {data.contract && (
          <p>
            整轮已纳入 {data.contract.included} / {data.contract.target} 条 · 待补 {data.contract.gap} 条
          </p>
        )}
        <h2>
          已搜到 {s.FOUND} 条 · 四平台均未搜到 {s.NOT_FOUND} 条 · 待核实 {s.PENDING} 条
        </h2>
        <p>
          有效采样 {s.valid} / {s.planned} 次 ·{' '}
          {s.net === null
            ? '无可比数据'
            : `可比 ${s.comparable} 条，新增 ${s.gained} 条，丢失 ${s.lost} 条，净增 ${s.net} 条`}
        </p>
        <div className="report-brief">
          <p>{data.brief.scope}</p>
          <p>{data.brief.work}</p>
          <p>{data.brief.summary}</p>
          <p>
            <b>下一步</b>　{data.brief.next}
          </p>
          <small>本轮变化对比上一轮，累计变化对比服务前基线。时间先后不能证明发文导致了覆盖变化。</small>
        </div>
        {data.rows.map((row) => (
          <div key={row.qid} className="list-row">
            <div>
              <b>
                {row.qid} · {row.text}
              </b>
              <small>
                {platforms.map((p) => platformNames[p] + ' ' + verdicts[row.cells[p]]).join('　')}
              </small>
            </div>
            <Tag>
              {results[row.result]} · {changes[row.change]}
            </Tag>
          </div>
        ))}
      </Card>
    </>
  )
}
export function Reports() {
  const {
    state: { round: r, rounds, reports, shares, draws, summary: s, feedback, rows, consents, project: p },
    route,
    ops,
    canReview,
    act,
    select,
    go,
  } = useApp()
  const [mode, set] = useState(''),
    [issueId, open] = useState(''),
    [period, change] = useState('week')
  const ref = feedback.find((x) => x.id === issueId)
  const issue = ref && rows.find((x) => x.qid === ref.qid)
  const report = reports.find((x) => x.rid === r?.id)
  const local = rounds.filter((x) => x.entry === route.entry && x.scope === 'formal')
  const history = local.filter(
    (x) =>
      x.sealed && (period === 'all' || x.sealed > Date.now() - (period === 'week' ? 7 : 30) * 86400000),
  )
  const close = () => set('')
  if (route.focus.startsWith('share-')) return <Shared key={route.focus} id={route.focus.slice(6)} />
  const plan = !consents.length
    ? '请先补充调研材料并确认独立问题。'
    : !r
      ? '发起首次检测，只有在服务开始前实际采样才能标注为服务前基线。'
      : s.valid < s.planned
        ? '先核对缺少的 ' + (s.planned - s.valid) + ' 个采样格，保留失败与受限原因。'
        : s.NOT_FOUND
          ? '核查未搜到的问题所缺的企业资料与公开页面，优先修复已有内容。'
          : '按原始条件安排下一次常规复测。'
  return (
    <>
      <Title title="客户交付" sub={<RoundChooser />}>
        {r && (
          <>
            <Button onClick={() => window.print()}>
              <Printer />
              打印
            </Button>
            <Button className="primary" onClick={() => set('export')}>
              <Download />
              导出报告
            </Button>
          </>
        )}
      </Title>
      <Card
        title="下一步优化计划"
        extra={
          <Button className="link" onClick={() => go(consents.length ? 'monitor' : 'questions')}>
            查看清单
            <ArrowRight />
          </Button>
        }
      >
        <p>{plan}</p>
        <p className="muted">
          合同 {p.target} 条 · 本入口确认 {consents.length} 条 · 待补{' '}
          {Math.max(0, p.target - consents.length)} 条
        </p>
      </Card>
      {r && (
        <div className="grid2 align-start">
          <Card
            title={r.label}
            extra={<Tag tone={r.sealed ? 'good' : 'warn'}>{r.sealed ? '已封存' : '本轮进行中'}</Tag>}
          >
            <KV
              data={{
                项目: p.name,
                检测口径: entries[r.entry] + ' · ' + r.config.rule,
                有效采样: s.valid + ' / ' + s.planned + ' 次',
                独立问题: `搜到 ${s.FOUND} · 未搜到 ${s.NOT_FOUND} · 待核实 ${s.PENDING}`,
                服务前已覆盖: rows.some((x) => x.baseline)
                  ? rows.filter((x) => x.baseline === 'FOUND').length + ' 条（本期共同词单）'
                  : '无服务前基线或无共同问题',
                前后变化:
                  s.net === null
                    ? '无可比样本'
                    : `可比 ${s.comparable} 条，新增 ${s.gained}、保持 ${s.kept}、丢失 ${s.lost}、持续未搜到 ${s.missed}、净增 ${s.net}`,
                局限: r.config.models + ' · 不将观察变化直接归因于发文',
                封存时间: fmt(r.sealed, true),
                报告编号: report?.id,
              }}
            />
            <Button className="link" onClick={() => go('home')}>
              查看逐题结果
              <ArrowRight />
            </Button>
          </Card>
          <Card
            title={
              <>
                <Shuffle />
                自主抽查
              </>
            }
            extra={
              <Action
                className="small"
                run={async () => {
                  const id = await act('随机抽查', { rid: r.id })
                  go('home', id)
                }}
              >
                随机抽查 {Math.min(10, s.total)} 条
              </Action>
            }
          >
            <small>从整份冻结词单无放回抽样，包含未测和失败项。再次抽取会生成独立记录。</small>
            <div className="scroll-box">
              {draws.map((d) => (
                <div className="list-row" key={d.id}>
                  <div>
                    {fmt(d.created, true)} · {d.qids.length} 条<small>{d.qids.join('、')}</small>
                  </div>
                  <Button className="small" onClick={() => go('home', d.id)}>
                    回看
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
      <Card
        title={
          <>
            <FileCheck />
            封存记录
          </>
        }
        extra={
          <Choice
            value={period}
            label="查看区间"
            change={change}
            options={{ week: '近 7 天', month: '近 30 天', all: '全部轮次' }}
          />
        }
      >
        {history.length ? (
          history.map((x) => (
            <div key={x.id} className="list-row">
              <div>
                <b>
                  第 {x.no} 轮 · {x.label} · 题库 V{x.version}
                </b>
                <small>
                  {fmt(x.starts)} 至 {fmt(x.ends)} · {entries[x.entry]}
                </small>
              </div>
              <Button className="small" onClick={() => select({ round: x.id })}>
                {r?.id === x.id ? '当前报告' : '打开报告'}
              </Button>
            </div>
          ))
        ) : (
          <Empty title="此区间没有已封存的正式报告" />
        )}
      </Card>
      <Card
        title="定时交付"
        extra={
          <Button className="small" onClick={() => go('cockpit')}>
            查看客户驾驶舱
          </Button>
        }
      >
        <p className="muted">
          {import.meta.env.MODE === 'netlify' || route.entry === 'demo'
            ? '这里是演示项目。可导出本轮报告，定时生成需要在正式服务器运行。'
            : '按北京时间 07:00 汇总截至昨日的已封存数据，07:30 生成并校验交付包。周一附周报，月初附上个自然月月报，服务结束次日附服务总结。仅供下载，不会自动外发。'}
        </p>
        <ScheduledDelivery key={route.pid + '/' + route.entry + '/' + (ops || canReview)} />
      </Card>
      {ops && report && (
        <Card
          title={
            <>
              <Link2 />
              鉴权分享
            </>
          }
          extra={
            <Button className="small" onClick={() => set('share')}>
              创建分享
            </Button>
          }
        >
          <p className="muted">
            {import.meta.env.MODE === 'netlify'
              ? '演示链接仅在当前浏览器内可用。跨设备演示请使用导出报告。'
              : '链接仅供已登录的本企业成员使用。撤销仅关闭此链接，项目成员仍可查看原报告。'}
          </p>
          {shares
            .filter((x) => x.report === report.id)
            .map((x) => (
              <div key={x.id} className="list-row">
                <span>
                  {x.revoked
                    ? '已撤销'
                    : x.expires <= Date.now()
                      ? '已过期'
                      : fmt(x.expires, true) + ' 到期'}
                </span>
                {!x.revoked && x.expires > Date.now() && (
                  <div className="actions">
                    <Copy
                      label="复制分享链接"
                      value={
                        location.origin +
                        '/#' +
                        new URLSearchParams({ ...route, round: r!.id, focus: 'share-' + x.id })
                      }
                    />
                    <Action className="small" run={() => act('撤销分享', { id: x.id })}>
                      撤销
                    </Action>
                  </div>
                )}
              </div>
            ))}
        </Card>
      )}
      <Card
        title={
          <>
            <ClipboardList />
            检测异议
          </>
        }
      >
        {!feedback.length ? (
          <Empty title="暂无反馈" info="从检测矩阵选择问题与平台，进入证据页提交不一致。" />
        ) : (
          feedback.map((f) => {
            const rr = rounds.find((x) => x.id === f.rid)!
            return (
              <div key={f.id} className="issue">
                <div className="row">
                  <b>
                    {f.qid} · {platformNames[f.platform]}
                  </b>
                  <Tag>{f.resolution ? '已处理' : '待复核'}</Tag>
                  <small>
                    第 {rr.no} 轮 · {entries[rr.entry]} · {fmt(f.checked, true)}
                  </small>
                  <Button
                    className="link"
                    onClick={() =>
                      rr.id === r?.id
                        ? open(f.id)
                        : select({
                            entry: rr.entry,
                            page: 'monitor',
                            round: rr.id,
                            focus: f.qid + ':' + f.platform,
                          })
                    }
                  >
                    查看样本
                  </Button>
                </div>
                <p>{f.detail}</p>
                {f.resolution ? (
                  <p>回复：{f.resolution}</p>
                ) : (
                  canReview && (
                    <Form submit={(v) => act('处理异议', { id: f.id, ...v })} label="提交处理说明">
                      <Field name="resolution" label="复核结论" required />
                    </Form>
                  )
                )}
              </div>
            )
          })
        )}
      </Card>
      {mode === 'share' && (
        <Modal title="生成限时链接" close={close}>
          <Form
            label="生成链接"
            submit={async (v) => {
              await act('创建分享', { report: report!.id, days: +v.days })
              close()
            }}
          >
            <Field name="days" type="number" label="有效天数" min={1} max={30} defaultValue={7} required />
          </Form>
        </Modal>
      )}
      {mode === 'export' && <ExportPanel close={close} />}
      {issue && ref && <Evidence row={issue} platform={ref.platform} close={() => open('')} />}
    </>
  )
}

function ScheduledDelivery() {
  const {
    state: { scheduled },
    route,
    session,
    ops,
    client,
    act,
    reload,
  } = useApp()
  const [status, filter] = useState('all')
  const [index, page] = useState(0)
  if (session.demo) return null
  const jobs = scheduled.filter((s) => s.pid === route.pid && s.entry === route.entry)
  const selected = jobs.filter((job) => {
    if (status === 'late') return job.late
    if (status === 'rebuild') return job.rebuild
    if (status === 'pending') return job.status !== 'ready'
    return true
  })
  const size = 12
  const count = Math.max(1, Math.ceil(selected.length / size))
  const active = Math.min(index, count - 1)
  return (
    <div className="stack tight">
      <div className="actions">
        {!client && (
          <Choice
            label="筛选定时交付"
            value={status}
            options={{
              all: '全部任务（' + jobs.length + '）',
              pending: '未就绪（' + jobs.filter((j) => j.status !== 'ready').length + '）',
              late: '首交逾期（' + jobs.filter((j) => j.late).length + '）',
              rebuild: '重建任务（' + jobs.filter((j) => j.rebuild).length + '）',
            }}
            change={(value) => {
              filter(value)
              page(0)
            }}
          />
        )}
        <Action className="small" run={reload}>
          刷新交付状态
        </Action>
      </div>
      <small>
        按更新时间排序，显示本入口最近通过验收的 60 份交付包
        {client ? '。' : '和全部未就绪任务。已通过验收的包若需重建，单独标记。'}
      </small>
      {selected.length === 0 ? (
        <small>当前没有符合条件的交付包。</small>
      ) : (
        <div className="scroll-box" key={status + '/' + active}>
          {selected.slice(active * size, (active + 1) * size).map((job) => (
            <div className="list-row" key={job.id}>
              <div>
                <b>
                  {fmt(job.cutoff - 1)} ·
                  {
                    { round: '本轮', day: '日报', week: '周报', month: '月报', service: '服务总结' }[
                      job.period
                    ]
                  }{' '}
                  · {entries[job.entry]}
                </b>
                {job.late && <Tag tone="warn">首交逾期</Tag>}
                {job.rebuild && <Tag tone="warn">{job.status === 'failed' ? '需重建' : '重建中'}</Tag>}
                <small>
                  {
                    { summarized: '等待生成', building: '正在生成', ready: '已校验', failed: '未就绪' }[
                      job.status
                    ]
                  }{' '}
                  · {job.note}
                </small>
              </div>
              {job.status === 'ready' && (
                <Action
                  className="small"
                  run={() =>
                    downloadFile(
                      `/api/projects/${route.pid}/daily/${job.id}`,
                      `基连互动-${job.period}-${job.cutoff}.zip`,
                    )
                  }
                >
                  下载交付包
                </Action>
              )}
              {job.status === 'failed' && ops && (
                <Action className="small" run={() => act('重试交付', { id: job.id, entry: route.entry })}>
                  重新生成
                </Action>
              )}
            </div>
          ))}
        </div>
      )}
      {count > 1 && (
        <div className="actions">
          <small className="spacer">
            第 {active + 1} / {count} 页
          </small>
          <Button className="small" disabled={active === 0} onClick={() => page(active - 1)}>
            上一页
          </Button>
          <Button className="small" disabled={active + 1 >= count} onClick={() => page(active + 1)}>
            下一页
          </Button>
        </div>
      )}
    </div>
  )
}
