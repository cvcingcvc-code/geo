import { Cockpit } from './pages/Cockpit'
import { ChartNoAxesCombined, ListPlus, Layers } from 'lucide-react'
import { Examples } from './components/Examples'
import { Workflow } from 'lucide-react'
import { Lightbulb, FilePenLine, Send } from 'lucide-react'
import { ShieldCheck, FileBarChart2 } from 'lucide-react'
import './pages/production.css'
import './pages/wordbank.css'
import './pages/competition.css'
import './style.css'
import { Overview } from './pages/Overview'
import { BookOpen, Layers3, Sparkles } from 'lucide-react'
import { useState, useEffect, useRef, type ComponentType, lazy, Suspense } from 'react'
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
import type { Entry } from '../shared/coverage'
import { initialDemo, finishSample, sampleView, demoRequest } from './instant'
import { Context, useApp, request, errorText, newRequestId, type AppData, type Route } from './api'
import { Brand, Alert, Button, Field, Form, Modal, Tag } from './components/UI'
import { Company, Welcome, ProjectForm } from './pages/Company'
const portable = import.meta.env.MODE === 'netlify'
function PageUnavailable() {
  const app = useApp()
  return (
    <section className="stack" role="alert">
      <h2>这个页面没有加载成功</h2>
      <p>网络中断或版本更新都可能导致加载失败。可重新加载，或先在概览核对检索结果。</p>
      <div className="row">
        <Button className="primary" onClick={() => location.reload()}>
          重新加载页面
        </Button>
        {app && <Button onClick={() => app.go('home')}>回到检索概览</Button>}
      </div>
    </section>
  )
}
// 入口、客户驾驶舱和概览随首屏加载。其余页面按工作流拆分懒加载，出错时保留导航。
function deferred(load: () => Promise<ComponentType>) {
  return lazy(async () => {
    let timer: number | undefined
    try {
      const component = await Promise.race([
        load(),
        new Promise<ComponentType>((resolve) => {
          timer = window.setTimeout(() => resolve(PageUnavailable), 12000)
        }),
      ])
      return { default: component }
    } catch {
      return { default: PageUnavailable }
    } finally {
      window.clearTimeout(timer)
    }
  })
}
const Content = deferred(() => import('./pages/writing').then((m) => m.Content))
const Analysis = deferred(() => import('./pages/writing').then((m) => m.Analysis))
const Production = deferred(() => import('./pages/writing').then((m) => m.Production))
const Publication = deferred(() => import('./pages/writing').then((m) => m.Publication))
const Research = deferred(() => import('./pages/library').then((m) => m.Research))
const Questions = deferred(() => import('./pages/library').then((m) => m.Questions))
const Wordbank = deferred(() => import('./pages/library').then((m) => m.Wordbank))
const Jobs = deferred(() => import('./pages/library').then((m) => m.Jobs))
const Diagnosis = deferred(() => import('./pages/Diagnosis').then((m) => m.Diagnosis))
const Reports = deferred(() => import('./pages/Reports').then((m) => m.Reports))
const Monitor = deferred(() => import('./pages/Monitor').then((m) => m.Monitor))
const Permissions = deferred(() => import('./pages/Monitor').then((m) => m.Permissions))
const ShowcaseStandalone = deferred(() =>
  import('./components/Showcase').then((m) => () => <m.Showcase standalone />),
)
const links = [
  {
    label: '工作台',
    items: [
      { page: 'home', label: '检索概览', icon: Activity, view: Overview },
      { page: 'diagnosis', label: '品牌诊断', icon: Sparkles, view: Diagnosis },
      { page: 'cockpit', label: '客户驾驶舱', icon: ChartNoAxesCombined, view: Cockpit },
      {
        page: 'showcase',
        label: '运营演练',
        icon: Workflow,
        view: ShowcaseStandalone,
        demo: true,
        admin: true,
      },
      { page: 'monitor', label: '检测中心', icon: ScanSearch, view: Monitor },
      { page: 'reports', label: '客户交付', icon: FileBarChart2, view: Reports },
    ],
  },
  {
    label: '调研与词库',
    items: [
      { page: 'research', label: '市场调研', icon: BookOpen, view: Research },
      { page: 'questions', label: '智能词库', icon: Layers3, view: Questions },
      { page: 'wordbank', label: '批量词库', icon: ListPlus, view: Wordbank, staff: true },
    ],
  },
  {
    label: '内容与优化',
    items: [
      { page: 'analysis', label: '优化分析', icon: Lightbulb, view: Analysis },
      { page: 'content', label: '内容生产', icon: FilePenLine, view: Content },
      { page: 'production', label: '批量生产', icon: Layers, view: Production, team: true },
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
let initial = portable ? initialDemo() : undefined
function App() {
  const [session, identity] = useState<Identity | undefined>(initial?.session),
    [state, update] = useState<Workspace | undefined>(initial?.state),
    [route, navigate] = useState<Route | undefined>(initial?.route),
    [message, toast] = useState(''),
    [error, fail] = useState('')
  const [popup, show] = useState(''),
    [collapsed, collapse] = useState(false),
    [mobile, toggle] = useState(false)
  const [storageNotice, storage] = useState('')
  const [connection, setConnection] = useState<'starting' | 'slow' | 'ready' | 'failed'>('starting')
  const [switchingRole, setSwitchingRole] = useState<Role | ''>('')
  const generation = useRef(0),
    timer = useRef<number>(0)
  const roleHints: Record<Role, string> = {
    admin: '全部管理、演练与成员权限',
    operator: '运营执行、调研词库与发布复测权限',
    reviewer: '事实核验、内容审核与复核权限',
    customer: '仅客户可见报告、诊断与交付内容',
  }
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
    let next = await request<Identity>('/session')
    if (generation.current !== current) return
    if (!portable && !next.user && !next.demoEnabled && location.pathname === '/' && !location.hash) {
      const source = new URLSearchParams(location.search).get('from') || ''
      const known = ['小红书', '企业微信', '线下', '转介绍'].includes(source)
      location.replace('/quick' + (known ? '?from=' + encodeURIComponent(source) : ''))
      return
    }
    const atLogin = location.pathname === '/login' || (portable && location.pathname === '/login/')
    if (
      !next.user &&
      initial &&
      next.demoEnabled &&
      !atLogin &&
      (!location.hash.includes('share-') || location.hash.includes('entry=demo'))
    ) {
      await request('/demo', { role: 'admin' })
      if (generation.current !== current) return
      // 续用本次加载的序号，让登录后的首次读取错误仍能由 load 处理。
      next = await request<Identity>('/session')
      if (generation.current !== current) return
    }
    if (initial && atLogin && next.demo) {
      next.user = null
      next.projects = []
    }
    const params = new URLSearchParams(location.hash.slice(1))
    const requested = params.get('pid')
    const matched = next.projects.find((x) => x.id === requested)
    if (!portable && !next.demo && next.user && requested && !matched) {
      throw new Error('该企业不可访问或权限已变更，请返回首页重新选择。')
    }
    const pid = matched?.id || next.projects[0]?.id || ''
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
    if (portable) {
      finishSample()
      setConnection('ready')
    }
    fail('')
    identity(next)
    update(data)
    navigate(nextRoute)
  }
  async function load(first = false) {
    const sample = portable ? sampleView() : undefined
    if (sample && !first) {
      identity(sample.session)
      update(sample.state)
      navigate(sample.route)
    }
    const pending = read(first)
    const current = generation.current
    try {
      await pending
      return current === generation.current
    } catch (e) {
      if (current !== generation.current) return
      if (sample) setConnection('failed')
      else fail(errorText(e))
    }
  }
  useEffect(() => {
    initial = undefined
    const onStorage = (event: Event) => storage((event as CustomEvent<string>).detail)
    if (portable) window.addEventListener('geo:temporary', onStorage)
    const slow = portable
      ? window.setTimeout(() => setConnection((c) => (c === 'starting' ? 'slow' : c)), 3200)
      : undefined
    load(true)
    const changed = () => {
      close()
      load()
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', changed)
    return () => {
      window.removeEventListener('hashchange', changed)
      window.removeEventListener('geo:temporary', onStorage)
      clearTimeout(slow)
    }
  }, [])
  async function logIn(targetRole?: Role, data?: unknown) {
    if (targetRole) {
      if (switchingRole) return
      const activeRole = state?.role || (session?.user?.admin ? 'admin' : 'customer')
      if (session?.user && activeRole === targetRole && (!portable || connection === 'ready')) {
        close()
        notify('当前已是「' + roles[targetRole] + '」视角')
        return
      }
      setSwitchingRole(targetRole)
      generation.current++
      if (portable && connection === 'failed') setConnection('slow')
    }
    try {
      await request(targetRole ? '/demo' : '/login', targetRole ? { role: targetRole } : data)
      history.replaceState(
        null,
        '',
        targetRole
          ? (portable ? '/demo/' : '/demo') + (location.hash || '')
          : '/' + (location.hash.includes('share-') ? location.hash : ''),
      )
      // 登录已提交，重新读取权限前不再展示旧身份的操作或静态样本。
      close()
      if (portable) finishSample()
      identity(undefined)
      update(undefined)
      const ready = await load()
      if (ready && targetRole)
        notify('已切换为「' + roles[targetRole] + '」视角（' + roleHints[targetRole] + '）')
    } catch (err) {
      if (portable && targetRole) setConnection('failed')
      throw err
    } finally {
      if (targetRole) setSwitchingRole('')
    }
  }
  if (error)
    return (
      <main className="center stack">
        <Alert kind="bad">{error}</Alert>
        <Button className="primary" onClick={() => location.reload()}>
          重新加载页面
        </Button>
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
    if ((changes.pid || changes.entry) && changes.round === undefined) next.round = ''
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
  // 与服务端 createProject 一致。企业管理员的项目内管理权限不包含跨企业建档。
  const canCreateProject =
    ops && (!!session.user.admin || session.projects.some((p) => p.role === 'operator'))
  const value: AppData = {
    ready: !portable || connection === 'ready',
    session,
    route,
    state: state!,
    ops,
    canCreateProject,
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
        !('demo' in item && item.demo && !session.demo) &&
        !('team' in item && item.team && role === 'customer') &&
        !('staff' in item && item.staff && !ops) &&
        !('admin' in item && item.admin && role !== 'admin'),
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
            {(!!state || !!session.user.admin) &&
              sections
                .filter((x) => x.items.length)
                .map((g) => (
                  <div className="nav-group" key={g.label}>
                    <small>{g.label}</small>
                    {g.items.map((item) => (
                      <button
                        key={item.page}
                        disabled={!state}
                        title={state ? item.label : '请先新建企业，再进入' + item.label}
                        className={state && active.page === item.page ? 'selected' : ''}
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
                    <button
                      key={item.id}
                      className={item.id === route.pid ? 'active' : ''}
                      onClick={() => select({ pid: item.id, page: 'home' })}
                    >
                      <span>{item.name}</span>
                      {item.id === route.pid && <Check className="check" />}
                    </button>
                  ))}
                  {canCreateProject && (
                    <>
                      <div className="menu-divider" />
                      <button className="accent" onClick={() => show('create')}>
                        <Plus />
                        <span>新建企业</span>
                      </button>
                    </>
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
                  {session.demo ? roles[switchingRole || role][0] : session.user.displayName[0]}
                </span>
                <b>{switchingRole ? '切换中…' : session.demo ? roles[role] : session.user.displayName}</b>
                <ChevronDown size={15} />
              </button>
              {popup === 'account' && (
                <div className="dropdown right">
                  <small>
                    {portable ? '演示工作台' : session.user.username} · {roles[role]}
                  </small>
                  {session.demo &&
                    (Object.keys(roles) as Role[]).map((r) => (
                      <button
                        key={r}
                        className={r === role ? 'active' : ''}
                        disabled={Boolean(switchingRole)}
                        onClick={() => logIn(r).catch(handle)}
                      >
                        <UserRound />
                        <span>{switchingRole === r ? `正在切换为${roles[r]}…` : `切换为${roles[r]}`}</span>
                        {r === role && !switchingRole && <Check className="check" />}
                      </button>
                    ))}
                  {!session.demo && (
                    <>
                      <button onClick={() => location.assign('/quick')}>免费诊断</button>
                      <button onClick={() => location.assign('/sales')}>销售工作台</button>
                      <button
                        onClick={() =>
                          location.assign('/entitlements?pid=' + encodeURIComponent(route.pid))
                        }
                      >
                        套餐与合同权益
                      </button>
                      {!!session.user.admin && (
                        <button onClick={() => location.assign('/control')}>费用控制台</button>
                      )}
                    </>
                  )}
                  {!session.demo && (
                    <button onClick={() => show('password')}>
                      <UserRound />
                      <span>修改密码</span>
                    </button>
                  )}
                  <div className="menu-divider" />
                  <button
                    disabled={Boolean(switchingRole)}
                    onClick={async () => {
                      try {
                        await request('/logout', {})
                        location.replace('/login')
                      } catch {
                        fail('未能确认退出登录。请检查网络，重新登录后再确认退出。')
                      }
                    }}
                  >
                    <LogOut />
                    <span>
                      {session.demo ? (portable ? '退出演示' : '退出演示 / 正式登录') : '退出登录'}
                    </span>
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
                <span role="status">
                  {storageNotice ||
                    (connection === 'failed'
                      ? '可浏览演示项目和证据，演示交互引擎连接失败，请点右侧重试后再切换角色。'
                      : connection === 'slow'
                        ? '已打开演示项目，后台交互引擎加载中（就绪后可切换角色与编辑）。'
                        : connection === 'starting'
                          ? '正在连接演示交互引擎，稍候即可切换角色与编辑（进度仅存于此浏览器）。'
                          : '进度仅存于此浏览器，请勿填入真实资料。')}
                </span>
                {connection === 'failed' && (
                  <button
                    onClick={() => {
                      setConnection('slow')
                      load(true)
                    }}
                  >
                    重试连接
                  </button>
                )}
                <button onClick={() => show('portable')}>使用说明</button>
              </div>
            )}
            {state ? (
              <Suspense fallback={<p role="status">正在打开{active.label}…</p>}>
                <Page key={route.pid + '-' + role + '-' + route.page} />
              </Suspense>
            ) : (
              <>
                <Welcome />
                {!session.demo && !session.user.admin && <a href="/sales">销售工作台</a>}
              </>
            )}
          </main>
        </div>
        {popup === 'create' && canCreateProject && (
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
function scrubNetlifyDrawer() {
  const isDrawer = (el: Element) => {
    if (el.tagName === 'IFRAME') {
      const title = el.getAttribute('title') || ''
      const src = el.getAttribute('src') || ''
      return title.includes('Netlify') || src.includes('netlify.com')
    }
    if (el.hasAttribute('data-netlify-deploy-id')) return true
    const shadow = (el as HTMLElement).shadowRoot
    if (shadow?.querySelector('iframe[title*="Netlify"], iframe[src*="netlify.com"]')) return true
    return false
  }
  const sweep = () => {
    for (const el of Array.from(document.querySelectorAll('iframe, body > *'))) {
      if (isDrawer(el)) el.remove()
    }
  }
  sweep()
  const observer = new MutationObserver(sweep)
  observer.observe(document.documentElement, { childList: true, subtree: true })
  window.setTimeout(() => observer.disconnect(), 15_000)
}
if (portable) {
  Object.assign(window, { geoDemoRequest: demoRequest })
  scrubNetlifyDrawer()
}
const root = createRoot(document.getElementById('root')!)
if (import.meta.env.MODE !== 'netlify' && location.pathname === '/quick') {
  const Quick = deferred(() => import('./Quick').then((m) => m.default))
  root.render(
    <Suspense fallback={<main>正在加载免费诊断…</main>}>
      <Quick />
    </Suspense>,
  )
} else if (import.meta.env.MODE !== 'netlify' && location.pathname === '/sales') {
  const Sales = deferred(() => import('./Sales').then((m) => m.default))
  root.render(
    <Suspense fallback={<main>正在加载销售工作台…</main>}>
      <Sales />
    </Suspense>,
  )
} else if (import.meta.env.MODE !== 'netlify' && location.pathname === '/entitlements') {
  const Entitlements = deferred(() => import('./Entitlements').then((m) => m.default))
  root.render(
    <Suspense fallback={<main>正在加载合同权益…</main>}>
      <Entitlements />
    </Suspense>,
  )
} else if (import.meta.env.MODE !== 'netlify' && location.pathname === '/control') {
  const Control = deferred(() => import('./Control').then((m) => m.default))
  root.render(
    <Suspense fallback={<main>正在核对预算…</main>}>
      <Control />
    </Suspense>,
  )
} else root.render(<App />)
