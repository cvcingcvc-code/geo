import { useState } from 'react'
import { entries } from '../../shared/coverage'
import { fmt, useApp } from '../api'
import { Alert, CheckBox, Field, Form, KV, Modal, Tag } from './UI'

export function Renewals({ close }: { close: () => void }) {
  const {
    ops,
    client,
    act,
    state: { questions, renewals, materials, rounds },
  } = useApp()
  const [show, set] = useState(false)
  const pending = renewals.filter((r) => r.status === 'pending')
  const old = questions.filter(
    (q) => ['confirmed', 'frozen'].includes(q.status) && !pending.some((r) => r.original === q.qid),
  )
  const ready = questions.filter(
    (q) => q.status === 'ready' && !pending.some((r) => r.replacement === q.qid),
  )
  const contracts = materials.filter((m) => m.category === '企业文件' && m.kind === 'supply')
  const prompt = rounds.some((r) => r.scope === 'formal' && !r.sealed)
    ? '当前正式轮次尚未封存，封存后才能变更词单。'
    : !old.length
      ? '暂无可变更的已签认问题。'
      : !ready.length
        ? '请先为新题关联需求并完成人工去重，使其进入“待客户选择”。'
        : !contracts.length
          ? '请在市场调研中录入供给资料，类别选“企业文件”，保留已脱敏的合同变更依据。'
          : ''
  const options = (items: typeof old) =>
    Object.fromEntries(items.map((q) => [q.qid, q.qid + ' · ' + q.text]))
  return (
    <Modal title="下期词单变更" wide close={close}>
      <Alert kind="info">
        仅用于双方已约定的业务范围变更。不得因未搜到而替换难题。保留全部已封存结果，新题从下期开始单独计数，首次不报增减。
      </Alert>
      {ops &&
        (prompt ? (
          <Alert>{prompt}</Alert>
        ) : (
          <details open={show} onToggle={(e) => set(e.currentTarget.open)}>
            <summary>发起换题申请</summary>
            <Form
              label="提交客户签认"
              submit={async (v) => {
                await act('换题申请', v)
                set(false)
              }}
            >
              <Field name="original" label="原词条" options={options(old)} />
              <Field name="replacement" label="下期新题" options={options(ready)} />
              <Field
                name="contract"
                label="合同变更依据"
                options={Object.fromEntries(
                  contracts.map((c) => [c.id, c.locator + ' · ' + c.content.slice(0, 40)]),
                )}
              />
              <Field
                name="reason"
                label="业务范围变化与换题理由"
                required
                rows={3}
                placeholder="写明具体合同变化和新旧需求差异，至少 8 个字"
              />
              <CheckBox name="checked" required label="已核实双方约定，变更与检测结果无关" />
            </Form>
          </details>
        ))}
      <h3>历史与待办 · {renewals.length}</h3>
      {renewals.map((r) => {
        const original = questions.find((q) => q.qid === r.original)!
        const next = questions.find((q) => q.qid === r.replacement)!
        const evidence = materials.find((m) => m.id === next.demand)
        const agreement = materials.find((m) => m.id === r.contract)
        return (
          <div key={r.id} className="box stack tight">
            <div className="row">
              <Tag tone={r.status === 'pending' ? 'warn' : r.status === 'accepted' ? 'good' : ''}>
                {
                  { pending: '待客户签认', accepted: '已生效', rejected: '已退回', withdrawn: '已撤回' }[
                    r.status
                  ]
                }
              </Tag>
              <small>申请于 {fmt(r.created, true)}</small>
            </div>
            <KV
              data={{
                原问题: r.original + ' · ' + original.text,
                下期新题: r.replacement + ' · ' + next.text,
                提问人: next.audience || '待核对',
                点名需求:
                  next.original['是否自然需要点名企业'] ||
                  (next.kind === '选购题' ? '可能需要' : '通常不需要'),
                需求材料: evidence?.locator + ' · ' + evidence?.content,
                签认入口: r.entries.map((e) => entries[e]).join('、'),
                合同依据: agreement?.locator + ' · ' + agreement?.content,
                变更理由: r.reason,
              }}
            />
            {r.status === 'pending' && (client || ops) && (
              <Form
                label={client ? '提交签认意见' : '撤回申请'}
                submit={async (v) => {
                  await act('处理换题', {
                    id: r.id,
                    action: client ? v.action : 'withdraw',
                    reply: v.reply,
                  })
                }}
              >
                {client && (
                  <Field
                    label="客户意见"
                    name="action"
                    options={{ reject: '退回原方案', accept: '同意下期换题并签认上述入口' }}
                  />
                )}
                <Field label="处理说明" name="reply" required placeholder="至少 4 个字" />
                {client && (
                  <CheckBox
                    name="consent"
                    label="我已核实原问、新问、检测入口和合同依据，了解此次变更只影响后续监测。"
                    required
                  />
                )}
              </Form>
            )}
            {r.reply && (
              <small>
                {fmt(r.replied, true)} · {r.reply}
              </small>
            )}
          </div>
        )
      })}
    </Modal>
  )
}
