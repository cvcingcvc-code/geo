import { doubao } from './doubao'
import { qwen } from './qwen'
import { yuanbao } from './yuanbao'
import { deepseek } from './deepseek'
import type { Platform } from '../../shared/coverage'
import type { Proof } from '../../shared/monitor'
import { json, sha } from '../db'
import { readSmall, type Provider, type Settings, type Wire } from './common'
export const providers: Record<Platform, Provider> = { doubao, qwen, yuanbao, deepseek }
export function providerFingerprint(p: Platform, env: Settings = process.env) {
  return sha(json([p, 'adapter-1', ...providers[p].config.map((k) => env[k] || '')]))
}
export function configured(p: Platform, env: Settings = process.env) {
  const provider = providers[p]
  return [provider.key, ...provider.config].every((key) => env[key]?.trim())
}
type Transport = (url: string, opts: RequestInit) => Promise<Response>
export async function send(
  platform: Platform,
  req: Wire,
  key: string,
  transport: Transport = fetch,
): Promise<Partial<Proof>> {
  try {
    const res = await transport(req.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + key,
        Accept: 'application/json',
      },
      body: json(req.body),
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
      cache: 'no-store',
    })
    if (!res.ok) {
      await res.body?.cancel()
      return { error: res.status === 429 ? 'rate' : 'failed' }
    }
    const raw = await readSmall(res)
    return providers[platform].parse(JSON.parse(raw))
  } catch (e) {
    const timeout = e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name)
    return { error: timeout ? 'timeout' : 'broken' }
  }
}
