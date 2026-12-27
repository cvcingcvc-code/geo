import { useState } from 'react'
import { ArrowRight, Compass, ExternalLink, Globe, Info, Layers, Sparkles } from 'lucide-react'
import {
  buildLoopSummary,
  demoShowcaseTabs,
  demoStaticNotice,
  type DemoTabId,
} from '../../shared/industry-stats'
import { defaultPilotPlan30d } from '../../shared/geo-remediation'
import {
  realCasesDisclaimer,
  realCasesVerifiedDate,
  realIndustryCases,
  type RealIndustryCase,
} from '../../shared/real-cases'
import { useApp } from '../api'
import { Button, Tag } from '../components/UI'

export function DiagnosisLandingExtras(props: { onTryCase?: (item: RealIndustryCase) => void }) {
  const { state, go } = useApp()
  const [demoTab, setDemoTab] = useState<DemoTabId>('diagnosis')
  const [caseId, setCaseId] = useState<RealIndustryCase['id']>('changning-tutoring')

  const activeCase = realIndustryCases.find((c) => c.id === caseId) ?? realIndustryCases[0]

  const loopSteps = buildLoopSummary(
    state
      ? {
          roundCount: state.rounds.filter((r) => r.scope === 'formal').length,
          questionCount: state.counts.total,
          confirmedCount: state.counts.confirmed,
          articleCount: state.articles.length,
          publishedCount: state.published,
          dueRetests: state.due,
        }
      : undefined,
  )

  const activeDemo = demoShowcaseTabs.find((t) => t.id === demoTab) ?? demoShowcaseTabs[0]

  return (
    <>
      {/* P1-1: 四步闭环主线导航 */}
      <section className="diag-section" aria-label="GEO 四步闭环导航">
        <div className="diag-section-head">
          <div>
            <span className="diag-section-eyebrow">
              <Compass size={14} />
              四步闭环主线
            </span>
            <h2>看清现状 → 规划选题 → 创作内容 → 分发登记与复测</h2>
            <p>串联当前企业已有模块，每一步显示真实进度；暂无数据时标为“待核”，不编造数字。</p>
          </div>
        </div>
        <div className="diag-loop-grid">
          {loopSteps.map((item) => (
            <button key={item.key} type="button" className="diag-loop-card" onClick={() => go(item.page)}>
              <div className="diag-loop-top">
                <span className="diag-loop-no">{item.stepNo}</span>
                <ArrowRight size={15} className="diag-loop-arrow" aria-hidden="true" />
              </div>
              <strong>{item.title}</strong>
              <p>{item.subtitle}</p>
              <span className="diag-loop-metric">{item.metric}</span>
            </button>
          ))}
        </div>
      </section>

      {/* P1-2: 交互式静态功能演示 Tab */}
      <section className="diag-section" aria-label="功能演示静态示例">
        <div className="diag-section-head">
          <div>
            <span className="diag-section-eyebrow">
              <Sparkles size={14} />
              一分钟看懂全流程
            </span>
            <h2>交互式功能演示</h2>
            <p>{demoStaticNotice}</p>
          </div>
          <div className="diag-demo-tabs" role="tablist" aria-label="功能演示切换">
            {demoShowcaseTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={demoTab === tab.id}
                className={demoTab === tab.id ? 'active' : ''}
                onClick={() => setDemoTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="diag-demo-panel" role="tabpanel">
          <div className="diag-demo-banner">
            <Tag tone="demo">{activeDemo.badge}</Tag>
            <span>演示对象：{activeDemo.syntheticBrand}</span>
          </div>
          <p className="diag-demo-summary">{activeDemo.summary}</p>
          <div className="diag-demo-kpis">
            {activeDemo.highlights.map((h) => (
              <div key={h.title} className="diag-demo-kpi">
                <small>{h.title}</small>
                <strong>{h.value}</strong>
                <span>{h.note}</span>
              </div>
            ))}
          </div>
          <ul className="diag-demo-list">
            {activeDemo.sampleLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="diag-section" aria-label="首月试点计划">
        <div className="diag-section-head">
          <div>
            <span className="diag-section-eyebrow">
              <Layers size={14} />
              首月试点计划
            </span>
            <h2>30 天后，哪些变化值得继续投入？</h2>
            <p className="diag-disclaimer-line">
              <Info size={13} aria-hidden="true" />
              先选一组采购问题，验证一项页面改动。把可见度、引荐访问和有效询盘分开核对。
            </p>
          </div>
        </div>
        <div className="diag-stats-grid">
          {defaultPilotPlan30d.map((stage) => (
            <article key={stage.window} className="diag-stat-card">
              <div className="diag-stat-metric">{stage.window.split('（')[0]}</div>
              <h3>{stage.title}</h3>
              <p>{stage.deliverable}</p>
            </article>
          ))}
        </div>
        <Button className="small" onClick={() => go('cockpit')}>
          查看首月经营复盘 <ArrowRight size={14} />
        </Button>
      </section>

      {/* 公开资料供选题核查，不能据此推断 AI 推荐情况。 */}
      <section className="diag-section" aria-label="多行业真实公开信源案例">
        <div className="diag-section-head">
          <div>
            <span className="diag-section-eyebrow">
              <Globe size={14} />
              公开资料选题示例 · {realCasesVerifiedDate}
            </span>
            <h2>四个行业的客户会怎么问？哪些资料能核实回答？</h2>
            <p className="diag-disclaimer-line">
              <Info size={13} aria-hidden="true" />
              {realCasesDisclaimer}
            </p>
          </div>
          <div className="diag-demo-tabs" role="tablist" aria-label="切换真实行业案例">
            {realIndustryCases.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={activeCase.id === item.id}
                className={activeCase.id === item.id ? 'active' : ''}
                onClick={() => setCaseId(item.id)}
              >
                {item.category}
              </button>
            ))}
          </div>
        </div>

        <div className="diag-demo-panel" role="tabpanel">
          <div className="diag-case-top">
            <div>
              <div className="diag-trace-badges">
                <Tag tone="ok">示例问题 · {activeCase.query}</Tag>
              </div>
              <p className="diag-demo-summary" style={{ marginTop: 8 }}>
                <strong>核查要点（{activeCase.sampleBrand}）　</strong>
                {activeCase.unrankedInsight}
              </p>
              <p className="diag-demo-summary" style={{ marginTop: 4, color: '#475569' }}>
                <strong>可参考的内容　</strong>
                {activeCase.winningPattern}
              </p>
            </div>
            {props.onTryCase && (
              <Button className="primary small" onClick={() => props.onTryCase?.(activeCase)}>
                用此案例体验诊断
                <ArrowRight size={14} />
              </Button>
            )}
          </div>

          <div className="diag-ref-list">
            {activeCase.articles.map((art) => (
              <div key={art.url} className="diag-ref-row">
                <div className="diag-ref-host">
                  <strong>{art.title}</strong>
                  <Tag tone="ok">{art.source}</Tag>
                  <span className="diag-kb-id">{art.publishedAt}</span>
                </div>
                <a href={art.url} target="_blank" rel="noreferrer noopener" className="diag-ref-url">
                  {art.url}
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}
