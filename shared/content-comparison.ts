import type { Platform } from './coverage'
import type { Round } from './monitor'

type Sample = Pick<Round, 'entry' | 'scope' | 'signature' | 'config' | 'bank'>

// 合同与四平台结果仍使用整轮配置签名。仅已签认的独立内容复测比较单个平台指纹。
export function sameContentConfig(before: Sample, after: Sample, platform?: Platform | null) {
  if (before.entry !== after.entry || before.scope !== after.scope) return false
  if (!platform) return before.signature === after.signature
  const a = before.config
  const b = after.config
  return (
    !!before.bank &&
    before.bank === after.bank &&
    a.models === b.models &&
    !!a.models &&
    !/未知|待确认|待核|不详/.test(a.models) &&
    a.region === b.region &&
    a.strategy === b.strategy &&
    a.params === b.params &&
    a.rule === b.rule &&
    a.retries === b.retries &&
    (before.entry !== 'api' ||
      (!!a.provider?.[platform] && a.provider[platform] === b.provider?.[platform]))
  )
}
