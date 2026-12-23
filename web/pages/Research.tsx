import { Competition } from './Competition'
import { ResearchPage } from './Jobs'
import { useState } from 'react'
import { Plus, FileSearch, BookCheck, Newspaper } from 'lucide-react'
import { categories, materialKinds } from '../../shared/questions'
import { useApp, fmt, timeOf, localInput } from '../api'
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
  Tag,
  Title,
} from '../components/UI'
type Kind = keyof typeof materialKinds

export function MaterialForm({
  close,
  done,
  initial = 'demand',
  onlyDemand = false,
}: {
  close: () => void
  done?: (id: string) => Promise<void>
  initial?: Kind
  onlyDemand?: boolean
}) {
  const { act } = useApp()
  const [kind, set] = useState<Kind>(initial),
    [bulk, toggle] = useState(false)
  return (
    <Modal close={close} title={onlyDemand ? '补充需求依据' : '录入调研资料'} wide>
      <Alert kind="info">
        请仅录入已获许可、可供该企业复核的脱敏资料。转发与转载应合并。AI 回答仅可登记关联的计划格编号。
      </Alert>
      <Form
        label={onlyDemand ? '保存并关联' : '保存资料'}
        cancel={close}
        submit={async (v) => {
          const id = await act(
            bulk ? '导入询盘' : '录入资料',
            { ...v, kind, category: bulk ? '脱敏询盘' : v.category, occurred: timeOf(v.occurred) },
            '资料已入库，相同内容自动去重',
          )
          if (done) await done(id)
          close()
        }}
      >
        <div className="grid2">
          {!onlyDemand && (
            <Field
              label="资料性质"
              name="kind"
              defaultValue={kind}
              options={materialKinds}
              onChange={(v) => {
                set(v as Kind)
                toggle(false)
              }}
            />
          )}
          <Field
            key={kind}
            label="来源渠道"
            name="category"
            disabled={bulk}
            options={bulk ? ['脱敏询盘'] : categories[kind]}
          />
          <Field
            label="原始时间"
            type="datetime-local"
            name="occurred"
            required
            defaultValue={localInput()}
          />
          <Field label="来源定位" name="locator" placeholder="原帖地址或内部资料编号、页码" required />
          <Field label="样本单位" name="unit" placeholder="如 独立会话" required />
          <Field label="去重方式" name="dedup" placeholder="如 相同工单及转发合并" required />
          <Field label="使用权限及依据" name="permission" required placeholder="授权范围和记录编号" />
        </div>
        {!onlyDemand && kind === 'demand' && (
          <CheckBox name="bulk" label="批量粘贴脱敏询盘（每行一条，最多 200 条）" onChange={toggle} />
        )}
        <Field
          label={kind === 'observation' ? '计划格编号' : '脱敏内容'}
          name="content"
          rows={4}
          required
        />
        <CheckBox name="agreed" required label="已核对渠道、日期、脱敏与项目内展示权限" />
      </Form>
    </Modal>
  )
}

export function Research() {
  const {
    state: { research: r, materials, facts, project: p },
    ops,
    canReview,
    act,
    go,
    session,
  } = useApp()
  const [mode, set] = useState(''),
    [filter, choose] = useState('all')
  const close = () => set('')
  const supply = materials.filter((m) => m.kind === 'supply')
  const list = materials.filter((m) => filter === 'all' || m.kind === filter)
  const m = materials.find((x) => x.id === mode)
  return (
    <>
      <Title title="市场调研" sub="需求、供给与 AI 观测分别留档，可追溯到原始材料">
        {ops && <Button onClick={() => set('web')}>网页调研</Button>}
        <Button onClick={() => set('report')}>
          <FileSearch />
          调研报告
        </Button>
        {ops && (
          <Button className="primary" onClick={() => set('add')}>
            <Plus />
            录入资料
          </Button>
        )}
      </Title>
      <section className="grid4 stats">
        {Object.entries(materialKinds).map(([k, v]) => (
          <button
            key={k}
            className={'card ' + (filter === k ? 'highlight' : '')}
            onClick={() => choose(filter === k ? 'all' : k)}
          >
            <small>{v}</small>
            <strong>{materials.filter((m) => m.kind === k).length}</strong>
            <span> 份</span>
          </button>
        ))}
      </section>
      <Competition />
      <Card
        title={
          <>
            <Newspaper />
            调研资料
          </>
        }
        extra={
          <Choice
            label="资料筛选"
            value={filter}
            change={choose}
            options={{ all: '所有性质', ...materialKinds }}
          />
        }
      >
        {list.length ? (
          <div className="records">
            {list.map((m) => (
              <button className="record" onClick={() => set(m.id)} key={m.id}>
                <div className="row">
                  <Tag tone={m.kind === 'demand' ? 'good' : 'info'}>{materialKinds[m.kind]}</Tag>
                  <strong>{m.category}</strong>
                  <small>
                    {fmt(m.occurred)} · {m.unit}
                  </small>
                </div>
                <p>{m.content}</p>
                <small>
                  {m.locator} · {m.id}
                </small>
              </button>
            ))}
          </div>
        ) : (
          <Empty
            title="暂无调研资料"
            info="从一条有授权的脱敏询盘开始，保留来源与时间。供给资料可作为企业事实依据。"
          />
        )}
      </Card>
      <Card
        title={
          <>
            <BookCheck />
            企业事实库
          </>
        }
        extra={
          ops && (
            <Button onClick={() => set('fact')}>
              <Plus />
              新增事实
            </Button>
          )
        }
      >
        {!facts.length ? (
          <Empty
            title="尚无已登记的企业事实"
            info="请先录入报价页、产品页等供给资料，再填写可逐条核对的事实。"
          />
        ) : (
          facts.map((f) => {
            const old = facts.some((x) => x.label === f.label && x.version > f.version)
            const expired = f.expires <= Date.now()
            return (
              <div key={f.id} className="list-row">
                <div>
                  <div className="row">
                    <b>
                      {f.label} · V{f.version}
                    </b>
                    <Tag tone={f.reviewer && !old && !expired ? 'good' : 'warn'}>
                      {old ? '旧版本' : expired ? '已过期' : f.reviewer ? '已核实' : '待审核'}
                    </Tag>
                    <Tag>{f.publishable ? '允许公开' : '内部资料'}</Tag>
                  </div>
                  <p>{f.content}</p>
                  <small>
                    {f.id} · 有效至 {fmt(f.expires)} · {f.reviewer ? '审核人 ' + f.reviewer : '未审核'}
                  </small>
                  <Button className="link" onClick={() => set(f.material)}>
                    查看原始资料
                  </Button>
                </div>
                {canReview && !old && !expired && !f.reviewer && f.author !== session.user?.id && (
                  <Action run={() => act('审核事实', { id: f.id })}>核实通过</Action>
                )}
              </div>
            )
          })
        )}
      </Card>
      {mode === 'web' && <ResearchPage close={close} />}
      {mode === 'add' && <MaterialForm close={close} />}
      {mode === 'fact' && (
        <Modal title="新增或更新企业事实" close={close}>
          {!supply.length ? (
            <Empty title="需要一份供给资料" info="先录入可核验的企业资料，不能将推测作为依据。">
              <Button onClick={() => set('add')}>录入资料</Button>
            </Empty>
          ) : (
            <Form
              submit={async (v) => {
                await act('新增事实', {
                  ...v,
                  publishable: !!v.publishable,
                  expires: timeOf(v.expires + 'T23:59:59+08:00'),
                })
                close()
              }}
              label="提交审核"
            >
              <Field
                label="事实名称"
                hint="同名内容将创建新版本，旧版文稿需重新核实。"
                name="label"
                required
                placeholder="如 同义问法计费规则"
              />
              <Field
                label="供给资料"
                name="material"
                options={Object.fromEntries(supply.map((s) => [s.id, s.category + ' · ' + s.locator]))}
              />
              <Field label="事实内容" name="content" rows={4} required />
              <Field label="有效期至" name="expires" type="date" required />
              <CheckBox label="企业已授权对外公开" name="publishable" />
            </Form>
          )}
        </Modal>
      )}
      {m && (
        <Modal title={materialKinds[m.kind] + ' · ' + m.category} drawer close={close}>
          <p className="prose">{m.content}</p>
          <KV
            data={{
              资料编号: m.id,
              来源定位: m.locator,
              发生时间: fmt(m.occurred, true),
              采集时间: fmt(m.created, true),
              样本单位: m.unit,
              去重方式: m.dedup,
              使用权限: m.permission,
            }}
          />
          {ops && m.kind === 'demand' && (
            <Action
              className="primary"
              run={async () => {
                const id = await act('提取问句', { id: m.id })
                go('questions', id)
              }}
            >
              提取自然问句到词库
            </Action>
          )}
        </Modal>
      )}
      {mode === 'report' && (
        <Modal title="市场调研报告" close={close} wide>
          {session.demo && <Tag tone="demo">模拟数据，非平台实测</Tag>}
          <h3>
            {p.name} · {fmt(Date.now())}
          </h3>
          <KV data={{ 所属行业: p.industry, 业务: p.business, 用户画像: p.audience, 服务区域: p.areas }} />
          <h3>已收集的需求与供给</h3>
          <p>
            去重后有 {r.demand} 份需求证据、{r.supply} 份供给资料、{r.observations}{' '}
            条观测索引。下列主题由关键词匹配，同一份资料可涉及多个主题。样本数量不能推断市场搜索量。
          </p>
          {r.groups.map((g) => (
            <div key={g.name}>
              <b>{g.name}</b> · {g.refs.length} 份
              {g.refs.map((id) => (
                <button key={id} className="btn link" onClick={() => set(id)}>
                  {id}
                </button>
              ))}
            </div>
          ))}
          <h3>同行公开资料</h3>
          {r.competitors.length ? (
            r.competitors.map((m) => (
              <p key={m.id}>
                {m.content} · {m.locator}
              </p>
            ))
          ) : (
            <p>暂无同行页面，竞争情况未知。</p>
          )}
          <h3>待验证假设</h3>
          {r.hypotheses.length ? (
            r.hypotheses.map((m) => (
              <p key={m.id}>
                {m.content} · {m.id}
              </p>
            ))
          ) : (
            <p>暂无假设</p>
          )}
          <h3>资料缺口</h3>
          <p>{r.gaps.join('、') || '建议定期核实材料有效期与使用权限。'}</p>
          <Button onClick={() => window.print()}>打印 / 另存 PDF</Button>
        </Modal>
      )}
    </>
  )
}
