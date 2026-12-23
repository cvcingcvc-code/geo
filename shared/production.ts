export const batchSources = {
  opportunities: '本轮未覆盖与待核实问题',
  decisions: '已保存的发文决策',
  candidates: '候选问题排期',
  career: '博百家职场 · 30 天选题',
}
export const retestLabels = {
  scheduled: '已启用自动建轮',
  paused: '已暂停',
  started: '已建轮',
  blocked: '需处理',
  completed: '已关联复测',
}
export const publicationIntervals = [1, 3, 7, 14, 30]
export type BatchSource = keyof typeof batchSources
export type ScheduleState = keyof typeof retestLabels
export type ProductionPlan = {
  originItem?: string
  text: string
  keyword: string
  intent: string
  topic: string
  score: number
  observation: string
  assumption: string
  unknown: string
  page: string
  needed: string[]
  next: string
}
export const channelNotes: Record<string, string> = {
  官网: '在企业官网补齐长期可访问的正文、更新日期、产品范围与联系入口。',
  公众号: '按段落编辑成图文，核对原文链接与公开阅读权限。',
  小红书: '用短段落回答原问，保留适用边界并按平台要求说明商业关系。',
  行业媒体: '注明企业来源和适用边界，投稿前核实转载及署名许可。',
  百度百家号: '按标题、导语与小节整理，检查首图许可和企业主体，发布后回填公开文章网址。',
  知乎: '先核对真实提问，再按回答格式说明信息来源与利益关系。',
  微信公众号: '按段落编辑成图文，核对原文链接与公开阅读权限。',
  搜狐号: '保留来源和署名，按段落排版并核对外链规则。',
  网易号: '核对稿件主体、转载授权与正文可访问性。',
  今日头条: '按段落组织导语和正文，检查首图使用许可，避免夸张标题。',
  CSDN: '导出 Markdown，技术步骤需列明适用版本和验证方法。',
  行业垂直网站: '核对网站投稿要求、署名许可及长期公开访问方式。',
}
