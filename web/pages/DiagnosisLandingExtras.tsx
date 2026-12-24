import { useState } from 'react'
import { ArrowRight, Compass, ExternalLink, Globe, Info, Layers, Sparkles } from 'lucide-react'
import {
  buildLoopSummary,
  demoShowcaseTabs,
  demoStaticNotice,
  industryStats,
  thirdPartyDisclaimer,
  type DemoTabId,
} from '../../shared/industry-stats'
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
          roundCount: state.rounds.length,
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

      {/* P1-3: 带出处的行业趋势数据卡 */}
      <section className="diag-section" aria-label="行业趋势与公开数据参考">
        <div className="diag-section-head">
          <div>
            <span className="diag-section-eyebrow">
              <Layers size={14} />
              为什么现在开始布局 GEO
            </span>
            <h2>搜索习惯正在向 AI 问答迁移</h2>
            <p className="diag-disclaimer-line">
              <Info size={13} aria-hidden="true" />
              以下均为外部公开报告引用数据（{thirdPartyDisclaimer}），对外使用前请自行核验原报告。
            </p>
          </div>
        </div>
        <div className="diag-stats-grid">
          {industryStats.map((card) => (
            <article key={card.id} className="diag-stat-card">
              <div className="diag-stat-metric">{card.metric}</div>
              <h3>{card.label}</h3>
              <p>{card.detail}</p>
              <div className="diag-stat-source">
                <span>
                  来源：{card.source}（{card.year}）
                </span>
                <span className="diag-stat-unverified">{card.disclaimer}</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 真实公开数据多行业案例（带可点击上榜原文链接 + 一键带入诊断） */}
      <section className="diag-section" aria-label="多行业真实公开信源案例">
        <div className="diag-section-head">
          <div>
            <span className="diag-section-eyebrow">
              <Globe size={14} />
              多行业真实上榜信源案例（{realCasesVerifiedDate} 公开实测）
            </span>
            <h2>除餐饮外 4 大高频行业：为什么有的机构上榜、有的隐身？</h2>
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
                <Tag tone="ok">实测原问：{activeCase.query}</Tag>
                <Tag tone="warn">核验日期：{realCasesVerifiedDate}</Tag>
              </div>
              <p className="diag-demo-summary" style={{ marginTop: 8 }}>
                <strong>未上榜/缺口诊断（{activeCase.sampleBrand}）：</strong>
                {activeCase.unrankedInsight}
              </p>
              <p className="diag-demo-summary" style={{ marginTop: 4, color: '#475569' }}>
                <strong>上榜内容共性骨架：</strong>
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
