import type { Receipt } from '../supplier-receipts'
import { arkEndpoint, doubao } from './doubao'
import { qwen, qwenEndpoint } from './qwen'
import { yuanbao, yuanbaoEndpoint, yuanbaoFixture } from './yuanbao'
import { deepseek, deepseekEndpoint } from './deepseek'
import type { Platform } from '../../shared/coverage'
import type { Proof } from '../../shared/monitor'
import { json, sha } from '../db'
import { array, obj, readSmall, type Provider, type Settings, type Wire } from './common'
import { carriesKey, outboundAllowed, safeModel, settingNumber } from './privacy'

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
  const model = safeModel(env[providers[p].config[0]], env)
  return {
    enabled: flag === undefined || flag === 'true',
    timeoutMs: settingNumber(env[prefix + '_TIMEOUT_MS'], 1000, 90000, 60000),
    concurrency: settingNumber(env[prefix + '_CONCURRENCY'], 1, 8, 1),
    model: model === key?.trim() ? '' : model,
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
    !!safeModel(env[provider.config[0]], env) &&
    [provider.key, ...provider.config].every((key) => !!env[key]?.trim()) &&
    (p !== 'yuanbao' || env.YUANBAO_URL === yuanbaoEndpoint || env.YUANBAO_URL === yuanbaoFixture)
  )
}
type Transport = (url: string, opts: RequestInit) => Promise<Response>

function permitted(platform: Platform, req: Wire, key: string) {
  const env = process.env
  if (env.ALLOW_DETECTION !== 'true' || !configured(platform) || key !== env[providers[platform].key])
    return false
  if (!providerSettings(platform).model) return false
  if (platform === 'yuanbao') {
    return env.ALLOW_YUANBAO_RETENTION === 'true' && req.agentId === env.YUANBAO_AGENT_ID
  }
  if (platform === 'doubao') {
    const tools = array(req.body.tools)
    const feature = obj(tools[0]?.feature)
    return (
      env.DOUBAO_TERMS_CONFIRMED === 'true' &&
      tools.length === 1 &&
      tools[0].type === 'doubao_app' &&
      req.body.model === env.ARK_MODEL &&
      req.body.store === false &&
      req.body.previous_response_id === undefined &&
      obj(feature.ai_search).type === 'enabled' &&
      Object.entries(feature).every(([k, v]) => k === 'ai_search' || obj(v).type === 'disabled')
    )
  }
  return req.body.model === env[providers[platform].config[0]]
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
      carriesKey(json(req.body), key) ||
      carriesKey(req.agentId ?? '', key) ||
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
      if ([401, 402, 403].includes(res.status)) return { error: 'restricted' }
      // 服务内部错误、网关转发异常无法证明没有扣费，进入待核账队列。
      if (res.status === 500 || res.status === 502) return { error: 'broken' }
      if (res.status === 408 || res.status === 504) return { error: 'timeout' }
      return { error: res.status === 429 ? 'rate' : 'failed' }
    }
    const raw = await readSmall(res)
    if (carriesKey(raw, key)) return { error: 'restricted' }
    const payload = JSON.parse(raw)
    if (carriesKey(json(payload), key)) return { error: 'restricted' }
    receipt?.(res, key, payload)
    if (obj(payload).error || obj(payload).code) return { error: 'failed' }
    return providers[platform].parse(payload, real)
  } catch (e) {
    const timeout = e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name)
    return { error: timeout ? 'timeout' : 'broken' }
  }
}
