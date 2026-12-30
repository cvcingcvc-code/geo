import { useState } from 'react'
import { Portfolio } from './Portfolio'
import { Building2, UserPlus, Plus, PenLine, PanelsTopLeft } from 'lucide-react'
import { roles, type Project } from '../../shared/project'
import { fmt, request, useApp, useProjectCreator } from '../api'
import {
  Title,
  Card,
  Form,
  Field,
  Button,
  KV,
  Modal,
  Alert,
  Empty,
  Action,
  CheckBox,
} from '../components/UI'
export function ProjectForm({
  initial,
  close,
  done,
}: {
  initial?: Project
  close: () => void
  done: (id: string) => Promise<void>
}) {
  const { act, session } = useApp()
  const create = useProjectCreator()
  return (
    <Modal close={close} title={initial ? '编辑企业档案' : '新建企业'} wide>
      {session.demo && (
        <Alert kind="info">当前为演示空间，请只使用虚构资料。四种演示身份可共享此企业。</Alert>
      )}
      <Form
        cancel={close}
        label={initial ? '保存档案' : '创建企业'}
        submit={async (v) => {
          const data = { ...v, target: Number(v.target) }
          const id = initial ? await act('更新档案', data) : (await create(data)).id
          await done(id)
          close()
        }}
      >
        <div className="grid2">
          <Field name="name" label="企业名称" defaultValue={initial?.name} required maxLength={100} />
          <Field
            name="target"
            label="合同词条数"
            defaultValue={initial?.target ?? 150}
            required
            type="number"
            min={1}
            max={2000}
          />
          <Field name="brand" label="品牌名称" defaultValue={initial?.brand} />
          <Field
            name="aliases"
            label="确认别名"
            defaultValue={initial?.aliases}
            placeholder="用中文逗号分隔"
          />
          <Field name="exclusions" label="排除同名" defaultValue={initial?.exclusions} />
          <Field name="industry" label="所属行业" defaultValue={initial?.industry} />
          <Field name="region" label="所在地区" defaultValue={initial?.region} />
          <Field name="areas" label="服务区域" defaultValue={initial?.areas} />
          <Field name="audience" label="目标客群" defaultValue={initial?.audience} />
          <Field
            name="website"
            label="官网"
            defaultValue={initial?.website}
            type="url"
            placeholder="https://"
          />
          <Field name="accounts" label="认证账号" defaultValue={initial?.accounts} />
          {!session.protectedProfiles && (
            <Field name="contact" label="公开联系方式" defaultValue={initial?.contact} />
          )}
        </div>
        <Field name="business" label="主营业务" defaultValue={initial?.business} rows={2} />
        <Field name="products" label="产品与服务" defaultValue={initial?.products} rows={2} />
        <div className="grid2">
          <Field
            name="advantages"
            label="产品优势"
            defaultValue={initial?.advantages}
            rows={2}
            maxLength={800}
          />
          <Field name="pains" label="客户痛点" defaultValue={initial?.pains} rows={2} maxLength={800} />
          <Field
            name="competitors"
            label="竞争对手"
            defaultValue={initial?.competitors}
            maxLength={800}
            placeholder="用中文逗号分隔"
          />
          <Field name="qualification" label="企业资质" defaultValue={initial?.qualification} rows={2} />
          <Field name="cases" label="真实案例" defaultValue={initial?.cases} rows={2} />
          <Field name="start" type="date" label="服务开始" defaultValue={initial?.start} />
          <Field name="end" type="date" label="服务结束" defaultValue={initial?.end} />
        </div>
        {session.protectedProfiles ? (
          <Alert kind="info">
            企业档案只录公开资料。联系方式在销售工作台管理，合同与收款在订单中核对。
          </Alert>
        ) : (
          <Field name="contract" label="合同编号及服务约定" defaultValue={initial?.contract} />
        )}
        <small>档案用于整理业务范围。公开写稿还需要在调研中心提交有来源的事实并审核。</small>
      </Form>
    </Modal>
  )
}
export function Welcome() {
  const { session, select, reload } = useApp(),
    [open, set] = useState(false)
  return (
    <Card>
      {session.user?.admin ? (
        <section className="setup">
          <h1>创建第一家企业</h1>
          <p>先填写企业名称，建档后即可使用词库、检测、内容审核与客户报告。每家企业的数据独立保存。</p>
          <Button className="primary" onClick={() => set(true)}>
            <Plus />
            新建企业
          </Button>
          {!session.demo && (
            <>
              <h2>常用入口</h2>
              <p>无需先建档。销售和费用管理请通过公司授权网络访问。</p>
              <div className="setup-links">
                <a href="/quick">
                  <strong>访客初查</strong>
                  预览客户会问的三个问题
                </a>
                <a href="/sales">
                  <strong>销售工作台</strong>
                  查看咨询、分配负责人并跟进
                </a>
                <a href="/entitlements">
                  <strong>套餐与合同权益</strong>
                  核对订单、服务期限和额度
                </a>
                <a href="/control">
                  <strong>费用控制台</strong>
                  检查调用开关、预算和任务
                </a>
              </div>
            </>
          )}
        </section>
      ) : (
        <Empty title="暂无可访问的企业" info="请联系管理员分配企业权限。" />
      )}
      {open && (
        <ProjectForm
          close={() => set(false)}
          done={async (pid) => {
            await reload()
            select({ pid, page: 'home' })
          }}
        />
      )}
    </Card>
  )
}
export function Company() {
  const {
    state: { project: p, role, members, logs },
    session,
    reload,
    act,
    select,
    ops,
    canCreateProject,
    route,
    go,
  } = useApp()
  const [mode, set] = useState(''),
    [existing, binding] = useState(false)
  const close = () => set('')
  if (ops && route.focus === 'portfolio') return <Portfolio />
  return (
    <>
      <Title title="企业管理" sub="维护企业身份、服务合同与访问权限">
        {ops && (
          <Button onClick={() => go('company', 'portfolio')}>
            <PanelsTopLeft />
            多客户运营总览
          </Button>
        )}
        {canCreateProject && (
          <Button className="primary" onClick={() => set('new')}>
            <Plus />
            新建企业
          </Button>
        )}
      </Title>
      {ops && !canCreateProject && (
        <Alert kind="info">企业管理授权仅适用于已有企业。如需新建档案，请联系平台管理员。</Alert>
      )}
      <div className="grid2 align-start">
        <Card
          title={
            <>
              <Building2 />
              {p.name}
            </>
          }
          extra={
            ops && (
              <Button className="small" onClick={() => set('edit')}>
                <PenLine />
                编辑
              </Button>
            )
          }
        >
          <KV
            data={{
              品牌: p.brand,
              确认别名: p.aliases,
              排除同名: p.exclusions,
              所属行业: p.industry,
              主营业务: p.business,
              产品与服务: p.products,
              产品优势: p.advantages,
              客户痛点: p.pains,
              竞争对手: p.competitors,
              所在地区: p.region,
              服务区域: p.areas,
              目标客群: p.audience,
              官网: p.website,
              认证账号: p.accounts,
              联系方式: p.contact,
              资质: p.qualification,
              案例: p.cases,
            }}
          />
        </Card>
        <div className="stack">
          <Card title="服务合同">
            <KV
              data={{
                购买词条: p.target + ' 条',
                合同约定: p.contract,
                服务周期: (p.start || '待填写') + ' 至 ' + (p.end || '待填写'),
                档案更新: fmt(p.updated, true),
              }}
            />
          </Card>
          {role === 'admin' && (
            <Card
              title="企业成员"
              extra={
                !session.demo && (
                  <Button
                    className="small"
                    onClick={() => {
                      binding(false)
                      set('member')
                    }}
                  >
                    <UserPlus />
                    添加成员
                  </Button>
                )
              }
            >
              {session.demo && <p className="muted">在右上角切换演示身份，可分别体验签认、执行和审核。</p>}
              {members.map((m) => (
                <div key={m.id} className="list-row">
                  <span>
                    {m.displayName} · {m.role === 'admin' ? '企业管理员' : roles[m.role]}
                    <small>{m.username}</small>
                  </span>
                  {!session.demo &&
                    !!session.user?.admin &&
                    (m.role === 'operator' || m.role === 'admin') && (
                      <Action
                        className="small"
                        run={async () => {
                          const enabled = m.role !== 'admin'
                          if (!confirm('调整本企业管理权限将使该成员的旧会话失效，确定继续？')) return
                          await request('/projects/' + p.id + '/delegate', { id: m.id, enabled })
                          await reload()
                        }}
                      >
                        {m.role === 'admin' ? '解除管理' : '设为企业管理员'}
                      </Action>
                    )}
                  {!session.demo && (m.role !== 'admin' || !!session.user?.admin) && (
                    <Action
                      className="small"
                      run={async () => {
                        if (confirm('确定撤销该成员的项目访问权限？')) await act('移除成员', { id: m.id })
                      }}
                    >
                      撤销
                    </Action>
                  )}
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
      {role === 'admin' && (
        <Card title="操作日志">
          <div className="scroller">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>操作人</th>
                  <th>操作</th>
                  <th>记录编号</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l, i) => (
                  <tr key={i}>
                    <td>{fmt(l.created, true)}</td>
                    <td>{l.displayName}</td>
                    <td>{l.action}</td>
                    <td>{l.ref}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {(mode === 'edit' || (mode === 'new' && canCreateProject)) && (
        <ProjectForm
          initial={mode === 'edit' ? p : undefined}
          close={close}
          done={async (pid) => {
            await reload()
            if (pid !== p.id) select({ pid, page: 'home' })
          }}
        />
      )}
      {mode === 'member' && (
        <Modal title="添加企业成员" close={close}>
          <Form
            label={existing ? '授权此账号' : '创建账号'}
            submit={async (data) => {
              await request('/projects/' + p.id + '/members', data)
              await reload()
              close()
            }}
          >
            <Field
              name="mode"
              label="账号来源"
              options={
                session.user?.admin
                  ? { new: '创建独立账号', existing: '授权已有账号' }
                  : { new: '创建独立账号' }
              }
              onChange={(s) => binding(s === 'existing')}
            />
            <Field name="username" label="登录账号" required autoComplete="off" />
            {existing ? (
              <CheckBox
                name="confirm"
                required
                label={'已核实账号身份，允许此人访问 ' + p.name + ' 的项目资料'}
              />
            ) : (
              <>
                <Field name="displayName" label="姓名或称呼" required />
                <Field
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  label="初始密码（至少 12 字符）"
                  required
                />
              </>
            )}
            <Field
              name="role"
              label="权限"
              options={{
                customer: '客户 · 签认与抽查',
                operator: '运营 · 执行与编辑',
                reviewer: '审核人 · 复核与批准',
              }}
            />
            <small>
              本次授权仅限当前企业。{!existing && '请通过安全渠道交付密码，提醒成员首次登录后修改。'}
            </small>
          </Form>
        </Modal>
      )}
    </>
  )
}
