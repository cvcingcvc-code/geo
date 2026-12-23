import { gunzipSync, strFromU8 } from 'fflate'
import type { Identity } from '../server/app'
import type { Workspace } from '../server/commands'
import type { Detail } from '../server/services/evidence'
import type { Route } from './api'

type Snapshot = {
  session: Identity
  workspaces: Record<string, Workspace>
  dashboards: Record<string, unknown>
  prior: Record<string, Partial<Workspace>>
}
type Cells = Record<string, Omit<Detail, 'r' | 'rule'>>
let sample: Snapshot | undefined
let evidence: Promise<Cells> | undefined
let connection: Promise<typeof import('./portable-start')> | undefined
const atLogin = () => /^\/login\/?$/.test(location.pathname)

export function initialDemo() {
  const source = document.querySelector('#geo-sample')
  if (source?.textContent) {
    try {
      const bytes = Uint8Array.from(atob(source.textContent.trim()), (c) => c.charCodeAt(0))
      sample = JSON.parse(strFromU8(gunzipSync(bytes)))
    } catch {
      // 异常响应交给正常的工作台请求恢复。
    }
    source.remove()
  }
  return sampleView()
}

export function sampleView() {
  if (!sample) return
  const params = new URLSearchParams(location.hash.slice(1))
  const project =
    sample.session.projects.find((p) => p.id === params.get('pid')) ?? sample.session.projects[0]
  const pid = project.id
  const base = sample.workspaces[pid]
  const round = base.rounds.find((r) => r.id === params.get('round'))?.id || ''
  const route: Route = {
    pid,
    entry: 'demo',
    page: params.get('page') || 'home',
    round,
    focus: params.get('focus') || '',
  }
  if (atLogin())
    return { session: { ...sample.session, user: null, projects: [] }, state: undefined, route }
  const state = round && sample.prior[round] ? { ...base, ...sample.prior[round] } : base
  return { session: sample.session, state, route }
}

export function finishSample() {
  sample = undefined
  evidence = undefined
}

async function connect() {
  const client = await import('./portable-start')
  await client.start()
  if (!atLogin()) {
    const session = await client.request('/api/session')
    if (!session.ok) throw Error('无法连接演示工作台')
    if (!(await session.json()).user) {
      const res = await client.request('/api/demo', {
        method: 'POST',
        body: JSON.stringify({ role: 'admin' }),
        headers: { 'Content-Type': 'application/json', 'X-Geo-Request': '1' },
      })
      if (!res.ok) throw Error('演示身份初始化失败')
    }
  }
  return client
}

async function getEvidence(): Promise<Cells> {
  const response = await fetch('/assets/evidence.bin', { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw Error('无法读取演示证据')
  return JSON.parse(strFromU8(gunzipSync(new Uint8Array(await response.arrayBuffer()))))
}

// 在编辑引擎就绪前，只读取公开的合成样本，工作区载入后交回正常的权限和留存检查。
export async function demoRequest(path: string, init?: RequestInit): Promise<Response> {
  const report = /^\/api\/projects\/([\w-]+)\/cockpit\/([\w-]+)$/.exec(path)
  if (
    sample &&
    report &&
    (!init?.method || init.method === 'GET') &&
    Object.hasOwn(sample.workspaces, report[1]) &&
    sample.workspaces[report[1]].rounds.some((r) => r.id === report[2]) &&
    Object.hasOwn(sample.dashboards, report[2])
  ) {
    return Response.json(sample.dashboards[report[2]])
  }
  const match = /^\/api\/projects\/([\w-]+)\/cells\/([\w-]+)$/.exec(path)
  if (
    sample &&
    match &&
    (!init?.method || init.method === 'GET') &&
    Object.hasOwn(sample.workspaces, match[1])
  ) {
    const state = sample.workspaces[match[1]]
    const cells = await (evidence ??= getEvidence()).catch(() => {
      evidence = undefined
      return null
    })
    const row = cells && Object.hasOwn(cells, match[2]) ? cells[match[2]] : null
    const round = row && state.rounds.find((r) => r.id === row.cell.rid)
    if (row && round && row.cell.pid === match[1] && row.attempts.every((a) => a.expires > Date.now())) {
      return Response.json({ ...row, r: round, rule: state.rules[row.cell.platform] })
    }
  }
  const runtime = await (connection ??= connect().catch((e: unknown) => {
    connection = undefined
    throw e
  }))
  return runtime.request(path, init)
}
