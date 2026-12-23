import { Examples } from './components/Examples'
import { Jobs } from './pages/Jobs'
import { Workflow } from 'lucide-react'
import { Content } from './pages/Content'
import { Analysis } from './pages/Analysis'
import { Publication } from './pages/Publication'
import { Lightbulb, FilePenLine, Send } from 'lucide-react'
import { Reports } from './pages/Reports'
import { Monitor, Permissions } from './pages/Monitor'
import { ShieldCheck, FileBarChart2 } from 'lucide-react'
import './style.css'
import { Overview } from './pages/Overview'
import { Research } from './pages/Research'
import { Questions } from './pages/Questions'
import { BookOpen, Layers3 } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowRight,
  BookOpenText,
  Building2,
  Check,
  ChevronDown,
  CircleHelp,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ScanSearch,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react'
import { roles, type Role } from '../shared/project'
import type { Identity } from '../server/app'
import type { Workspace } from '../server/commands'
import { compare, summarize, type Entry } from '../shared/coverage'
import { sample } from '../server/fixtures'
import { Context, request, errorText, newRequestId, type AppData, type Route } from './api'
import { Brand, Alert, Button, Field, Form, Modal, Tag } from './components/UI'
import { Company, Welcome, ProjectForm } from './pages/Company'
const portable = import.meta.env.MODE === 'netlify'
const links = [
  {
    label: '工作台',
    items: [
      { page: 'home', label: '检索概览', icon: Activity, view: Overview },
      { page: 'monitor', label: '检测中心', icon: ScanSearch, view: Monitor },
      { page: 'reports', label: '客户交付', icon: FileBarChart2, view: Reports },
    ],
  },
  {
    label: '调研与词库',
    items: [
      { page: 'research', label: '市场调研', icon: BookOpen, view: Research },
      { page: 'questions', label: '智能词库', icon: Layers3, view: Questions },
    ],
  },
  {
    label: '内容与优化',
    items: [
      { page: 'analysis', label: '优化分析', icon: Lightbulb, view: Analysis },
      { page: 'content', label: '内容生产', icon: FilePenLine, view: Content },
      { page: 'publication', label: '发布与复测', icon: Send, view: Publication },
    ],
  },
  {
    label: '管理',
    items: [
      { page: 'company', label: '企业管理', icon: Building2, view: Company },
      { page: 'jobs', label: '任务调度', icon: Workflow, view: Jobs, staff: true },
      { page: 'permissions', label: '采样授权', icon: ShieldCheck, view: Permissions, admin: true },
    ],
  },
]
function Login({ demo, onLogin }: { demo: boolean; onLogin: (role?: Role, v?: unknown) => Promise<void> }) {
  const [error, set] = useState('')
  return (
    <main className="login">
      <div className="login-content">
        <Brand />
        <h1>{portable ? '选择演示身份' : '登录工作台'}</h1>
        <p className="muted">
          {portable
            ? '进度仅保存在当前浏览器，请勿输入真实资料。'
            : '欢迎使用基连互动 GEO 智能检索优化平台'}
        </p>
        {!portable && (
          <Form
            label="登录"
            submit={async (v) => {
              await onLogin(undefined, v)
            }}
          >
            <Field
              label="账号"
              name="username"
              required
              autoComplete="username"
              placeholder="请输入登录账号"
            />
            <Field
              label="密码"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="请输入密码"
            />
          </Form>
        )}
        {demo && (
          <>
            <div className="or">体验独立演示空间</div>
            <div className="grid2">
              {(Object.keys(roles) as Role[]).map((role) => (
                <Button key={role} onClick={() => onLogin(role).catch((e) => set(errorText(e)))}>
                  <UsersRound />
                  {roles[role]}体验
                </Button>
              ))}
            </div>
            <small>模拟数据，非平台实测。请勿录入真实企业资料。</small>
          </>
        )}
        {error && <Alert>{error}</Alert>}
      </div>
    </main>
  )
}
function App() {
  const [session, identity] = useState<Identity>(),
    [state, update] = useState<Workspace>(),
    [route, navigate] = useState<Route>(),
    [message, toast] = useState(''),
    [error, fail] = useState('')
  const [popup, show] = useState(''),
    [collapsed, collapse] = useState(false),
    [mobile, toggle] = useState(false)
  const generation = useRef(0),
    timer = useRef<number>(0)
  function notify(s: string) {
    toast(s)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => toast(''), 3200)
  }
  function handle(err: unknown) {
    notify(errorText(err))
  }
  const close = () => {
    show('')
    toggle(false)
  }
  async function read(initial = false) {
    const current = ++generation.current
    const next = await request<Identity>('/session')
    const atLogin = location.pathname === '/login' || (portable && location.pathname === '/login/')
    if (
      !next.user &&
      initial &&
      next.demoEnabled &&
      !atLogin &&
      (!location.hash.includes('share-') || location.hash.includes('entry=demo'))
    ) {
      await request('/demo', { role: 'admin' })
      return read()
    }
    if (initial && atLogin && next.demo) {
      next.user = null
      next.projects = []
    }
    const params = new URLSearchParams(location.hash.slice(1))
    const pid = next.projects.find((x) => x.id === params.get('pid'))?.id || next.projects[0]?.id || ''
    const entry: Entry = next.demo
      ? 'demo'
      : ['web', 'api'].includes(params.get('entry') || '')
        ? (params.get('entry') as Entry)
        : 'app'
    const nextRoute = {
      pid,
      entry,
      round: params.get('round') || '',
      page: params.get('page') || 'home',
      focus: params.get('focus') || '',
    }
    const data = pid
      ? await request<Workspace>('/projects/' + pid + '?' + new URLSearchParams(nextRoute))
      : undefined
    if (generation.current !== current) return
    fail('')
    identity(next)
    update(data)
    navigate(nextRoute)
  }
  function load() {
    read().catch((e) => fail(errorText(e)))
  }
  useEffect(() => {
    read(true).catch((e) => fail(errorText(e)))
    const changed = () => {
      close()
      load()
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  async function logIn(role?: Role, data?: unknown) {
    await request(role ? '/demo' : '/login', role ? { role } : data)
    history.replaceState(
      null,
      '',
      role
        ? '/demo' + (session?.demo ? location.hash : '')
        : '/' + (location.hash.includes('share-') ? location.hash : ''),
    )
    close()
    update(undefined)
    await read()
  }
  if (portable && (!session || !route)) return <DemoStatus failed={!!error} />
  if (error)
    return (
      <main className="center stack">
        <Alert kind="bad">{error}</Alert>
        <Button onClick={() => location.assign('/')}>返回首页</Button>
        <Button onClick={() => location.assign('/login')}>重新登录</Button>
      </main>
    )
  if (!session || !route)
    return (
      <main className="center">
        <Brand />
      </main>
    )
  if (!session.user) return <Login demo={session.demoEnabled} onLogin={logIn} />
  function select(changes: Partial<Route>) {
    const next = { ...route!, ...changes }
    if (changes.pid || (changes.entry && !changes.round)) next.round = ''
    if (changes.pid) next.focus = ''
    const hash = new URLSearchParams(next).toString()
    if (location.hash.slice(1) === hash) load()
    else location.hash = hash
    close()
  }
  const go = (page: string, focus = '') => select({ page, focus })
  async function act(action: string, data: unknown = {}, message = '已保存') {
    const result = await request<{ id: string }>('/projects/' + route!.pid + '/actions', {
      action,
      data,
      request: newRequestId(),
    })
    await read()
    if (message) notify(message)
    return result.id
  }
  const role = state?.role || (session.user.admin ? 'admin' : 'customer')
  const ops = role === 'operator' || role === 'admin'
  const value: AppData = {
    session,
    route,
    state: state!,
    ops,
    canReview: role === 'admin' || role === 'reviewer',
    client: role === 'customer',
    go,
    select,
    reload: read,
    act,
    notify,
    handle,
  }
  const sections = links.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        !('staff' in item && item.staff && !ops) && !('admin' in item && item.admin && role !== 'admin'),
    ),
  }))
  const nav = sections.flatMap((g) => g.items)
  const active = nav.find((item) => item.page === route.page) || nav[0]
  const Page = active.view
  return (
    <Context.Provider value={value}>
      <div className={`shell ${collapsed ? 'compact' : ''} ${mobile ? 'menu-open' : ''}`}>
        {mobile && <button aria-label="关闭菜单" className="shade" onClick={close} />}
        <aside className="sidebar">
          <div className="brand-row">
            <Brand />
            <Button className="icon mobile" aria-label="关闭导航" onClick={close}>
              <X />
            </Button>
          </div>
          <nav>
            {!!state &&
              sections
                .filter((x) => x.items.length)
                .map((g) => (
                  <div className="nav-group" key={g.label}>
                    <small>{g.label}</small>
                    {g.items.map((item) => (
                      <button
                        key={item.page}
                        title={item.label}
                        className={active.page === item.page ? 'selected' : ''}
                        onClick={() => go(item.page)}
                      >
                        <item.icon />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                ))}
          </nav>
          <div className="side-footer">
            <button onClick={() => show('help')} title="操作指南">
              <BookOpenText />
              <span>操作指南</span>
            </button>
            <button
              className="collapse"
              onClick={() => collapse(!collapsed)}
              title={collapsed ? '展开导航' : '收起导航'}
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              <span>收起导航</span>
            </button>
          </div>
        </aside>
        <div className="main">
          <header className="topbar">
            <Button className="icon mobile" aria-label="打开导航" onClick={() => toggle(true)}>
              <Menu />
            </Button>
            <div className="menu-holder company-menu">
              <button className="switcher" onClick={() => show(popup === 'project' ? '' : 'project')}>
                <div className="square">
                  <Building2 />
                </div>
                <strong>{state?.project.name || '选择企业'}</strong>
                <ChevronDown size={15} />
              </button>
              {popup === 'project' && (
                <div className="dropdown">
                  <small>切换企业</small>
                  {session.projects.map((item) => (
                    <button key={item.id} onClick={() => select({ pid: item.id, page: 'home' })}>
                      {item.name}
                      {item.id === route.pid && <Check />}
                    </button>
                  ))}
                  {ops && (
                    <button className="accent" onClick={() => show('create')}>
                      <Plus />
                      新建企业
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="spacer" />
            {session.demo && (
              <Tag tone="demo">
                <span>模拟数据，非平台实测</span>
              </Tag>
            )}
            <Button className="icon desktop" aria-label="帮助" title="帮助" onClick={() => show('help')}>
              <CircleHelp />
            </Button>
            <div className="menu-holder">
              <button
                className="account"
                aria-label="账号与角色"
                onClick={() => show(popup === 'account' ? '' : 'account')}
              >
                <span className="avatar">
                  {session.demo ? roles[role][0] : session.user.displayName[0]}
                </span>
                <b>{session.demo ? roles[role] : session.user.displayName}</b>
                <ChevronDown size={15} />
              </button>
              {popup === 'account' && (
                <div className="dropdown right">
                  <small>
                    {portable ? '演示工作台' : session.user.username} · {roles[role]}
                  </small>
                  {session.demo &&
                    (Object.keys(roles) as Role[]).map((r) => (
                      <button key={r} onClick={() => logIn(r).catch(handle)}>
                        <UserRound />
                        切换为{roles[r]}
                        {r === role && <Check />}
                      </button>
                    ))}
                  {!session.demo && (
                    <button onClick={() => show('password')}>
                      <UserRound />
                      修改密码
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      await request('/logout', {})
                      location.assign('/login')
                    }}
                  >
                    <LogOut />
                    {session.demo ? (portable ? '退出演示' : '退出演示 / 正式登录') : '退出登录'}
                  </button>
                </div>
              )}
            </div>
          </header>
          {['project', 'account'].includes(popup) && (
            <button className="backdrop" aria-label="关闭选单" onClick={close} />
          )}
          <main className="workspace stack">
            {portable && (
              <div className="portable-tip">
                <a href="/" style={{ flexShrink: 0 }}>
                  返回概览
                </a>
                <span>进度仅存于此浏览器，请勿填入真实资料。</span>
                <button onClick={() => show('portable')}>使用说明</button>
              </div>
            )}
            {state ? <Page key={route.pid + '-' + role + '-' + route.page} /> : <Welcome />}
          </main>
        </div>
        {popup === 'create' && (
          <ProjectForm
            close={close}
            done={async (pid) => {
              await read()
              select({ pid, page: 'home' })
            }}
          />
        )}
        {popup === 'password' && !session.demo && (
          <Modal title="修改登录密码" close={close}>
            <Form
              label="更新并重新登录"
              cancel={close}
              submit={async (v) => {
                if (v.password !== v.again) throw new Error('两次输入的新密码不一致')
                await request('/account/password', { current: v.current, password: v.password })
                location.replace('/login')
              }}
            >
              <Alert kind="info">修改成功后，所有设备的旧会话将失效。请重新登录。</Alert>
              <Field
                name="current"
                label="原密码"
                type="password"
                autoComplete="current-password"
                required
              />
              <Field
                name="password"
                label="新密码（至少 12 个字符）"
                type="password"
                autoComplete="new-password"
                required
              />
              <Field
                name="again"
                label="再次输入新密码"
                type="password"
                autoComplete="new-password"
                required
              />
            </Form>
          </Modal>
        )}
        {portable && popup === 'portable' && (
          <Modal title="演示工作台" close={close}>
            <p>
              这里预装了两轮模拟结果和一个练习项目。右上角可切换客户、运营、审核人和管理员。所有企业、价格、引用和问答仅供练习。
            </p>
            <p>
              公开概览可直接通过网址查看。操作记录保存在当前浏览器中。清除网站数据或关闭无痕窗口会丢失练习进度，重要的演示记录请先导出。
            </p>
            <p>
              页面打开时执行本地任务，关闭后到期的任务下次打开再处理。工作台生成的练习分享链接只在同一浏览器中有效。正式登录、付费调用和对外发文均已关闭。
            </p>
            <Button className="primary" onClick={close}>
              知道了
            </Button>
          </Modal>
        )}
        {popup === 'help' && (
          <Modal title="从问题到交付" close={close}>
            <div className="guide">
              <ScanSearch />
              <div>
                <h3>哪些问题能搜到我的企业？</h3>
                <p>
                  同一问题跨平台只计 1
                  条。至少一个有效正文明确提到企业，即为已搜到。四次有效回答均未提及才算未搜到，其余待核实。
                </p>
              </div>
            </div>
            {session.demo && (
              <Alert kind="info">
                模拟数据，非平台实测。通过右上角账号菜单切换角色。演示与正式数据隔离，切勿在演示库输入真实信息。
              </Alert>
            )}
            <ol>
              <li>运营建企业，录入别名并导入候选问题。</li>
              <li>补齐需求依据，人工核对相似问法，客户确认词单。</li>
              <li>冻结题库，记录四个平台在同一入口的新会话结果。</li>
              <li>审核证据，抽查并封存本轮报告。没有发文也能做基线。</li>
              <li>按证据规划内容，人工发布后核验网址，按原问复测。</li>
            </ol>
            <Examples />
            <Button className="primary" onClick={close}>
              知道了
              <ArrowRight />
            </Button>
          </Modal>
        )}
        {message && (
          <div className="toast" role="status">
            {message}
          </div>
        )}
      </div>
    </Context.Provider>
  )
}
function DemoStatus({ failed = false }: { failed?: boolean }) {
  const base = sample(true)
  const rows = sample(false).map((cells, i) => ({ cells, change: compare(cells, base[i]) }))
  const totals = summarize(rows, rows.length)
  return (
    <main className="center">
      <section data-geo-preview className="login-content stack">
        <Brand />
        <div>
          <h2>青岚数字科技 · 检索概览</h2>
          <span className="muted">模拟数据，非平台实测</span>
        </div>
        <div className="box stack">
          <div>
            已搜到 <strong className="accent">{totals.FOUND}</strong> 条
          </div>
          <div>
            四平台均未搜到 <strong>{totals.NOT_FOUND}</strong> 条
          </div>
          <div>
            待核实 <strong>{totals.PENDING}</strong> 条
          </div>
        </div>
        {failed ? (
          <Alert kind="bad">工作台暂时无法加载，仍可返回概览查看全部结果。</Alert>
        ) : (
          <p role="status">正在打开演示工作台…</p>
        )}
        <div className="actions">
          <a className="btn primary" href="/">
            返回概览
          </a>
          {failed && <Button onClick={() => location.reload()}>重新加载</Button>}
        </div>
      </section>
    </main>
  )
}
const root = createRoot(document.getElementById('root')!)
if (portable) {
  root.render(<DemoStatus />)
  const timer = window.setTimeout(() => root.render(<DemoStatus failed />), 15000)
  import('./portable-start')
    .then(async (m) => {
      await m.start()
      Object.assign(window, { geoDemoRequest: m.request })
      root.render(<App />)
    })
    .catch(() => root.render(<DemoStatus failed />))
    .finally(() => clearTimeout(timer))
} else root.render(<App />)
