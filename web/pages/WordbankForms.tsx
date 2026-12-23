import { useState } from 'react'
import { Download } from 'lucide-react'
import { list } from '../../shared/project'
import { templateNames, templateQuestions, type TemplateKey } from '../../shared/industry-templates'
import { entries } from '../../shared/coverage'
import { reviewIndex, questionStates } from '../../shared/questions'
import { sizes, careerThemes, expansionKinds } from '../../shared/wordbank'
import { readWordbook, exportCSV, makeWordbook } from '../../shared/wordbank-files'
import type { Question } from '../../server/services/questions'
import { useApp } from '../api'
import { Action, Alert, Button, CheckBox, Field, Form, Modal } from '../components/UI'

export async function saveRows(name: string, rows: string[][], excel: boolean) {
  const blob = excel
    ? new Blob([await makeWordbook(rows, name)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    : new Blob([exportCSV(rows)], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.download = 'GEO-' + name + (excel ? '.xlsx' : '.csv')
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
export function Exports({
  name,
  rows,
  disabled = false,
}: {
  name: string
  rows: () => string[][]
  disabled?: boolean
}) {
  return (
    <div className="actions">
      {[false, true].map((excel) => (
        <Action
          key={Number(excel)}
          className="small"
          disabled={disabled}
          run={() => saveRows(name, rows(), excel)}
        >
          <Download />
          {excel ? '导出 Excel' : '导出 CSV'}
        </Action>
      ))}
    </div>
  )
}
type BatchProps = { close: () => void; done: (id: string) => void }
export function Expansion({ close, done }: BatchProps) {
  const {
    state: { project: p, wordbank },
    act,
    go,
  } = useApp()
  const [mode, setMode] = useState(wordbank.rid ? 'career' : 'general'),
    [size, setSize] = useState('150'),
    [template, setTemplate] = useState<TemplateKey>('general')
  const prompts = template === 'general' ? [] : templateQuestions[template]
  const first = (text: string | undefined, max: number) => (list(text || '')[0] || '').slice(0, max)
  return (
    <Modal title="批量拓词" wide close={close}>
      <p className="muted">
        已带入档案中的首项。可按本批目标修改，不会覆盖档案。规则生成的问句需核实真实需求。
      </p>
      <Form
        cancel={close}
        label="生成候选"
        submit={async (v) => {
          const id = await act(
            '批量拓词',
            { ...v, preferNew: !!v.preferNew, count: Number(v.custom || v.size) },
            '已完成分类、去重与评分',
          )
          done(id)
        }}
      >
        <CheckBox
          name="preferNew"
          checked
          label="优先未使用的独立问法，模板不足时按实际数量生成。取消后可生成不同人群的问法变体。"
        />
        <div className="grid2">
          <Field
            label="拓展方向"
            name="mode"
            defaultValue={mode}
            onChange={setMode}
            options={{ general: '企业产品与服务', career: '职场方向' }}
          />
          <Field label="生成数量" name="size" defaultValue={size} options={sizes} onChange={setSize} />
          {size === '自定义' && (
            <Field
              label="自定义数量"
              name="custom"
              required
              type="number"
              min={1}
              max={3000}
              hint="可输入 1 至 3000 的整数"
            />
          )}
          {mode === 'general' && (
            <>
              <Field
                label="采购场景模板"
                name="template"
                defaultValue={template}
                options={templateNames}
                onChange={(v) => setTemplate(v as TemplateKey)}
              />
              <Field
                label="核心产品或主营业务"
                name="product"
                defaultValue={first(p.products || p.business || p.industry, 55)}
                required
                maxLength={55}
              />
            </>
          )}
          <Field label="行业" name="industry" maxLength={45} defaultValue={first(p.industry, 45)} />
          <Field label="岗位" name="role" maxLength={30} placeholder="如招聘经理" />
          <Field label="工作年限" name="years" maxLength={18} placeholder="如 3 至 5 年" />
          <Field
            label="城市或服务区域"
            name="city"
            maxLength={30}
            defaultValue={first(p.areas || p.region, 30)}
          />
          <Field label="目标人群" name="audience" maxLength={44} defaultValue={first(p.audience, 44)} />
          {mode === 'general' && (
            <>
              <Field
                label="产品优势"
                name="advantage"
                maxLength={48}
                defaultValue={first(p.advantages, 48)}
              />
              <Field label="客户痛点" name="pain" maxLength={48} defaultValue={first(p.pains, 48)} />
              <Field
                label="竞争对手"
                name="competitor"
                maxLength={48}
                defaultValue={first(p.competitors, 48)}
              />
            </>
          )}
        </div>
        {mode === 'general' && prompts.length > 0 ? (
          <div className="box">
            <b>
              {templateNames[template]} · {prompts.length} 个采购问题
            </b>
            <p>例如，{prompts[0][3]}？</p>
            <small>
              优先选取模板问题，余量用通用问题补充。结果按原有评分排序，用主题筛选可区分「
              {templateNames[template]}
              」和「通用补充」。打开原问查看建议核实的资料，仍需逐题验证需求。
            </small>
          </div>
        ) : (
          <small>{(mode === 'career' ? careerThemes : expansionKinds).join('、')}</small>
        )}
        <div className="row">
          <Button className="link" onClick={() => go('research')}>
            从真实咨询提取问题
          </Button>
          <small>只从已授权的需求资料提取。品牌自查和同义变体单列。</small>
        </div>
      </Form>
    </Modal>
  )
}
export function ImportSheet({ close, done }: BatchProps) {
  const { act } = useApp()
  const example = [
    ['问题ID', '标准问句', '主题', '核心关键词', '目标客群', '问题类型', '需求意图'],
    ['X001', '服务验收时应检查哪些交付资料？', '服务验收', '交付资料', '采购人员', '知识题', '验收准备'],
  ]
  return (
    <Modal title="批量导入词库" close={close}>
      <p>
        首行至少包含「问题ID」和「标准问句」，其余字段可选。相同编号、相同原问自动跳过，编号冲突时整批取消。
      </p>
      <Exports name="导入示例" rows={() => example} />
      <Form
        label="开始导入"
        cancel={close}
        submit={async (_, form) => {
          const f = (form.elements.namedItem('file') as HTMLInputElement).files?.[0]
          if (!f || !/\.(xlsx|csv)$/i.test(f.name)) throw Error('请选择 .csv 或 .xlsx 文件')
          const excel = /\.xlsx$/i.test(f.name)
          if (f.size > (excel ? 4 : 2) * 1_000_000) throw Error('文件过大，请分批导入')
          const data = await f.arrayBuffer()
          const csv = excel
            ? await readWordbook(data)
            : new TextDecoder('utf-8', { fatal: true }).decode(data)
          if (new TextEncoder().encode(csv).length > 2_000_000)
            throw Error('转换后数据超过 2 MB，请分批导入')
          const id = await act('批量导入词库', { csv }, '已导入并完成分类去重')
          done(id)
        }}
      >
        <label className="field">
          本地词单
          <input type="file" name="file" required accept=".csv,.xlsx" />
          <small>
            最多 3000 条。UTF-8 CSV 不超过 2 MB，Excel 不超过 4 MB，仅读取首个工作表，转换为 CSV
            后须小于等于 2 MB。请移除公式和个人信息。
          </small>
        </label>
      </Form>
    </Modal>
  )
}

export function BulkOperation({
  op,
  chosen,
  close,
  done,
  inspect,
  keepOnly,
}: BatchProps & {
  op: 'edit' | 'approve' | 'explore'
  chosen: Question[]
  inspect: (id: string) => void
  keepOnly: (ids: Set<string>) => void
}) {
  const { state, act, select, route } = useApp()
  const qids = chosen.map((q) => q.qid)
  const opened = state.rounds.find((r) => r.entry === route.entry && r.scope === 'explore' && !r.sealed)
  const edit = op === 'edit',
    explore = op === 'explore'
  const needsCheck = chosen.filter(
    (q) =>
      !(
        ['candidate', 'pending', ...(explore ? ['ready'] : [])].includes(q.status) &&
        (op !== 'approve' || (q.status === 'pending' && q.demand))
      ),
  )
  const label = edit ? '保存修改' : explore ? '创建探索轮次' : '提交客户复核'
  const sources = new Map(state.materials.map((m) => [m.id, m]))
  const groups = new Set<Question[]>()
  const pending = new Set<string>()
  const selected = new Set(qids)
  if (op === 'approve' && !needsCheck.length) {
    const index = reviewIndex(state.questions)
    for (const id of qids) {
      const group = index.get(id)
      if (group) groups.add(group)
      else pending.add(id)
    }
  }
  const submit = async (v: Record<string, string>) => {
    if (explore) {
      const rid = await act(
        '冻结并检测',
        { entry: route.entry, scope: 'explore', qids, label: v.label },
        '已建立探索轮次，未调用外部接口',
      )
      select({ page: 'monitor', round: rid, focus: '' })
    } else if (edit) {
      done(await act('批量整理词库', { qids, ...v }, '已保存本次变更'))
    } else {
      await act(
        '批量确认词条',
        { qids, action: 'approve', checked: v.checked === 'on', reason: v.reason, entry: route.entry },
        '已提交客户复核',
      )
      done('')
    }
  }
  return (
    <Modal
      title={(edit ? '批量修改' : explore ? '批量检测' : '批量去重复核') + ' · ' + qids.length + ' 条'}
      close={close}
      wide
    >
      {explore && opened ? (
        <>
          <Alert>{entries[route.entry]} 已有进行中的探索轮次，请先完成该轮。</Alert>
          <Button
            className="primary"
            onClick={() => select({ page: 'monitor', round: opened.id, focus: '' })}
          >
            查看已有轮次
          </Button>
        </>
      ) : needsCheck.length ? (
        <Alert>
          有 {needsCheck.length} 条不符合条件。
          {edit
            ? '只能修改待验证和待核验的独立问题。'
            : explore
              ? '请选择未签认、非品牌的独立问题。'
              : '仅可复核已关联需求依据的待核验问题。'}
          请重新筛选，包含{' '}
          {needsCheck
            .slice(0, 3)
            .map((q) => q.qid)
            .join('、')}
          。
        </Alert>
      ) : groups.size ? (
        <>
          <Alert>
            所选 {qids.length - pending.size} 条与本批或项目内其他问题近义，共 {groups.size} 组。
            点击原问核对依据。同一需求请合并为变体，独立需求须逐题说明差异。关闭详情后可继续本批复核。
          </Alert>
          <div className="wb-scroll">
            {[...groups].map((items, i) => (
              <div className="box" key={items[0].qid}>
                <b>近义对照 · 第 {i + 1} 组</b>
                {items.map((q) => (
                  <div key={q.qid}>
                    <Button className="link wrap" onClick={() => inspect(q.qid)}>
                      {selected.has(q.qid) ? '已选' : '项目内'} · {q.qid} · {questionStates[q.status]} ·{' '}
                      {q.text}
                    </Button>
                    <p>{(q.demand && sources.get(q.demand)?.content) || '尚未关联需求资料'}</p>
                  </div>
                ))}
              </div>
            ))}
          </div>
          {!!pending.size && (
            <Button onClick={() => keepOnly(pending)}>仅保留其余 {pending.size} 条继续复核</Button>
          )}
        </>
      ) : (
        <Form cancel={close} label={label} submit={submit}>
          {explore ? (
            <>
              <Alert kind="info">
                将为 {entries[route.entry]} 建立 {qids.length * 4}{' '}
                个待采样格。探索结果单列，正式检测仅可从检测中心按签认词单建立。
              </Alert>
              <Field label="轮次名称" name="label" required defaultValue="批量探索" maxLength={100} />
            </>
          ) : (
            <>
              {edit ? (
                <>
                  <small>留空的字段保持原值。原问、项目 ID 和已签认内容不会改写。</small>
                  <div className="grid2">
                    <Field label="新主题" name="topic" maxLength={200} />
                    <Field label="核心关键词" name="keyword" maxLength={300} />
                    <Field label="目标客群" name="audience" maxLength={400} />
                    <Field
                      label="问题类型"
                      name="kind"
                      options={{ '': '保持原值', 知识题: '知识题', 选购题: '选购题' }}
                    />
                  </div>
                </>
              ) : (
                <div className="wb-scroll">
                  {chosen.map((q) => (
                    <div key={q.qid} className="box">
                      <b>
                        {q.qid} · {q.text}
                      </b>
                      <p>{q.demand && sources.get(q.demand)?.content}</p>
                      <small>需求资料 {q.demand}</small>
                    </div>
                  ))}
                </div>
              )}
              <Field
                label={edit ? '修改原因' : '逐条核对后的去重理由'}
                name="reason"
                rows={2}
                required
                maxLength={300}
              />
              {!edit && (
                <CheckBox
                  label="已逐条核实真实需求、自然问法与独立决策，提交客户选择"
                  name="checked"
                  required
                />
              )}
            </>
          )}
        </Form>
      )}
    </Modal>
  )
}
