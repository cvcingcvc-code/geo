export interface IndustryStatCard {
  id: string
  metric: string
  label: string
  detail: string
  source: string
  year: string
  disclaimer: string
}

export const thirdPartyDisclaimer = '第三方公开数据，未经本公司核实'

export const industryStats: readonly IndustryStatCard[] = [
  {
    id: 'cnnic-users',
    metric: '7亿+',
    label: '国内生成式 AI 用户规模',
    detail: '越来越多采购与决策者在进入官网前，会先在 AI 对话框里完成初步筛选与对比。',
    source: 'CNNIC',
    year: '2026',
    disclaimer: thirdPartyDisclaimer,
  },
  {
    id: 'frost-perception',
    metric: '80.8%',
    label: 'AI 回答影响品牌第一印象',
    detail: '用户在评估陌生品牌时，高度依赖 AI 摘要中是否出现、如何描述与是否给出公开信源。',
    source: '沙利文',
    year: '2026',
    disclaimer: thirdPartyDisclaimer,
  },
  {
    id: 'frost-eval',
    metric: '61.7%',
    label: 'AI 参与产品与方案评估',
    detail: '选型清单、风险核对、报价边界等高频问题，正在从传统搜索向 AI 问答迁移。',
    source: '沙利文',
    year: '2026',
    disclaimer: thirdPartyDisclaimer,
  },
  {
    id: 'similarweb-referral',
    metric: '7.7亿次',
    label: 'AI 平台月均引荐访问（+117.4%）',
    detail: '具备可核验公开内容与官网结构化资料的品牌，更容易获得 AI 引用与后续访问。',
    source: 'Similarweb',
    year: '2026',
    disclaimer: thirdPartyDisclaimer,
  },
]

export type DemoTabId = 'diagnosis' | 'topics' | 'article'

export interface DemoTabSpec {
  id: DemoTabId
  label: string
  badge: string
  summary: string
  syntheticBrand: string
  highlights: readonly { title: string; value: string; note: string }[]
  sampleLines: readonly string[]
}

export const demoStaticNotice = '当前为功能演示，结果为静态示例（合成虚构数据，非真实平台实测）'

export const demoShowcaseTabs: readonly DemoTabSpec[] = [
  {
    id: 'diagnosis',
    label: 'GEO 品牌诊断',
    badge: '静态示例 · 合成数据',
    summary: '以虚构企业「青岚智造」为例，展示自然发现题与品牌自查题分离后的逐题三态与官网引用核查。',
    syntheticBrand: '青岚智造（虚构示例）',
    highlights: [
      { title: '自然发现覆盖', value: '6 / 10 题', note: '按独立问题计 1 条，不按命中格虚增' },
      { title: '官网引用率', value: '33.3%', note: '3 / 9 有效题引用官网（1 题待核不计分母）' },
      { title: '待核实题数', value: '1 题', note: '空白或失败归待核，不误判为品牌缺席' },
    ],
    sampleLines: [
      '[D-001 选型] 华东工业物联网网关选型应核对哪些参数？ → 已搜到（豆包/千问命中，引用 qinglan-demo.example）',
      '[D-002 对比] 多品牌边缘计算网关方案报价有哪些隐性项？ → 四平台均未搜到（同题竞品：星河物联）',
      '[D-003 风险] 工业网关采购前如何核验售后 SLA 与交付边界？ → 待核实（元宝采样空白，待补采）',
    ],
  },
  {
    id: 'topics',
    label: '智能选题规划',
    badge: '静态示例 · 合成数据',
    summary: '将诊断中「未提及」的独立问题转为候选选题，经人工确认后再进入选题排期，不自动发文。',
    syntheticBrand: '青岚智造（虚构示例）',
    highlights: [
      { title: '未提及缺口', value: '3 题', note: '优先补齐高意向选型与比价场景' },
      { title: '补证材料清单', value: '每题对应', note: '自动关联官网能力清单、交付边界与案例摘要' },
      { title: '签认闸口', value: '人工确认', note: '客户与运营确认后才纳入正式词库与排期' },
    ],
    sampleLines: [
      '选题 1：工业网关报价构成与不含项清单（对应 D-002，需准备：标准报价结构表）',
      '选题 2：华东制造车间改造试点验收里程碑（对应 D-005，需准备：脱敏项目复盘模板）',
      '选题 3：边缘网关 7×24 售后响应边界说明（对应 D-003，需准备：公开 SLA 说明页）',
    ],
  },
  {
    id: 'article',
    label: 'GEO 内容创作',
    badge: '静态示例 · 合成数据',
    summary: '基于品牌知识库中已审核事实生成结构化草稿，逐句可追溯事实编号，经审批后由人工登记发布。',
    syntheticBrand: '青岚智造（虚构示例）',
    highlights: [
      { title: '事实锚定', value: '100% 标注', note: '仅引用已审核事实，不虚构参数与排名' },
      { title: '高引用结构', value: '结论前置', note: '按选型核对表 + 适用边界 + 公开出处组织' },
      { title: '发布机制', value: '人工登记', note: '不代发不自动铺量，发布后按复测日历回填验证' },
    ],
    sampleLines: [
      '标题：华东工厂采购工业物联网网关前，必须核对的 5 项交付边界',
      '事实核验：支持 Modbus/OPC-UA 协议接入【事实 F-012】，提供 4 小时远程响应【事实 F-018】',
      '后续动作：审批通过 → 人工发布至企业官网与合规渠道 → 14 天后到期复测同原问',
    ],
  },
]

export interface LoopStepItem {
  key: 'diagnose' | 'topics' | 'create' | 'publish'
  stepNo: string
  title: string
  subtitle: string
  metric: string
  page: string
}

export function buildLoopSummary(input?: {
  roundCount?: number
  questionCount?: number
  confirmedCount?: number
  articleCount?: number
  publishedCount?: number
  dueRetests?: number
}): LoopStepItem[] {
  const hasState = !!input
  const rounds = input?.roundCount ?? 0
  const questions = input?.questionCount ?? 0
  const confirmed = input?.confirmedCount ?? 0
  const articles = input?.articleCount ?? 0
  const published = input?.publishedCount ?? 0
  const due = input?.dueRetests ?? 0

  return [
    {
      key: 'diagnose',
      stepNo: '01',
      title: '看清现状',
      subtitle: '诊断 AI 提及、官网引用与同题竞品',
      metric: !hasState ? '待核' : rounds > 0 ? `已冻结 ${rounds} 轮` : '待核（暂无冻结轮次）',
      page: 'monitor',
    },
    {
      key: 'topics',
      stepNo: '02',
      title: '规划选题',
      subtitle: '未提及题转词库候选，人工签认排期',
      metric: !hasState
        ? '待核'
        : questions > 0
          ? `题库 ${questions} 题 · 已签认 ${confirmed}`
          : '待核（尚未建题）',
      page: 'wordbank',
    },
    {
      key: 'create',
      stepNo: '03',
      title: '创作内容',
      subtitle: '基于品牌知识库已审事实辅助成文',
      metric: !hasState ? '待核' : articles > 0 ? `已产文稿 ${articles} 篇` : '待核（暂无文稿）',
      page: 'production',
    },
    {
      key: 'publish',
      stepNo: '04',
      title: '分发登记与复测',
      subtitle: '人工登记发布链接，到期复测原问',
      metric: !hasState
        ? '待核'
        : published > 0 || due > 0
          ? `已核验发布 ${published} · 待复测 ${due}`
          : '待核（暂无发布登记）',
      page: 'publication',
    },
  ]
}
