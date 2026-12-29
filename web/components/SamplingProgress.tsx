import { useEffect, useState } from 'react'
import { platforms, platformNames } from '../../shared/coverage'
import { useApp, fmt } from '../api'
import { Action, Alert, Card, Tag } from './UI'
import './SamplingProgress.css'

// 自动轮询只重读进度。失败时保留上一次快照并提示，绝不重放任务写入。
export function ProgressRefresh({ watch, snapshot }: { watch: boolean; snapshot: object }) {
  const { reload } = useApp()
  const [failed, setFailed] = useState(0)
  useEffect(() => {
    setFailed(0)
    if (!watch) return
    let active = true
    let attempts = 0
    function poll() {
      void reload().catch(() => {
        if (!active) return
        setFailed(++attempts)
        if (attempts < 3) timer = window.setTimeout(poll, 5000)
      })
    }
    let timer = window.setTimeout(poll, 5000)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [watch, snapshot])
  if (!watch || !failed) return null
  return (
    <Alert>
      进度刷新失败，当前为上次读取的结果。{failed < 3 ? '正在重试，请勿重复提交。' : '请手动刷新核对。'}
    </Alert>
  )
}

const money = (n: number) => '¥' + (n / 100).toFixed(2)
export function SamplingProgress({ watch = false }: { watch?: boolean }) {
  const {
    state: { round: r, progress: p, summary: s },
    ops,
    reload,
    session,
  } = useApp()
  if (!r) return null
  const e = p.expense
  const idle = !p.worker || p.worker.heartbeat < Date.now() - 150000
  return (
    <Card
      title="本轮采样进度"
      extra={
        <div className="actions">
          <Tag tone={r.sealed ? 'good' : p.paused ? 'warn' : ''}>
            {r.sealed
              ? '已封存'
              : p.paused
                ? '暂停 ' + p.paused + ' 格'
                : p.active
                  ? '队列中 ' + p.active + ' 格'
                  : '无运行中任务'}
          </Tag>
          {!r.sealed && (
            <Action className="small" run={reload}>
              更新进度
            </Action>
          )}
        </div>
      }
    >
      <ProgressRefresh watch={watch && !!p.active} snapshot={p} />
      <div className="sp-metrics">
        {Object.entries({
          完成采样格: p.complete + ' / ' + s.planned,
          有效回答: s.valid,
          剩余采样格: p.remaining,
          执行失败: p.failed,
          待核实问题: s.PENDING,
        }).map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="sp-platforms">
        {platforms.map((k) => {
          const o = p.stats[k]
          return (
            <div key={k}>
              <div>
                <b>{platformNames[k]}</b>
                <span>
                  {o.valid} / {o.planned} 有效
                </span>
              </div>
              <progress
                max={Math.max(1, o.planned)}
                value={o.valid}
                aria-label={platformNames[k] + '有效回答'}
              />
              <small>
                完成 {o.complete} · 失败 {o.failed} · 剩余 {o.remaining}
              </small>
              {!!(o.running + o.waiting + o.paused) && (
                <small>
                  执行 {o.running} · 等待 {o.waiting} · 暂停 {o.paused}
                </small>
              )}
            </div>
          )
        })}
      </div>
      <p className="muted">
        {r.sealed
          ? '已结束，剩余格为未执行的采样。'
          : !p.remaining
            ? '本轮计划已执行完毕。'
            : p.eta
              ? '按近 5 分钟的执行速度，预计 ' + fmt(p.eta, true) + ' 完成。'
              : p.paused
                ? '恢复后再估算完成时间。'
                : p.active
                  ? '队列执行中，有足够的近期样本后估算完成时间。'
                  : '尚未入队或等待人工采样。'}
        失败按最终任务状态计数，重试不重复计算，待核实按独立问题统计。
      </p>
      {e && (
        <small>
          本轮已核账 {money(e.actual)} · 未核账 {e.unchecked} 次（费用上限 {money(e.reserved)}
          ），未核账部分以平台账单为准。
        </small>
      )}
      {ops && !session.demo && (
        <small>
          后台进程 · {idle ? '近期未收到心跳，请检查工作进程' : fmt(p.worker!.heartbeat, true) + ' 在线'}{' '}
          {p.worker?.note && ' · 待处理 ' + p.worker.note}
        </small>
      )}
    </Card>
  )
}
