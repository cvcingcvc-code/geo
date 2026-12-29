import { containsSecretPattern } from '../../shared/sampling-assist'
import { ensure } from '../db'
import type { Settings } from './common'

// 复核已解码数据，避免 JSON 转义使凭据检查失效。不得将涉密内容写入报错。
export function carriesKey(value: string, key = '', env: Settings = process.env) {
  const ids = [
    key,
    env.ARK_API_KEY,
    env.DASHSCOPE_API_KEY,
    env.DEEPSEEK_API_KEY,
    env.YUANBAO_API_KEY,
    env.GENERATION_API_KEY,
    env.GEO_LEAD_KEY,
    env.GEO_LEAD_PREVIOUS_KEY,
  ]
  return ids.some((raw) => {
    const credential = raw?.trim()
    return !!credential && credential.length >= 8 && value.includes(credential)
  })
}

export function safeModel(model: string | undefined, env: Settings = process.env) {
  const value = model?.trim() || ''
  if (!value || value.length > 256 || /\s/u.test(value) || containsSecretPattern(value)) return ''
  return carriesKey(value, '', env) ? '' : value
}

// 出站第二层保护。输入字段仍须由调用者严格限定并按用途逐项取得授权。
const restricted = [
  /(?:^|\D)(?:\+?86[- ]?)?1[3-9](?:[ -]?\d){9}(?!\d)/,
  /(?:^|\D)0\d{2,3}[ -]?\d{7,8}(?!\d)/,
  /\b\d{17}[\dX]\b|\b\d{15,19}\b/i,
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /(?:微信(?:号|ID)?|微[信芯]|企微|weixin|wechat|电话|手机|邮箱|联系人|VX|QQ)\s*[:是为号]?\s*[a-z0-9_+.-]{4,}/i,
  /(?:合同(?:编号|号|金额|条款|甲方|乙方)|销售跟进|跟进记录|商业秘密|内部(?:经营|报价|底价|核算|数据)|回款金额)/,
  /(?:报价|合同|底价|收款|成本|毛利|营收)\s*(?:单|金额)?\s*[:为是]?\s*[￥¥$]?\s*\d/,
  /(?:api[_ -]?key|authorization|access[_ -]?token|password|密钥|口令)\s*[:=]|\b(?:bearer |sk-)[\w.-]{8,}/i,
]
export function outboundAllowed(value: unknown) {
  const normalized = JSON.stringify(value)
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
  return !restricted.some((pattern) => pattern.test(normalized))
}
export function assertOutbound(value: unknown) {
  ensure(outboundAllowed(value), '资料中疑似含联系方式、敏感业务数据或凭据，请先人工脱敏')
}
export function settingNumber(raw: string | undefined, min: number, max: number, fallback: number) {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback
}
