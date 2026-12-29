import type { Receipt } from '../supplier-receipts'
import { arkEndpoint, doubao } from './doubao'
import { qwen, qwenEndpoint } from './qwen'
import { yuanbao, yuanbaoEndpoint, yuanbaoFixture } from './yuanbao'
import { deepseek, deepseekEndpoint } from './deepseek'
import type { Platform } from '../../shared/coverage'
import type { Proof } from '../../shared/monitor'
import { json, sha } from '../db'
import { array, obj, readSmall, type Provider, type Settings, type Wire } from './common'
import { outboundAllowed, settingNumber } from './privacy'

export const providers: Record<Platform, Provider> = { doubao, qwen, yuanbao, deepseek }
const endpoints: Record<Platform, string> = {
  doubao: arkEndpoint,
  qwen: qwenEndpoint,
  yuanbao: yuanbaoEndpoint,
  deepseek: deepseekEndpoint,
}
export function providerSettings(p: Platform, env: Settings = process.env) {
  const prefix = p.toUpperCase()
  const flag = env[prefix + '_ENABLED']
  const key = env[providers[p].key]
  const model = env[providers[p].config[0]]?.trim() || ''
  return {
    enabled: flag === undefined || flag === 'true',
    timeoutMs: settingNumber(env[prefix + '_TIMEOUT_MS'], 1000, 90000, 60000),
    concurrency: settingNumber(env[prefix + '_CONCURRENCY'], 1, 8, 1),
    model: model === key ? '' : model,
  }
}
export function providerFingerprint(p: Platform, env: Settings = process.env) {
  const config = providers[p].config.map((k) => env[k] || '')
  return sha(json([p, 'adapter-2', endpoints[p], ...config]))
}
export function configured(p: Platform, env: Settings = process.env) {
  const provider = providers[p]
  return (
    providerSettings(p, env).enabled &&
    [provider.key, ...provider.config].every((key) => !!env[key]?.trim()) &&
    (p !== 'yuanbao' || env.YUANBAO_URL === yuanbaoEndpoint || env.YUANBAO_URL === yuanbaoFixture)
  )
}
type Transport = (url: string, opts: RequestInit) => Promise<Response>

function permitted(platform: Platform, req: Wire, key: string) {
  const env = process.env
  if (env.ALLOW_DETECTION !== 'true' || !configured(platform) || key !== env[providers[platform].key])
    return false
  if (platform === 'yuanbao') {
    return env.ALLOW_YUANBAO_RETENTION === 'true' && req.agentId === env.YUANBAO_AGENT_ID
  }
  if (platform === 'doubao') {
    const feature = obj(array(req.body.tools)[0]?.feature)
    return env.DOUBAO_TERMS_CONFIRMED === 'true' && obj(feature.ai_search).type === 'enabled'
  }
  return true
}
export async function send(
  platform: Platform,
  req: Wire,
  key: string,
  transport?: Transport,
  receipt?: Receipt,
): Promise<Partial<Proof>> {
  try {
    const real = !transport || transport === fetch
    const fixture = !real && platform === 'yuanbao' && req.url === yuanbaoFixture
    if (
      (!fixture && req.url !== endpoints[platform]) ||
      !outboundAllowed(req.body) ||
      (real && !permitted(platform, req, key))
    )
      return { error: 'restricted' }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + key,
      Accept: 'application/json',
    }
    if (platform === 'doubao') headers['ark-beta-doubao-app'] = 'true'
    if (platform === 'yuanbao') {
      if (!req.agentId) return { error: 'restricted' }
      headers['X-Agent-Id'] = req.agentId
    }
    const dispatch = transport || fetch
    const res = await dispatch(req.url, {
      method: 'POST',
      headers,
      body: json(req.body),
      redirect: 'error',
      signal: AbortSignal.timeout(providerSettings(platform).timeoutMs),
      cache: 'no-store',
    })
    receipt?.(res, key)
    if (!res.ok) {
      await res.body?.cancel()
      if (res.status === 401 || res.status === 403) return { error: 'restricted' }
      if (res.status === 408 || res.status === 504) return { error: 'timeout' }
      return { error: res.status === 429 ? 'rate' : 'failed' }
    }
    const raw = await readSmall(res)
    if (key.length >= 8 && raw.includes(key)) return { error: 'restricted' }
    const payload = JSON.parse(raw)
    receipt?.(res, key, payload)
    if (obj(payload).error || obj(payload).code) return { error: 'failed' }
    return providers[platform].parse(payload)
  } catch (e) {
    const timeout = e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name)
    return { error: timeout ? 'timeout' : 'broken' }
  }
}
