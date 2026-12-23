export const agents = {
  A: '企业信息整理',
  B: '市场调研',
  C: '词条生成与去重',
  D: '多平台检测',
  E: '检测结果分析',
  F: '内容规划与生成',
  G: '内容事实审核',
  H: '复测与交付报告',
}
export type Agent = keyof typeof agents
export const statuses = {
  waiting: '排队中',
  paused: '已暂停',
  running: '执行中',
  done: '已完成',
  failed: '失败',
  uncertain: '待核账',
  reconciled: '已核账 · 未重发',
  cancelled: '已取消',
}
export type JobStatus = keyof typeof statuses
export const jobTypes = {
  local: '本地规则',
  detection: '官方 API',
  research: '授权网页',
  generation: '模型辅助',
}
export type JobType = keyof typeof jobTypes
