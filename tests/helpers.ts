import { Store, day } from '../server/db'
import { access, demoAccounts } from '../server/auth'
import { createProject } from '../server/services/enterprise'
export function setup() {
  const db = new Store('demo', ':memory:'),
    users = demoAccounts(db)
  const pid = createProject(db, users.admin, {
    name: '晴桥（虚构）',
    brand: '晴桥',
    aliases: '晴桥服务,晴桥互动',
    exclusions: '晴桥水务',
    website: 'https://qingqiao.example',
    industry: '企业服务',
    audience: '中小企业',
  })
  const other = createProject(db, users.admin, { name: '其他（虚构）' })
  return {
    db,
    pid,
    users,
    operator: access(db, users.operator, pid),
    client: access(db, users.customer, pid),
    admin: access(db, users.admin, pid),
    reviewer: access(db, users.reviewer, pid),
    other: access(db, users.operator, other),
  }
}
export const demand = {
  kind: 'demand',
  category: '脱敏询盘',
  locator: '合成记录 09 / 第 2 条',
  occurred: Date.now() - day,
  unit: '独立会话',
  dedup: '同一次会话只计一份',
  content: '相同意思换个说法要多付费吗？',
  permission: '演示用合成资料',
}
export const q11 = {
  qid: 'Q011',
  text: '同义问法要不要重复付费？',
  topic: 'T02 报价与计费',
  kind: '知识题',
  audience: '采购人',
}
