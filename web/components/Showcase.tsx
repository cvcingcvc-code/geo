import { ArrowRight, FolderKanban, ScanSearch, FileCheck2, CalendarClock } from 'lucide-react'
import { useApp } from '../api'
import { Action, Alert, Card, Tag, Title } from './UI'
import './showcase.css'

const steps = [
  {
    icon: FolderKanban,
    title: '建档与确认',
    text: '从 4 张合成咨询单提取独立原问，查看客户如何确认问题和入口。',
  },
  {
    icon: ScanSearch,
    title: '基线与诊断',
    text: '核对四个平台的模拟回答，查看竞品同问和缺少的报价、交接说明。',
  },
  {
    icon: FileCheck2,
    title: '起草与核验',
    text: '追溯 2 篇问答的事实来源、修订、客户确认、审核及发布登记。',
  },
  {
    icon: CalendarClock,
    title: '复测与对比',
    text: '查看第 1 天的复测安排、实际引用字段与明确推荐样例，核对新增原问。',
  },
]
export function Showcase({ standalone = false }: { standalone?: boolean }) {
  const { session, state, ready, act, select } = useApp()
  if (!session.demo || state.role !== 'admin')
    return standalone ? <Alert>运营演练仅供演示管理员使用。当前项目不会发生变化。</Alert> : null
  async function enter() {
    if (!ready) return
    const before = window.location.hash
    const pid = await act('建立运营演练', {}, '')
    // 请求期间切换了项目或页面时，保留用户最新的导航。
    if (window.location.hash === before) select({ pid, page: 'cockpit' })
  }
  return (
    <>
      {standalone && <Title title="运营全流程演练" sub="从客户咨询到两轮问答对比" />}
      <Card className="showcase-card">
        <div className="showcase-head">
          <div className="stack tight">
            <div className="row">
              <Tag tone="info">合成演练</Tag>
              <b>澄禾工坊 · 企业团建</b>
            </div>
            <h2>跟进 4 个客户疑问，查看两轮检索变化</h2>
            <p>在独立演练项目中查看企业建档、客户签认、文稿审核、发布登记和同题复测。</p>
          </div>
          <Action disabled={!ready} className="primary" run={enter}>
            进入运营演练
            <ArrowRight />
          </Action>
        </div>
        {standalone && (
          <div className="showcase-steps">
            {steps.map(({ icon: Icon, title, text }, index) => (
              <section key={title}>
                <Icon size={20} />
                <h3>
                  {index + 1}. {title}
                </h3>
                <p>{text}</p>
              </section>
            ))}
          </div>
        )}
        <small>
          {!ready ? '演练工作台正在连接。' : ''}
          首次进入创建项目，再次进入保留原有进度。全部记录均为模拟，不访问外部平台、不发文、不产生费用。
        </small>
        {standalone && (
          <Alert kind="info">
            进入后先在客户驾驶舱查看前后对比。市场调研可核实竞品证据，批量生产可查看文稿，发布与复测可查看后续日历。后续自动建轮默认暂停。
          </Alert>
        )}
      </Card>
    </>
  )
}
