import { useEffect, useRef, useState } from 'react'
import { Copy, Download, ArrowLeft, ArrowUpRight, Clock, Globe, RefreshCw, Send } from 'lucide-react'
import type { PortfolioData } from '../../server/services/portfolio'
import type { FeishuPortfolioReport } from '../../shared/feishu-report'
import type { FeishuConfigStatus, FeishuSendResult } from '../../server/services/feishu'
import { entries, type Entry } from '../../shared/coverage'
import { fmt, request, useApp } from '../api'
import { Action, Alert, Button, Card, Choice, Empty, Modal, Tag, Title } from '../components/UI'
import { useRead } from './CockpitDetail'
import './portfolio.css'

import { flags, labels, type Company, type Filter } from '../../shared/portfolio'
const counts = ['all', 'renew', 'loss', 'tasks', 'retest', 'billing'] as const
const money = (n: number) => '¥' + (n / 100).toFixed(2)
const signed = (n: number | null) => (n === null ? '—' : (n > 0 ? '+' : '') + n)

function Term({ company: x }: { company: Company }) {
  if (x.daysLeft === null) return <Tag>未登记到期日</Tag>
  if (x.daysLeft < 0) return <Tag tone="bad">已到期 {Math.abs(x.daysLeft)} 天</Tag>
  if (x.daysLeft === 0) return <Tag tone="warn">今天到期</Tag>
  return <Tag tone={x.daysLeft <= 30 ? 'warn' : ''}>距到期 {x.daysLeft} 天</Tag>
}

function ProjectRow({ item: x, entry }: { item: Company; entry: Entry }) {
  const { coverage: c, daysLeft, cost, jobs, retests, delivery } = x
  const renew = daysLeft !== null && daysLeft <= 30
  // 用应用的完整哈希地址保留目标企业、入口和轮次，包括尚未封存的最新轮。
  function href(page: string) {
    const round = page === 'cockpit' || page === 'monitor' || page === 'reports' ? (c?.id ?? '') : ''
    return '#' + new URLSearchParams({ pid: x.id, page, entry, round, focus: '' })
  }
  const lost = c?.lost ?? 0
  return (
    <Card
      className="pf-project"
      title={
        <a href={href('company')}>
          {x.name}
          <ArrowUpRight size={14} />
        </a>
      }
      extra={
        <>
          <span className="muted">
            {x.start || '未登记'} 至 {x.end || '未登记'}
          </span>
          <Term company={x} />
        </>
      }
    >
      <div className="pf-body">
        <section>
          <a href={href('questions')}>
            合同签认 <ArrowUpRight />
          </a>
          <div>
            <b>{x.confirmed}</b> / {x.target} 题
          </div>
          <progress aria-label="合同签认进度" value={x.confirmed} max={x.target} />
          <small>
            待补 {x.missing} 题 · 变更待确认 {x.changes}
          </small>
          <a href={href('research')} className={x.facts ? '' : 'pf-caution'}>
            有效公开事实 {x.facts} 条 <ArrowUpRight />
          </a>
        </section>
        <section>
          <a href={href(c ? 'cockpit' : 'monitor')}>
            当前覆盖{c ? ' · 第 ' + c.no + ' 轮' : ''}
            <ArrowUpRight />
          </a>
          {c ? (
            <>
              <div>
                <b>{c.FOUND}</b> / {c.total} 题　
                <Tag tone={c.sealed ? 'good' : 'warn'}>{c.sealed ? '已封存' : '进行中'}</Tag>
              </div>
              <small>
                待核实 {c.PENDING} 题 · 未覆盖 {c.NOT_FOUND} 题
              </small>
              <a className={c.valid < c.planned ? 'pf-caution' : ''} href={href('monitor')}>
                有效采样 {c.valid} / {c.planned}
                <ArrowUpRight />
              </a>
              {c.total !== x.confirmed && <small>本轮题数与当前签认数不同</small>}
            </>
          ) : (
            <>
              <div>未开始正式检测</div>
              <small>此入口暂无覆盖数据</small>
            </>
          )}
        </section>
        <section>
          <a href={href('cockpit')}>
            相对服务前 <ArrowUpRight />
          </a>
          <div>
            净新增{' '}
            <b className={c?.net && c.net < 0 ? 'pf-danger' : 'pf-growth'}>{signed(c?.net ?? null)}</b>
          </div>
          {c?.baseline != null ? (
            <small>
              初始覆盖 {c.baseline} / {c.baselineTotal} 题
            </small>
          ) : (
            <small>无服务前基线</small>
          )}
          {c?.comparable ? (
            <small className={lost ? 'pf-danger' : ''}>
              可比 {c.comparable} · 新增 {c.gained} · 丢失 {lost}
            </small>
          ) : (
            <small>暂无可比问题</small>
          )}
        </section>
        <section>
          <a href={href('jobs')}>
            费用与任务 <ArrowUpRight />
          </a>
          <span>今日预占 {money(cost.todayReserved)}</span>
          <small>今日调用已核实 {money(cost.todayActual)}</small>
          <span className={cost.unchecked ? 'pf-caution' : ''}>
            待核账 {cost.unchecked} 笔 · {money(cost.outstanding)}
          </span>
          <small className={jobs.failed + jobs.uncertain + jobs.stalled ? 'pf-danger' : ''}>
            失败 {jobs.failed} · 响应未确认 {jobs.uncertain} · 超时 {jobs.stalled} · 暂停 {jobs.paused}
          </small>
        </section>
        <section>
          <a href={href('publication')}>
            复测与交付 <ArrowUpRight />
          </a>
          <span className={retests.due + retests.blocked ? 'pf-caution' : ''}>
            已到期 {retests.due} · 受阻 {retests.blocked}
          </span>
          <small>{retests.next ? '下次提醒 ' + fmt(retests.next, true) : '暂无后续提醒'}</small>
          <a
            href={href('reports')}
            className={delivery.failed || delivery.late || delivery.reissue ? 'pf-danger' : ''}
          >
            {delivery.total ? `今日就绪 ${delivery.ready} / ${delivery.total} 份` : '查看交付记录'}{' '}
            <ArrowUpRight />
          </a>
          {!!(delivery.failed || delivery.late || delivery.reissue) && (
            <small className="pf-danger">
              失败 {delivery.failed} · 逾期 {delivery.late} · 需重建 {delivery.reissue}
            </small>
          )}
          {delivery.earliest !== null && <small>最早未就绪 {fmt(delivery.earliest)}</small>}
        </section>
      </div>
      {renew && (
        <div className="pf-renew">
          <Clock size={16} />
          <span>
            续费跟进　
            {!c?.comparable
              ? '先核对合同范围与基线，再安排成效回顾。'
              : lost
                ? '回顾流失问题及复测计划，准备续期沟通。'
                : '整理可比结果和已完成的工作，核对续期需求。'}
          </span>
          <a href={href('company')}>
            核对服务合同 <ArrowUpRight size={14} />
          </a>
        </div>
      )}
    </Card>
  )
}

function Accounts({ entry }: { entry: Entry }) {
  const { route, notify } = useApp()
  const path = '/projects/' + route.pid + '/portfolio/' + entry
  const { data, error, retry } = useRead<PortfolioData>(path)
  const [filter, choose] = useState<Filter>('all')
  const [term, search] = useState('')
  const [page, setPage] = useState(0)
  const [feishuOpen, setFeishuOpen] = useState(false)
  const [feishuTab, setFeishuTab] = useState<'md' | 'json'>('md')
  const [feishuData, setFeishuData] = useState<{
    status: FeishuConfigStatus
    realm: 'demo' | 'live'
    report: FeishuPortfolioReport
  } | null>(null)
  const [feishuLoading, setFeishuLoading] = useState(false)
  const [feishuFeedback, setFeishuFeedback] = useState('')
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  function change(key: Filter) {
    choose(key)
    setPage(0)
  }
  async function openFeishuModal() {
    setFeishuOpen(true)
    setFeishuFeedback('')
    setFeishuLoading(true)
    try {
      const res = await request<{
        status: FeishuConfigStatus
        realm: 'demo' | 'live'
        report: FeishuPortfolioReport
      }>(path + '/feishu')
      if (active.current) setFeishuData(res)
    } catch (err) {
      if (active.current) setFeishuFeedback(err instanceof Error ? err.message : '无法加载飞书汇总报告')
    } finally {
      if (active.current) setFeishuLoading(false)
    }
  }
  async function pushFeishu() {
    const res = await request<FeishuSendResult & { report?: FeishuPortfolioReport }>(path + '/feishu', {})
    if (!active.current) return
    setFeishuFeedback(res.reason)
    notify(res.sent ? '已推送至飞书群机器人' : res.reason)
  }
  async function copyFeishu(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      notify(`已复制${label}`)
    } catch {
      notify('当前浏览器限制自动复制，请手动选中复制')
    }
  }
  if (error)
    return (
      <Alert>
        {error} <Button onClick={retry}>重试</Button>
      </Alert>
    )
  if (!data)
    return (
      <Card>
        <small role="status">正在核对项目权限、合同与轮次…</small>
      </Card>
    )
  const list = data.items
    .filter((x) => x.name.toLowerCase().includes(term.trim().toLowerCase()))
    .map((item) => ({ item, risks: flags(item) }))
  const visible = list
    .filter((x) => filter === 'all' || x.risks.includes(filter))
    .sort(
      (a, b) =>
        (a.item.daysLeft ?? Infinity) - (b.item.daysLeft ?? Infinity) || b.risks.length - a.risks.length,
    )
  const deliveryAlerts = list.filter((x) => x.risks.includes('delivery')).length
  const download = async () => {
    const ids = visible.map((x) => x.item.id)
    const pack = await request<{ csv: string; date: string; count: number }>(path, { ids, filter, term })
    if (!active.current) return
    const url = URL.createObjectURL(new Blob([pack.csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `GEO-运营跟进-${pack.date}-${pack.count}家.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
  const size = 8
  const total = Math.ceil(visible.length / size)
  const current = Math.max(0, Math.min(total - 1, page))
  const sum = (key: 'todayReserved' | 'todayActual' | 'outstanding') =>
    visible.reduce((a, x) => a + x.item.cost[key], 0)
  return (
    <>
      <div className="pf-filters">
        <input
          type="search"
          aria-label="搜索企业"
          placeholder="搜索企业名称"
          maxLength={200}
          value={term}
          onChange={(e) => {
            search(e.target.value)
            setPage(0)
          }}
        />
        <Choice label="风险筛选" value={filter} options={labels} change={(v) => change(v as Filter)} />
        <span className="spacer" />
        <small>{fmt(data.at, true)} · 北京时间</small>
        {deliveryAlerts > 0 && (
          <Button className="small" onClick={() => change('delivery')}>
            交付异常 {deliveryAlerts} 家
          </Button>
        )}
        <Button className="small" onClick={retry}>
          <RefreshCw />
          刷新
        </Button>
        <Button className="small" onClick={() => void openFeishuModal()}>
          <Send />
          飞书汇总报告
        </Button>
        <Action className="small" run={download} disabled={!visible.length}>
          <Download />
          导出跟进表
        </Action>
      </div>
      {feishuOpen && (
        <Modal title="飞书汇总报告 · 预览与推送" close={() => setFeishuOpen(false)}>
          {feishuLoading && !feishuData ? (
            <p className="muted">正在生成飞书汇总卡片…</p>
          ) : feishuData ? (
            <div className="stack">
              <div className="pf-feishu-status">
                <Tag
                  tone={
                    feishuData.realm === 'live' && feishuData.status.enabled && feishuData.status.configured
                      ? 'good'
                      : 'warn'
                  }
                >
                  {feishuData.realm === 'demo'
                    ? '演示空间 · 仅预览'
                    : feishuData.status.enabled && feishuData.status.configured
                      ? `已就绪（${feishuData.status.host}${feishuData.status.signed ? ' · 已签名' : ''}）`
                      : '未开启外发（仅预览）'}
                </Tag>
                <span>
                  纳管 {feishuData.report.stats.totalCompanies} 家 · 交付异常{' '}
                  {feishuData.report.stats.deliveryAlerts} 家 · 覆盖流失{' '}
                  {feishuData.report.stats.lossCompanies} 家
                </span>
              </div>
              {feishuData.status.reason && <Alert kind="info">{feishuData.status.reason}</Alert>}
              {feishuFeedback && <Alert kind="info">{feishuFeedback}</Alert>}
              <div className="actions">
                <Button
                  className={feishuTab === 'md' ? 'small primary' : 'small'}
                  onClick={() => setFeishuTab('md')}
                >
                  汇总正文 (Markdown)
                </Button>
                <Button
                  className={feishuTab === 'json' ? 'small primary' : 'small'}
                  onClick={() => setFeishuTab('json')}
                >
                  飞书卡片 JSON (Webhook v2)
                </Button>
              </div>
              <pre className="pf-feishu-pre">
                {feishuTab === 'md'
                  ? feishuData.report.markdownPreview
                  : JSON.stringify(feishuData.report.payload, null, 2)}
              </pre>
              <div className="actions">
                <Button
                  className="small"
                  onClick={() =>
                    void copyFeishu(
                      feishuTab === 'md'
                        ? feishuData.report.markdownPreview
                        : JSON.stringify(feishuData.report.payload, null, 2),
                      feishuTab === 'md' ? '飞书汇总正文' : '飞书卡片 JSON',
                    )
                  }
                >
                  <Copy size={14} />
                  复制当前内容
                </Button>
                <Action
                  className="small primary"
                  run={pushFeishu}
                  disabled={
                    feishuData.realm !== 'live' ||
                    !feishuData.status.enabled ||
                    !feishuData.status.configured
                  }
                >
                  <Send size={14} />
                  立即推送飞书群
                </Action>
              </div>
              <small className="muted">
                正式库在服务端 <code>.env</code> 配置 <code>ALLOW_FEISHU_NOTIFY=true</code>、
                <code>FEISHU_WEBHOOK_URL</code> 与可选 <code>FEISHU_WEBHOOK_SECRET</code>{' '}
                后，除手动推送外，后台任务会在每日北京时间 07:35 汇总完成后自动幂等推送 1 次。
              </small>
            </div>
          ) : (
            <Alert>{feishuFeedback || '无法加载飞书汇总报告'}</Alert>
          )}
        </Modal>
      )}
      <div className="pf-totals">
        {counts.map((key) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => change(filter === key ? 'all' : key)}
          >
            <span>{labels[key]}</span>
            <b>{key === 'all' ? list.length : list.filter((x) => x.risks.includes(key)).length}</b>
          </button>
        ))}
      </div>
      <div className="pf-balance">
        <b>当前筛选 {visible.length} 家</b>
        <span>今日预占 {money(sum('todayReserved'))}</span>
        <span>已核实 {money(sum('todayActual'))}</span>
        <span>跨日待核账预占 {money(sum('outstanding'))}</span>
      </div>
      <details className="pf-legend">
        <summary>范围和跟进规则</summary>
        <p>
          仅列出当前账号拥有管理或运营权限的企业。统计卡按名称搜索结果计算企业数量，风险可重叠。合同签认、正式检测和复测按所选入口展示，任务与费用为整家企业的数据。
        </p>
        <p>
          覆盖取最新正式轮次。仅对服务前基线和本轮原问与条件一致、两轮均具备四个平台有效结果的问题计算增减。未填写服务日期、缺少有效公开事实或基线、题数变化和采样不足都会触发数据缺口。
        </p>
        <p>
          到期当天、已到期及未来 30
          天内到期的服务进入续费跟进。跟进建议仅供人工核实，不预测客户续费意愿。任务异常含失败、响应未确认或运行超过
          120 秒，复测到期与受阻可能重叠。
        </p>
        <p>
          交付异常包括此入口所有日期的生成失败、需重建和北京时间当天 08:00
          已过仍未首次就绪的任务，各项可能重叠。今日就绪仅统计今日已排交付。未排任务不代表已经完成。
        </p>
        <p>跟进表包含当前筛选的所有页和建议行动。下载前将重新核实企业范围并逐家记录操作，仅限内部使用。</p>
        <p>
          今日费用按调用日统计。预占是费用上限，已核实金额按人工登记的账单计算。待核账统计所有日期的已结束未核账任务，由管理员在任务调度中核对。
        </p>
      </details>
      {visible.slice(current * size, current * size + size).map(({ item }) => (
        <ProjectRow key={item.id} item={item} entry={entry} />
      ))}
      {!visible.length && (
        <Empty title="没有匹配的企业">
          <Button
            onClick={() => {
              search('')
              change('all')
            }}
          >
            清除筛选
          </Button>
        </Empty>
      )}
      {total > 1 && (
        <div className="actions">
          <Button disabled={!current} onClick={() => setPage(current - 1)}>
            上一页
          </Button>
          {current + 1} / {total}
          <Button disabled={current + 1 === total} onClick={() => setPage(current + 1)}>
            下一页
          </Button>
        </div>
      )}
    </>
  )
}

export function Portfolio() {
  const { session, route, go, ops } = useApp()
  const [entry, set] = useState<Entry>(route.entry)
  if (!ops) return <Alert>当前项目无运营权限。</Alert>
  return (
    <div className="portfolio stack">
      <Title title="多客户运营总览" sub="检查合同缺口、覆盖变化和复测进度，按到期日安排跟进。">
        {session.demo ? (
          <Tag tone="warn">演示入口 · 模拟数据</Tag>
        ) : (
          <Choice
            label="运营检测入口"
            value={entry}
            options={{ app: entries.app, web: entries.web, api: entries.api }}
            change={(value) => set(value as Entry)}
            icon={<Globe />}
          />
        )}
        <Button onClick={() => go('company')}>
          <ArrowLeft />
          返回企业管理
        </Button>
      </Title>
      <Accounts key={route.pid + entry} entry={entry} />
    </div>
  )
}
