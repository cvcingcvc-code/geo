import { z } from 'zod'
import { categories, materialKinds, normalized } from '../../shared/questions'
import { required, date } from '../../shared/project'
import { type Ctx, operations, review } from '../auth'
import { uid, sha, ensure } from '../db'
import { project } from './enterprise'
export type Material = {
  id: string
  kind: keyof typeof materialKinds
  category: string
  locator: string
  occurred: number
  created: number
  unit: string
  dedup: string
  content: string
  permission: string
  author: string
}
export type Fact = {
  id: string
  material: string
  label: string
  content: string
  version: number
  expires: number
  publishable: number
  reviewer: string | null
  reviewed: number | null
  created: number
  author: string
}
const materialSchema = z.object({
  kind: z.enum(['demand', 'supply', 'observation', 'hypothesis']),
  category: required(),
  locator: required(1000),
  occurred: date,
  unit: required(),
  dedup: required(500),
  content: required(6000),
  permission: required(500),
})
export function materials({ db, pid }: Ctx) {
  return db.all<Material>(
    'SELECT id,kind,category,locator,occurred,created,unit,dedup,content,permission,author FROM materials WHERE pid=? ORDER BY created DESC,rowid DESC',
    pid,
  )
}
export function facts({ db, pid }: Ctx) {
  return db.all<Fact>('SELECT * FROM facts WHERE pid=? ORDER BY created DESC,rowid DESC', pid)
}
export function material(ctx: Ctx, body: unknown) {
  operations(ctx)
  const m = materialSchema.parse(body),
    { db, pid, user } = ctx
  ensure(categories[m.kind].includes(m.category), '资料类别与来源不匹配')
  ensure(m.occurred <= Date.now(), '资料时间不能在未来')
  ensure(
    !/(?:1[3-9]\d{9}|[\w.-]+@[\w.-]+\.\w+|Bearer\s+\S+|(?:api[_-]?key|access_token|sessionid)=\S+)/i.test(
      m.content + ' ' + m.locator,
    ),
    '请先脱敏，移除电话、邮箱、令牌或会话信息',
  )
  ensure(
    m.kind !== 'observation' ||
      (/^[a-z0-9_-]{8,40}$/i.test(m.content) &&
        db.get('SELECT 1 FROM cells WHERE pid=? AND id=?', pid, m.content)),
    'AI 观测仅可填写本项目的计划格编号，请勿粘贴原答',
  )
  const id = uid('m'),
    key = sha(normalized(m.content))
  ensure(normalized(m.content), '资料内容不能为空')
  const old = db.get<{ id: string }>(
    'SELECT id FROM materials WHERE pid=? AND kind=? AND fingerprint=?',
    pid,
    m.kind,
    key,
  )
  if (old) return old.id
  db.run(
    'INSERT INTO materials VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    pid,
    m.kind,
    m.category,
    m.locator,
    m.occurred,
    Date.now(),
    m.unit,
    m.dedup,
    m.content,
    m.permission,
    key,
    user.id,
  )
  return id
}
export function importConsultations(ctx: Ctx, body: unknown) {
  const { content, ...meta } = materialSchema.extend({ content: required(50000) }).parse(body)
  ensure(meta.kind === 'demand' && meta.category === '脱敏询盘', '仅可导入脱敏询盘')
  const lines = content.split(/\r?\n/).filter((s) => s.trim())
  ensure(lines.length && lines.length <= 200, '每次限 1 至 200 条')
  let id = ''
  lines.forEach((line, i) => {
    id = material(ctx, { ...meta, content: line, locator: meta.locator + ' · 行 ' + (i + 1) })
  })
  return id
}
export function saveFact(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { label, material, content, publishable, expires } = z
    .object({
      label: required(100),
      material: required(),
      content: required(2000),
      publishable: z.boolean(),
      expires: date,
    })
    .parse(body)
  const { db, pid, user } = ctx
  ensure(expires > Date.now(), '请使用有效的企业资料')
  ensure(
    db.get("SELECT 1 FROM materials WHERE pid=? AND id=? AND kind='supply'", pid, material),
    '需要本企业可核查的供给资料',
  )
  const n = db.count('SELECT count(*) n FROM facts WHERE pid=? AND label=?', pid, label)
  const id = uid('f')
  db.run(
    'INSERT INTO facts VALUES (?,?,?,?,?,?,?,?,NULL,NULL,?,?)',
    id,
    pid,
    material,
    label,
    content,
    n + 1,
    expires,
    Number(publishable),
    Date.now(),
    user.id,
  )
  return id
}
export function approveFact(ctx: Ctx, body: unknown) {
  review(ctx)
  const { id } = z.object({ id: required() }).parse(body)
  const { db, pid, user } = ctx
  ensure(
    db.run(
      'UPDATE facts SET reviewer=?,reviewed=? WHERE id=? AND pid=? AND author<>? AND expires>? AND reviewer IS NULL',
      user.id,
      Date.now(),
      id,
      pid,
      user.id,
      Date.now(),
    ).changes,
    '需要另一位审核人核对未过期的事实',
  )
  return id
}
export function validFacts(ctx: Ctx) {
  const all = facts(ctx)
  return all.filter(
    (f) =>
      f.reviewer &&
      f.expires > Date.now() &&
      f.publishable &&
      !all.some((x) => x.label === f.label && x.version > f.version),
  )
}
export function researchReport(ctx: Ctx) {
  const p = project(ctx),
    all = materials(ctx)
  const filter = (kind: Material['kind']) => all.filter((m) => m.kind === kind)
  const demands = filter('demand'),
    topics = {
      报价与预算: /价格|付费|计价|成本|收费|预算|报价|多少钱/,
      采购与比较: /采购|选择|怎么选|哪[家些]|供应商|对比/,
      交付与验收: /合同|验收|交付|效果|复测/,
      使用与场景: /场景|如何|怎么用|怎么办|步骤|处理/,
    }
  const groups = Object.entries(topics)
    .map(([name, re]) => ({ name, refs: demands.filter((m) => re.test(m.content)).map((m) => m.id) }))
    .filter((g) => g.refs.length)
  const gaps = [
    !p.industry && '补录行业',
    !p.audience && '补录客群',
    !demands.length && '缺可核验的需求证据',
    !filter('supply').length && '缺产品或公开页面',
    !validFacts(ctx).length && '缺审核通过且可公开的企业事实',
  ].filter(Boolean)
  return {
    groups,
    gaps,
    demand: demands.length,
    supply: filter('supply').length,
    competitors: filter('supply').filter((m) => m.category === '同行页面'),
    hypotheses: filter('hypothesis'),
    observations: filter('observation').length,
  }
}
