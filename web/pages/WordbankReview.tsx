import { useState } from 'react'
import { Search } from 'lucide-react'
import { entries } from '../../shared/coverage'
import { consultationQuestions } from '../../shared/wordbank'
import { fmt, useApp } from '../api'
import { Alert, Button, CheckBox, Empty, Form, Modal } from '../components/UI'
import { Pager } from './WordbankStats'
import './wordbank.css'

// 所有选择都由当前角色在可见清单上完成。客户只能签认已通过运营去重核验的原问。
export function WordbankReview({ close, done }: { close: () => void; done: (id: string) => void }) {
  const { client, state, route, act, go } = useApp()
  const [page, turn] = useState(0),
    [search, find] = useState(''),
    [selection, choose] = useState(new Set<string>())
  const demands = state.materials.filter((m) => m.kind === 'demand')
  const sources = new Map(demands.map((m) => [m.id, m]))
  const occupied = new Set(
    state.renewals.filter((r) => r.status === 'pending').flatMap((r) => [r.original, r.replacement]),
  )
  const all = client
    ? state.questions
        .filter((q) => q.status === 'ready' && !!q.demand && sources.has(q.demand) && !occupied.has(q.qid))
        .map((q) => ({ id: q.qid, text: q.text, source: sources.get(q.demand!)!, explain: q.reason }))
    : demands
        .filter((m) => m.category === '脱敏询盘')
        .map((m) => ({
          id: m.id,
          text: consultationQuestions(m.content).join(' '),
          source: m,
          explain: '',
        }))
        .filter((r) => r.text)
  const term = search.trim().toLowerCase()
  const rows = all.filter((r) => [r.text, r.source.locator, r.id].join(' ').toLowerCase().includes(term))
  const size = 20,
    visible = rows.slice(page * size, (page + 1) * size)
  const full = !!visible.length && visible.every((r) => selection.has(r.id))
  const remaining = client ? Math.max(0, state.project.target - state.counts.confirmed) : 200
  const blocked = selection.size > remaining
  const toggle = (ids: string[], add: boolean) => {
    const next = new Set(selection)
    for (const id of ids)
      if (add) next.add(id)
      else next.delete(id)
    choose(next)
  }
  const submit = async (v: Record<string, string>) => {
    const ids = [...selection],
      checked = v.consent === 'on'
    if (client) {
      await act(
        '批量确认词条',
        { action: 'confirm', qids: ids, entry: route.entry, checked },
        '客户已签认 ' + ids.length + ' 条独立问题',
      )
      done('')
    } else {
      const batch = await act('批量提取咨询', { ids, checked }, '已提取原问，待人工核验')
      done(batch)
    }
  }
  return (
    <Modal wide title={client ? '批量签认 · ' + entries[route.entry] : '从脱敏询盘提取问题'} close={close}>
      {client ? (
        <Alert kind="info">
          仅列出已关联真实需求、通过人工去重且无换题申请的待选独立问题。签认后计入合同，不可删除。
        </Alert>
      ) : (
        <p>
          仅列出本企业含完整问句的脱敏询盘。原问完全一致时关联已有待验证问题，相似问法作为变体保留，变体与品牌词不能直接提交客户。每份最多提取
          20 条。
        </p>
      )}
      {all.length ? (
        <Form
          submit={submit}
          cancel={close}
          disabled={blocked || !selection.size}
          label={client ? '确认所选问题' : '提取所选询盘'}
        >
          <div className="row">
            <label className="search">
              <Search />
              <input
                value={search}
                placeholder="搜索问句或资料位置"
                onChange={(e) => {
                  turn(0)
                  find(e.target.value)
                }}
              />
            </label>
            <Button
              className="small"
              disabled={!visible.length}
              onClick={() =>
                toggle(
                  visible.map((r) => r.id),
                  !full,
                )
              }
            >
              {full ? '取消选择本页' : '选择本页'}
            </Button>
            <Pager page={page} total={rows.length} size={size} change={turn} />
          </div>
          <div className="wb-scroll">
            {visible.map((r) => (
              <label className="wb-proof" key={r.id}>
                <input
                  type="checkbox"
                  aria-label={'勾选 ' + r.id}
                  checked={selection.has(r.id)}
                  onChange={(e) => toggle([r.id], e.target.checked)}
                />
                <span>
                  <strong>
                    {r.id} · {r.text}
                  </strong>
                  {client && <span>需求原文 · {r.source.content}</span>}
                  <small>
                    {r.source.category} · {r.source.locator} · {fmt(r.source.occurred, true)}
                  </small>
                  <small>授权范围 · {r.source.permission}</small>
                  {r.explain && <small>去重说明 · {r.explain}</small>}
                </span>
              </label>
            ))}
            {!visible.length && <Empty title="没有匹配的记录" />}
          </div>
          <div className="row">
            <strong>已选择 {selection.size} 项</strong>
            <small>
              {client ? '合同剩余' : '本批上限'} {remaining} 项
            </small>
            {!!selection.size && (
              <Button className="small link" onClick={() => choose(new Set())}>
                清空选择
              </Button>
            )}
          </div>
          {blocked && <Alert>选择数量超出上限，请取消部分勾选。</Alert>}
          <CheckBox
            key={[...selection].join(',')}
            name="consent"
            required
            label={
              client
                ? '已逐条核对需求、原问和检测入口，确认所选均为独立词条'
                : '已逐条核对来源与使用授权，确认已移除敏感信息'
            }
          />
        </Form>
      ) : (
        <Empty title={client ? '暂时没有可以签认的问题' : '还没有可提取的脱敏询盘'}>
          {!client && (
            <Button className="primary" onClick={() => go('research')}>
              前往市场调研录入
            </Button>
          )}
        </Empty>
      )}
    </Modal>
  )
}
