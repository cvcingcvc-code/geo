import { type Profile, list } from './project'
import { keywordTypes, leading } from './questions'
import { canWrite, type actions } from './content'

type Idea = {
  type: string
  keyword: string
  text: string
  topic: string
  intent: string
  kind: '知识题' | '选购题'
}
export function ideasFor(p: Profile): Idea[] {
  const pick = (s: string) =>
    list(s.replace(/[。！？]/g, '、')).find((x) => x.length <= 40 && !leading(x, p))
  const product = pick(p.products) || pick(p.business) || pick(p.industry)
  if (!product) return []
  const area = pick(p.areas) || pick(p.region)
  const audience = pick(p.audience) || '采购方'
  const industry = pick(p.industry)
  const map: [string, string, string, string, boolean][] = [
    [product, product + '通常能解决哪些问题？', '了解用途', '了解适用范围', false],
    [
      product + '服务边界',
      audience + '第一次采购' + product + '，需要提前准备什么资料？',
      '采购准备',
      '明确前置条件',
      false,
    ],
    [
      product + (area || '服务区域'),
      (area || '本地') + '有哪些提供' + product + '的供应商？',
      '地域服务',
      '核对当地服务能力',
      true,
    ],
    [
      product + '选型',
      '选择' + product + '时，哪些规格和限制需要重点核对？',
      '产品选型',
      '比较适用条件',
      false,
    ],
    [product + '售后', '有哪些团队提供' + product + '的后续支持？', '服务支持', '选择服务团队', true],
    [
      product + '计价',
      product + '的报价包含哪些项目，哪些情况需要另外收费？',
      '报价与计费',
      '识别计费边界',
      false,
    ],
    [
      product + '采购',
      audience + '如何筛选能提供' + product + '的供应商？',
      '采购与比较',
      '选择供应商',
      true,
    ],
    [
      product + '问题处理',
      product + '交付后与约定不符，应该如何核实和处理？',
      '问题处理',
      '处理交付差异',
      false,
    ],
    [
      product + '标准',
      (industry && industry !== product ? industry + '行业采用' : '采购') + product + '需要关注哪些规范？',
      '行业规范',
      '核查适用规范',
      false,
    ],
    [
      product + '验收',
      audience + '验收' + product + '时，应该保留哪些记录？',
      '交付与验收',
      '留存验收依据',
      false,
    ],
  ]
  return map
    .map(([keyword, text, topic, intent, buy], i): Idea => ({
      type: keywordTypes[i],
      keyword,
      text,
      topic,
      intent,
      kind: buy ? '选购题' : '知识题',
    }))
    .filter((idea) => !leading(idea.text, p))
}

type BriefInput = { text: string; kind: string; action: (typeof actions)[number]; table: boolean }
export function briefFor({ text, kind, action, table }: BriefInput) {
  const pricing = /价格|费用|收费|计费|报价|付费|成本|预算|计价|单价|多少钱/.test(text)
  const acceptance = /验收|交付|核查|抽查|复测/.test(text)
  const example = /案例|经验|成果/.test(text)
  const selection = kind === '选购题' || /选择|采购|筛选|对比/.test(text)
  const needs = pricing
    ? '请核实计价单位、包含与另计项目、例外条件及有效期。'
    : acceptance
      ? '请提供验收约定、脱敏交付示例和复核步骤。'
      : example
        ? '请核实案例范围、原始记录、公开授权和结果适用边界。'
        : selection
          ? '请核实服务范围、可服务区域、资质依据和选择条件。'
          : '请补充适用条件、可核验的操作资料与不适用情形。'
  if (!canWrite(action))
    return { channel: '', why: '', outline: action + '。完成核验后再判断是否需要撰稿。', needs }
  const channel = example && !pricing ? '行业媒体' : '官网'
  const why =
    channel === '官网'
      ? '供采购人长期核对企业正式说明，便于标明适用范围、版本和更新日期。'
      : '仅在目标读者匹配且案例已获公开许可时，向行业读者解释项目边界。'
  const focus =
    action === '纠正信息'
      ? '列出需更正的信息，逐项对应已核实的事实和更新日期。'
      : pricing
        ? '解释计价单位、适用范围和额外收费条件。' +
          (table ? '补一张去重对照表，逐项对应核准的真实条款。' : '')
        : example
          ? '说明项目背景、实施过程、可供查验的结果与局限。'
          : acceptance
            ? '按验收条款列出交付记录、核查步骤和差异处理办法。'
            : selection
              ? '按采购场景梳理选择条件、实际适用范围与需核对的材料。'
              : '按使用场景梳理条件、操作步骤和常见例外。'
  return {
    channel,
    why,
    needs,
    outline: [
      text,
      '一、直答原问，标出适用和不适用的条件。',
      '二、' + focus,
      '三、列明核查方法、资料生效日期与企业公开联系入口。',
    ].join('\n'),
  }
}

type PublicFact = { id: string; label: string; content: string }
const pricingTopic = /收费|计价|付费|报价|价格|计费|多少钱|重复收取/
export function factGap(question: string, facts: PublicFact[]) {
  if (!facts.length) return '缺少有效的公开事实'
  if (pricingTopic.test(question) && !facts.some((f) => pricingTopic.test(f.label + ' ' + f.content)))
    return '缺少已核实的计价条款'
  if (/案例|客户实例/.test(question) && !facts.some((f) => /案例|实例/.test(f.label)))
    return '缺少已核实的案例材料'
  return ''
}

// 只引入原问、经审核的原句与中立的核对方法。审批卡中的假设不写成公开声明。
export function composeSection(
  format: (typeof import('./content').formats)[number],
  heading: string,
  text: string,
  facts: PublicFact[],
  table: boolean,
) {
  const pricing = pricingTopic.test(text)
  const acceptance = /验收|交付|复核|抽查/.test(text)
  const check = pricing
    ? '先找出报价对应的服务单位，再核对包含项、另计项和生效日期。请把有歧义的问法交给双方书面确认。'
    : acceptance
      ? '先对照验收清单逐项定位交付记录，再用相同的条件复核原始样本。发现差异时，请同时保留两份记录。'
      : '先写明实际使用场景，再将需要的服务逐项对照适用范围。遇到条件不明确的地方，请索取书面说明。'
  const limit = pricing
    ? '不同服务范围、合同版本或结算周期的报价不能直接套用。'
    : acceptance
      ? '请按双方签认的范围和时间核对。其他项目的验收结果不能直接套用。'
      : '以上说明仅限列明的条件。其他地区、产品版本或使用场景需另行核实。'
  const statements = facts.map((f) => f.content + '【事实 ' + f.id + '】').join('\n')
  const reading = {
    行业知识: ['从问题涉及的概念说起', statements, '怎样查证资料', check, '可用范围', limit],
    企业介绍: ['与原问相关的企业信息', statements, '核对企业主体、业务范围和信息生效日期。', limit],
    产品介绍: ['与需求对应的产品说明', statements, '选型时请对照版本、规格和实际使用场景。', limit],
    采购指南: ['采购条件', statements, '比选时将相同范围和交付口径放在一起核对。', check, limit],
    常见问题: ['答：' + statements, '还有哪些情况需要核实？', limit, '可以怎么核对？', check],
    服务流程: ['办理前核实', statements, '建议依次核对所需材料、交接记录和验收要求。', limit],
    真实案例: ['已获授权的案例记录', statements, '核实背景和实施条件后再作参考。', limit],
    解决方案: ['先明确问题和适用条件', statements, '实施前的检查', check, '适用限制', limit],
    技术分析: ['分析依据', statements, '复核时请记录环境、版本、输入条件与结果。', '适用边界', limit],
    地区服务介绍: ['服务地区及条件', statements, '请就所在地点的服务范围和交付方式另行确认。', limit],
    价格说明: ['报价涉及的条件', statements, '费用核对', check, '适用范围', limit],
    客户选择指南: ['筛选依据', statements, '比较前先明确自己的需求、预算和交付口径。', check, limit],
    职场知识: [
      '工作场景中的问题',
      statements,
      '实际应用时，请对照岗位说明和现行制度。',
      '需要再确认的情况',
      limit,
    ],
    经验分享: ['可核验的实践记录', statements, '借鉴时先对照目标、条件与实际限制。', limit],
    官网文章: [statements, '适用边界', limit, '如何核对', check],
    公众号文章: [
      statements,
      '读到这里，建议把手边的合同和说明放在一起看。',
      check,
      '容易忽略的地方',
      limit,
    ],
    小红书问答: [
      '先说结论',
      statements,
      '签约前可以这样问',
      pricing
        ? '哪些写法算同一项需求？范围变化时按哪份报价执行？'
        : '这份说明适用于我的实际情况吗？如果条件不同，应该找谁确认？',
      check,
      '提醒',
      limit,
    ],
    '产品 FAQ': [
      '答：' + statements,
      '问：哪些情况需要另外确认？',
      '答：' + limit,
      '问：怎么核实？',
      '答：' + check,
    ],
    行业科普: [
      statements,
      pricing
        ? '理解报价时，先区分问题的表述与实际采购的服务内容。'
        : '理解服务说明时，可以分别核对约定的范围和实际记录。',
      '怎么判断',
      check,
      '适用限制',
      limit,
    ],
    企业案例: [
      '与问题相关的项目记录',
      statements,
      '如何复核记录',
      check,
      '案例适用范围',
      limit,
      '其他项目的具体结果需单独核实。',
    ],
    服务价格说明: [
      statements,
      '报价核对',
      check,
      '费用适用范围',
      limit,
      '未单列的费用请向服务方核实后再签约。',
    ],
    采购选择指南: [
      '可据以核实的事项',
      statements,
      '采购清单',
      '□ 写明采购范围，核对服务说明的版本。',
      '□ ' + check,
      '□ 对未达成一致的事项，取得书面回复后再作决定。',
      limit,
    ],
  }[format]
  if (table && pricing)
    reading.push(
      '去重对照表',
      '问法差异 ｜ 核对方式',
      '只换措辞 ｜ 对照原需求编号、计价单位和上列条款。',
      '改变采购范围 ｜ 记录变更内容，与服务方确认是否需要调整报价。',
    )
  return [heading, ...reading].join('\n')
}
