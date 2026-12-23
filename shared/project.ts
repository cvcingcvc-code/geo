import { z } from 'zod'
export const roles = { admin: '管理员', operator: '运营', reviewer: '审核人', customer: '客户' }
export type Role = keyof typeof roles
export const field = (max = 200) => z.string().trim().max(max).default('')
export const required = (max = 200) => z.string().trim().min(1, '请填写必填项').max(max)
export const date = z.number().int().positive().max(8640000000000000)
export const safeURL = z.url({ protocol: /^https?$/ }).refine((x) => {
  if (!URL.canParse(x)) return false
  const u = new URL(x)
  return !u.username && !u.password && x.length <= 2048
}, '请输入有效的公开网址，不得带登录凭据')
const serviceDate = z.union([z.literal(''), z.iso.date({ error: '请填写有效的服务日期' })]).default('')
export const profileSchema = z
  .object({
    name: required(100),
    target: z.number().int().min(1).max(2000).default(150),
    brand: field(),
    aliases: field(800),
    exclusions: field(800),
    industry: field(),
    business: field(2000),
    region: field(),
    areas: field(),
    audience: field(),
    products: field(2500),
    advantages: field(800).optional(),
    pains: field(800).optional(),
    competitors: field(800).optional(),
    website: z.union([safeURL, z.literal('')]).default(''),
    contact: field(),
    accounts: field(500),
    qualification: field(1500),
    cases: field(1500),
    contract: field(500),
    start: serviceDate,
    end: serviceDate,
  })
  .refine((p) => !p.start || !p.end || p.start <= p.end, '服务结束日期不能早于开始日期')
export type Profile = z.infer<typeof profileSchema>
export interface Project extends Profile {
  id: string
  created: number
  updated: number
}
export const list = (s: string) =>
  s
    .split(/[，、,;；|\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
export const entityOf = (p: Profile) => ({
  name: p.name,
  brand: p.brand,
  aliases: p.aliases,
  exclusions: p.exclusions,
  website: p.website,
  region: p.region,
  contact: p.contact,
})
export type Entity = ReturnType<typeof entityOf>
