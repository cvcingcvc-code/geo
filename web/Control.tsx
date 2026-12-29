import { useEffect, useState } from 'react'
import { request, errorText } from './api'
import type { spendingSummary } from '../server/spending'

import type { queueHealth } from '../server/health'

type Summary = ReturnType<typeof spendingSummary> & {
  queue: ReturnType<typeof queueHealth>
  pending: { call: string; cents: number; created: number }[]
}
export default function Control() {
  const [value, show] = useState<Summary>()
  const [error, fail] = useState('')
  const [busy, lock] = useState(false)
  async function refresh(action?: object) {
    lock(true)
    fail('')
    try {
      if (action) await request('/spending', action)
      show(await request<Summary>('/spending'))
    } catch (e) {
      show(undefined)
      fail(errorText(e))
    } finally {
      lock(false)
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  return (
    <main
      className="stack"
      style={{ maxWidth: 800, margin: '32px auto', padding: 20, overflowWrap: 'anywhere' }}
    >
      <nav>
        <a href="/login">工作台</a> · <a href="/sales">销售管理</a>
      </nav>
      <h1>全站费用控制</h1>
      <p>
        北京时间今日预算，单位为分。已用取实付与预占中的较高值。暂停会阻止后续请求，已发出的请求仍需核账。
      </p>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} onClick={() => void refresh()}>
        刷新核账状态
      </button>
      {value && (
        <>
          <h2>任务与存储</h2>
          <p>
            {value.queue.ready ? '后台就绪' : '后台未就绪'} · 等待 {value.queue.waiting} · 执行中{' '}
            {value.queue.running} · 扣费待确认 {value.queue.uncertain}
          </p>
          <p>
            数据盘可用 {value.queue.storage.free ?? '未知'} MiB · 保护阈值{' '}
            {value.queue.storage.minimum ?? '设置无效'} MiB
          </p>
          {!value.queue.storage.ok && <p role="alert">请检查数据盘与阈值，恢复前暂停付费调用。</p>}
          {value.siteCap > 0 && value.total >= value.siteCap * 0.8 && (
            <p role="alert">今日已占用至少八成全站预算，请核对账单和任务来源。</p>
          )}
          <h2>{value.open ? '总开关允许，仍需逐项授权' : '当前已暂停'}</h2>
          <p>
            全站 {value.total} / {value.siteCap} · 检测 {value.detection} / {value.detectionCap}（含访客{' '}
            {value.visitor}） · 生成 {value.generation} / {value.generationCap}
          </p>
          <button
            disabled={busy}
            onClick={() => {
              if (value.open || confirm('预算、凭据及授权均已核实，恢复队列中的付费任务？'))
                void refresh({ paused: value.open })
            }}
          >
            {value.open ? '立即暂停全部付费调用' : '解除后台暂停'}
          </button>
          <p>服务端强制暂停须由运维解除。企业检测与生成账单在项目任务调度中核对。</p>
          <h2>访客初查待核账</h2>
          {!value.pending.length && <p>暂无待核记录</p>}
          {value.pending.map((x) => (
            <form
              className="box stack"
              key={x.call}
              onSubmit={(event) => {
                event.preventDefault()
                const cents = Number(new FormData(event.currentTarget).get('cents'))
                if (confirm('已按供应商账单核实实付 ' + cents + ' 分？本次核账不可重复提交。'))
                  void refresh({ call: x.call, cents })
              }}
            >
              <b>{x.call}</b>
              <span>
                {new Date(x.created).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} · 预占{' '}
                {x.cents} 分
              </span>
              <label>
                实付金额（分）
                <input name="cents" type="number" min="0" step="1" max="100000000" required />
              </label>
              <button disabled={busy}>确认核账</button>
            </form>
          ))}
        </>
      )}
    </main>
  )
}
