import { useState } from 'react'
import {
  CalendarDays,
  Check,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  Clock3,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Globe,
  Layers,
  Scan,
  ShieldCheck,
  Sparkles,
  Shapes,
  Waves,
  Wind,
} from 'lucide-react'
import {
  changes,
  entries,
  platforms,
  platformNames,
  verdicts,
  results,
  type Cell,
  type Entry,
  type Platform,
  type Result,
  type Change,
} from '../../shared/coverage'
import { activeFilter, emptyFilter, type Filter } from '../../shared/filter'
import { fmt, useApp, downloadFile } from '../api'
import { Alert, Button, Choice, Modal, Tag } from './UI'

export function RoundChooser() {
  const {
    route,
    select,
    session,
    state: { rounds, round: r, rows },
  } = useApp()
  const local = rounds.filter((x) => x.entry === route.entry && x.scope === 'formal')
  return (
    <div className="round-chooser">
      {session.demo ? (
        <span className="round-label">
          <Scan />
          演示入口
        </span>
      ) : (
        <Choice
          label="检测入口"
          icon={<Globe />}
          value={route.entry}
          options={{ app: entries.app, web: entries.web, api: entries.api }}
          change={(entry) => select({ entry: entry as Entry, focus: '' })}
        />
      )}
      {r && (
        <>
          <span className="separator" />
          <Choice
            label="检测轮次"
            icon={<CalendarDays />}
            value={r.id}
            options={Object.fromEntries(
              [...local, ...rounds.filter((x) => x.entry === route.entry && x.scope === 'explore')].map(
                (x) => [
                  x.id,
                  `${x.scope === 'explore' ? '探索 · ' : ''}${x.sealed ? '第 ' + x.no + ' 轮' : '本轮进行中'}　${fmt(x.starts)} 至 ${fmt(x.ends).slice(5)}`,
                ],
              ),
            )}
            change={(round) => select({ round, focus: '' })}
          />
          <span className="separator" />
          <span className="round-label">
            <Layers />
            题库 V{r.version}
          </span>
          {r.scope === 'explore' && <Tag tone="warn">探索批次 · 不作验收</Tag>}
          {r.sealed ? (
            <span className="sealed">
              <ShieldCheck />
              已封存
            </span>
          ) : (
            <Tag tone="warn">进行中</Tag>
          )}
          {route.page === 'home' && (
            <small className="updated-at">
              更新于{' '}
              {fmt(
                r.sealed ||
                  Math.max(
                    r.created,
                    ...rows.flatMap((row) => Object.values(row.meta).map((x) => x.observed || 0)),
                  ),
                true,
              ).slice(5)}
            </small>
          )}
        </>
      )}
    </div>
  )
}
export function PlatformName({ p }: { p: Platform }) {
  const Icon = { doubao: Wind, qwen: Sparkles, yuanbao: Shapes, deepseek: Waves }[p]
  return (
    <span className={'plat ' + p}>
      <Icon />
      {platformNames[p]}
    </span>
  )
}
export function Verdict({ value, reason }: { value: Cell; reason?: string }) {
  const Icon = { HIT: CircleCheck, MISS: CircleMinus, UNKNOWN: Clock3 }[value]
  return (
    <span className={'verdict ' + value}>
      <Icon />
      {value === 'UNKNOWN' && reason === '请求超时' ? '超时' : verdicts[value]}
    </span>
  )
}
export function ResultTag({ result, short = false }: { result: Result; short?: boolean }) {
  const Icon = { FOUND: Check, NOT_FOUND: CircleMinus, PENDING: CircleDashed }[result]
  return (
    <span className={'conclusion ' + result}>
      <Icon />
      {short && result === 'NOT_FOUND' ? '未搜到' : results[result]}
    </span>
  )
}
export const Delta = ({ value }: { value: Change }) => (
  <span className={'delta ' + value}>{changes[value]}</span>
)
export function ExportPanel({
  close,
  filters = emptyFilter,
  count,
}: {
  close: () => void
  filters?: Filter
  count?: number
}) {
  const {
    state: { round: r, rows, rules },
    route,
  } = useApp()
  const [period, set] = useState('round')
  const [busy, wait] = useState(''),
    [error, fail] = useState('')
  if (!r) return null
  const query = new URLSearchParams({ ...filters, period }).toString()
  const filtered = activeFilter(filters)
  async function download(format: string) {
    fail('')
    wait(format)
    try {
      await downloadFile(
        `/api/projects/${route.pid}/export/${r!.id}/${format}?${query}`,
        'GEO-第' +
          r!.no +
          '轮-' +
          (filtered ? '筛选' : '全量') +
          '.' +
          (format === 'delivery' ? 'zip' : format),
      )
    } catch (e) {
      fail(e instanceof Error ? e.message : '下载失败')
    } finally {
      wait('')
    }
  }
  return (
    <Modal title="导出报告" close={close}>
      <div>
        <h3>
          {r.label} · V{r.version} · {entries[r.entry]}
        </h3>
        <p>
          {filtered
            ? '当前筛选 ' + count + ' 条 / 本期 ' + rows.length + ' 条'
            : '本轮全部 ' + rows.length + ' 条问题'}{' '}
          · {r.sealed ? '已封存' : '本轮进行中'}
        </p>
      </div>
      {platforms.some(
        (p) => !rules[p].export || !r.config.rules[p].export || rows.some((x) => x.meta[p].limited),
      ) && <Alert>受限项在导出前隐藏并重新统计，可导出条数可能减少。</Alert>}
      <Choice
        label="交付周期"
        value={period}
        change={set}
        options={{
          round: '本轮报告',
          day: '日报 · 本轮截止日',
          service: '服务周期总结',
          week: '周报 · 近 7 天',
          month: '月报 · 近 30 天',
        }}
      />
      <small>
        各周期截至本轮封存时间，进行中的轮次截至当前。明细遵循当前筛选，自动日报另按北京时间汇总昨日工作。
      </small>
      <div className="download-list">
        {(
          [
            ['delivery', '一键交付', 'PDF 报告、Excel、增减明细、证据索引与下一阶段计划', FileArchive],
            ['xlsx', 'Excel 工作簿', '11 个工作表，含逐题明细、文章和发布清单', FileSpreadsheet],
            ['pdf', '中文 PDF', '本轮结论、采样和问题明细', FileText],
            ['csv', 'CSV 表格', '按问题逐行导出四个平台结果', FileSpreadsheet],
            ['zip', '完整交付包', 'PDF、CSV、证据目录、选题与发布记录', FileArchive],
          ] as const
        ).map(([type, label, desc, Icon]) => (
          <Button className="download-row" key={type} disabled={!!busy} onClick={() => download(type)}>
            <Icon />
            <div>
              <b>{label}</b>
              <small>{desc}</small>
            </div>
            {busy === type ? '生成中…' : <Download />}
          </Button>
        ))}
      </div>
      {error && <Alert kind="bad">{error}</Alert>}
    </Modal>
  )
}
