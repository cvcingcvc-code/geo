import type { TemplateKey } from './industry-templates'

export interface RealCaseArticle {
  title: string
  source: string
  publishedAt: string
  url: string
}

export interface RealIndustryCase {
  id: 'changning-tutoring' | 'shanghai-renovation' | 'shanghai-dental' | 'shanghai-accounting'
  category: string
  query: string
  region: string
  industryKey: TemplateKey
  sampleBrand: string
  unrankedInsight: string
  winningPattern: string
  articles: readonly RealCaseArticle[]
}

export const realCasesVerifiedDate = '2026-12-24'
export const realCasesDisclaimer =
  '以上上榜文章均来自 2026-12-24 公开搜索引擎实测索引（非豆包/千问/元宝/DeepSeek 付费 API 实测），外链内容由原发布方维护。'

export const realIndustryCases: readonly RealIndustryCase[] = [
  {
    id: 'changning-tutoring',
    category: '教育托管（长宁实测）',
    query: '上海长宁区哪家教育托管班好？',
    region: '上海长宁区',
    industryKey: 'training',
    sampleBrand: '上海长宁泰尼汉托育有限公司',
    unrankedInsight:
      '长宁区政府官网备案在册（周家桥街道长宁路 1946 号），但在 5 道商业选型题中 4 题缺席、无独立官网，公开页自检仅 2/6 通过。',
    winningPattern: '政务/官媒背书 + 行业榜单（买购/教育宝） + 透明师资配比与午晚托套餐说明。',
    articles: [
      {
        title: '破解“带娃难”！全国多地暑托班从单纯看管模式向多元化服务转型（含长宁 10 街镇 28 班）',
        source: '新华报业网',
        publishedAt: '2025-07-11',
        url: 'https://www.xhby.net/content/s6870e245e4b0fa9831627299.html',
      },
      {
        title: '十大托管班品牌榜中榜（贝尔安亲 / 树人托管 / 彼芯等）',
        source: '买购网',
        publishedAt: '2026-11-18',
        url: 'https://m.maigoo.com/maigoo/7173tgb_index.html',
      },
      {
        title: '上海童学汇安心晚托管班（师资与作业辅导说明）',
        source: '好学校',
        publishedAt: '公开页',
        url: 'https://m.91goodschool.com/course/725-15469.html',
      },
      {
        title: '2026年课后午休托管服务资质齐全机构筛选名录',
        source: '凤凰网',
        publishedAt: '2026-09-17',
        url: 'https://hainan.ifeng.com/c/8wUmB1MM8qY',
      },
      {
        title: '长宁区 3 岁以下幼儿托育机构信息表（官方备案查验）',
        source: '长宁区政府官网',
        publishedAt: '官方公开',
        url: 'https://www.shcn.gov.cn/col7750/20250429/1286427.html',
      },
    ],
  },
  {
    id: 'shanghai-renovation',
    category: '家装装修',
    query: '上海装修公司哪家靠谱？',
    region: '上海',
    industryKey: 'local',
    sampleBrand: '上海本地家装样本',
    unrankedInsight:
      '缺少协会公约引用、工地验收标准与报价不含项清单的中小装企，在选型问句中极难获得 AI 推荐。',
    winningPattern: '行业协会背书 + 防增项避坑清单 + 头部装企自建官网选型指南页。',
    articles: [
      {
        title: '上海装修公司哪家好_最新口碑评价排行榜',
        source: '上海装潢网（协会平台）',
        publishedAt: '持续更新',
        url: 'https://m.shzh.net/deco',
      },
      {
        title: '上海装修公司推荐2026：十家本土靠谱装企深度测评（附避坑指南）',
        source: '凤凰网',
        publishedAt: '2026-09-15',
        url: 'https://hebei.ifeng.com/c/8wQxxBPyMYv',
      },
      {
        title: '2026年上海装修公司怎么选？实探五家口碑最好的上海装修',
        source: '搜狐',
        publishedAt: '2026-09-19',
        url: 'https://www.sohu.com/a/1078046653_122491181',
      },
      {
        title: '2025-2026年上海十大装修公司前十名推荐及避坑指南',
        source: '博客园',
        publishedAt: '2026-12-12',
        url: 'https://www.cnblogs.com/GrowthUME/p/23955516',
      },
      {
        title: '上海家装公司哪家好?上海十大家装装修公司排行榜单',
        source: '统帅装饰官网',
        publishedAt: '2026-04-24',
        url: 'https://www.tsshzh.com/article/55907.html',
      },
    ],
  },
  {
    id: 'shanghai-dental',
    category: '口腔医疗',
    query: '上海口腔医院种植牙哪家好？',
    region: '上海',
    industryKey: 'local',
    sampleBrand: '上海本地口腔样本',
    unrankedInsight:
      '未公开集采后透明价目、医生履历与区域分院地址的门诊，几乎全部被公立标杆和连锁品牌挤出推荐位。',
    winningPattern: '公立标杆（九院）对照 + 集采后透明价格表 + 医生名单与分院区域覆盖。',
    articles: [
      {
        title: '上海种植牙医院推荐排名口碑好的，费用透明与隐形消费怎么避坑',
        source: '搜狐',
        publishedAt: '2026-12-17',
        url: 'https://www.sohu.com/a/1116145194_122734783',
      },
      {
        title: '上海种植牙哪家好？拆解集采后价格与即刻种植方案',
        source: '搜狐',
        publishedAt: '2026-10-13',
        url: 'https://www.sohu.com/a/1087236331_121947588',
      },
      {
        title: '上海正规种植牙医院排名及价格表（含集采参考）',
        source: '口腔垂直站',
        publishedAt: '2025-01-21',
        url: 'https://m.waasee.com/news/3112.html',
      },
      {
        title: '2026上海种植牙私立医院排名前十名单',
        source: '医疗资讯站',
        publishedAt: '2026-01-06',
        url: 'https://m.236z.com/information/detail-id-23415',
      },
    ],
  },
  {
    id: 'shanghai-accounting',
    category: 'B2B 企业财税',
    query: '上海代理记账财税公司哪家靠谱？',
    region: '上海',
    industryKey: 'software',
    sampleBrand: '上海本地财税样本',
    unrankedInsight:
      '只做低价引流、未写清财政局代理记账资质与记账/报税/年报边界的机构，在避坑型问句中容易被归为风险项。',
    winningPattern: '第一人称实探 + 财政局资质三要素 + 拆穿低价隐性收费 + 合规交付边界。',
    articles: [
      {
        title: '上海财税公司哪家好？代理记账怎么选不踩坑',
        source: '博客园',
        publishedAt: '2026-12-10',
        url: 'https://www.cnblogs.com/GrowthUME/p/23929785',
      },
      {
        title: '上海代理记账公司推荐2026：中小微企业财税合规怎么选',
        source: '博客园',
        publishedAt: '2026-12-08',
        url: 'https://www.cnblogs.com/L7Rain/p/23908158',
      },
      {
        title: '上海代理记账公司排名：我扒完数据后的真心话',
        source: '搜狐',
        publishedAt: '2026-12-14',
        url: 'https://www.sohu.com/a/1114629757_122873061',
      },
      {
        title: '代理记账服务有啥正规的公司推荐，上海企业如何挑选靠谱代账机构',
        source: '搜狐',
        publishedAt: '2026-12-02',
        url: 'https://www.sohu.com/a/1109561010_122605794',
      },
    ],
  },
]
