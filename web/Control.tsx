import { useEffect, useState } from 'react'
import { request, errorText } from './api'
import type { spendingSummary } from '../server/spending'

import type { receiptList } from '../server/supplier-receipts'
import type { queueHealth } from '../server/health'

type Summary = ReturnType<typeof spendingSummary> & {
  queue: ReturnType<typeof queueHealth>
  pending: { call: string; cents: number; created: number }[]
}
export default function Control() {
  const [value, show] = useState<Summary>()
  const [receipts, setReceipts] = useState<ReturnType<typeof receiptList>>()
  const [error, fail] = useState('')
  const [busy, lock] = useState(false)
  async function refresh(action?: object) {
    lock(true)
    fail('')
    setReceipts(undefined)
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
            disabled={busy || (!value.open && !value.canResume)}
            onClick={() => {
              if (value.open || confirm('预算、凭据及授权均已核实，恢复队列中的付费任务？'))
                void refresh({ paused: value.open })
            }}
          >
            {value.open ? '立即暂停全部付费调用' : '解除后台暂停'}
          </button>
          {!value.canResume && <p>服务端暂停或存储保护生效，请联系运维核对配置和磁盘空间。</p>}
          <p>企业检测与生成账单请在项目任务调度中核对。</p>
          <h2>供应商回执核对</h2>
          <p>留空看最近 30 笔。有 HTTP 响应也须核准实际账单。缺失的用量或请求编号保留为空。</p>
          <form
            className="stack"
            onSubmit={async (event) => {
              event.preventDefault()
              const call = String(new FormData(event.currentTarget).get('call') || '').trim()
              lock(true)
              setReceipts(undefined)
              fail('')
              try {
                setReceipts(
                  await request<ReturnType<typeof receiptList>>(
                    '/spending/receipts?call=' + encodeURIComponent(call),
                  ),
                )
              } catch (e) {
                fail(errorText(e))
              } finally {
                lock(false)
              }
            }}
          >
            <label>
              任务编号或访客调用编号
              <input name="call" maxLength={160} />
            </label>
            <button disabled={busy}>查回执</button>
          </form>
          {receipts && !receipts.length && <p>无可用回执。请保留预占，人工查账。</p>}
          {receipts?.map((r) => (
            <div className="box" key={r.call}>
              <b>
                {r.simulated ? '离线模拟 · ' : ''}
                {r.origin} ·{' '}
                {(
                  {
                    doubao: '豆包助手',
                    deepseek: 'DeepSeek',
                    yuanbao: '元宝',
                    qwen: '千问',
                    ark: '方舟',
                    bailian: '百炼',
                  } as Record<string, string>
                )[r.provider] || '待确认'}{' '}
                · HTTP {r.http}
              </b>
              <div>
                {r.call} · {new Date(r.created).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}
              </div>
              <div>
                服务商编号 {r.reference ?? '—'} · 输入词元 {r.inputs ?? '—'} · 输出词元 {r.outputs ?? '—'}
              </div>
            </div>
          ))}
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
