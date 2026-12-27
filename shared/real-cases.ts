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
  '公开搜索引擎收录的页面仅供选题和核对事实。四平台是否提及品牌、是否引用这些页面，需以逐题采样记录为准。'

export const realIndustryCases: readonly RealIndustryCase[] = [
  {
    id: 'changning-tutoring',
    category: '教育托管（长宁实测）',
    query: '上海长宁区哪家教育托管班好？',
    region: '上海长宁区',
    industryKey: 'training',
    sampleBrand: '上海长宁泰尼汉托育有限公司',
    unrankedInsight: '核对备案主体、机构地址和招生年龄。托育、午晚托与暑托的服务对象不同，应分别提问。',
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
    unrankedInsight: '同一户型的报价包含哪些施工项目？用公开报价单、验收标准和增项规则核对回答。',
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
    unrankedInsight: '核对集采后的价格构成、医生执业信息和分院地址，特别标记过期的价格或地址。',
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
    unrankedInsight: '核对代理记账许可、记账和报税服务范围，并检查年报等项目是否另行收费。',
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
