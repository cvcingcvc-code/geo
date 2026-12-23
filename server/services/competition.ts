import { type Ctx, allow } from '../auth'
import { list } from '../../shared/project'
import { namesOf } from '../../shared/questions'
import { cleanBody } from '../../shared/monitor'
import { platforms, type Platform } from '../../shared/coverage'
import { project } from './enterprise'
import { readRows, round } from './rounds'
import { forEachPermitted } from './cockpit'

type Sample = { platform: Platform; domains: string[] }
type Observation = { qid: string; own: Platform[]; used: Platform[]; matches: Map<string, Sample[]> }
type Kind = 'together' | 'exclusive' | 'pending'
type Match = { qid: string; kind: Kind; own: Platform[]; signals: Sample[] }
const fold = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()

// 不从链接、搜索结果或来源栏推断品牌。长名称优先，英文数字保持词界，不嵌入其他公司名。
function mentions(raw: string, keys: string[]) {
  let body = fold(cleanBody(raw))
  const found: string[] = []
  for (const key of keys) {
    if (!body.includes(key)) continue
    let from = 0,
      offset = 0
    let rest = ''
    while ((offset = body.indexOf(key, from)) !== -1) {
      const left = /^[a-z0-9]/.test(key) && /[a-z0-9]/.test(body[offset - 1] || '')
      const right = /[a-z0-9]$/.test(key) && /[a-z0-9]/.test(body[offset + key.length] || '')
      rest += body.slice(from, offset)
      if (left || right) rest += key
      else {
        if (!found.includes(key)) found.push(key)
        rest += ' '
      }
      from = offset + key.length
    }
    body = rest + body.slice(from)
  }
  return found
}

function domains(urls: string[]) {
  const hosts = new Set<string>()
  for (const u of urls) {
    if (!URL.canParse(u)) continue
    const { hostname, protocol } = new URL(u)
    if (!/^https?:$/.test(protocol) || !/^[\w.-]+\.[a-z][a-z0-9-]+$/i.test(hostname)) continue
    hosts.add(hostname.toLowerCase())
  }
  return [...hosts]
}

export function competition(ctx: Ctx, rid: string) {
  allow(ctx, 'admin', 'operator', 'reviewer')
  const r = round(ctx, rid)
  const p = project(ctx)
  const entities = [
    ...namesOf(r.entity),
    ...namesOf(p),
    ...list(r.entity.exclusions),
    ...list(p.exclusions),
  ]
    .map(fold)
    .filter(Boolean)
  const valid = new Map<string, string>()
  const skipped: { name: string; reason: string }[] = []
  const seen = new Set<string>()
  for (const name of list(p.competitors || '')) {
    const key = fold(name)
    if (seen.has(key)) continue
    seen.add(key)
    if (key.length < 2 || key.length > 100 || !/[\p{L}]/u.test(key) || /https?:|www\.|[@/]/i.test(key)) {
      skipped.push({ name, reason: '请填全称或可独立识别的品牌名' })
      continue
    }
    if (entities.some((owner) => owner.includes(key) || key.includes(owner))) {
      skipped.push({ name, reason: '与企业本名、别名或排除词重叠，需先消歧' })
      continue
    }
    valid.set(key, name)
  }
  const keys = [...valid.keys()].sort((a, b) => b.length - a.length)
  const rows = readRows(ctx, r)
  const sampled = new Map<string, Observation>(
    rows.map((row) => [row.qid, { qid: row.qid, own: [], used: [], matches: new Map() }]),
  )
  let eligible = 0
  forEachPermitted(ctx, r, 'internal', rows, ({ row, platform, proof }) => {
    if (proof.ambiguous) return
    const item = sampled.get(row.qid)!
    item.used.push(platform)
    if (row.cells[platform] === 'HIT') item.own.push(platform)
    eligible++
    const names = mentions(proof.body, keys)
    if (!names.length) return
    const signal = { platform, domains: domains(proof.citations) }
    for (const name of names) {
      const signals = item.matches.get(name) || []
      signals.push(signal)
      item.matches.set(name, signals)
    }
  })
  const all = [...sampled.values()]
  const missing = all
    .filter((item) => item.used.length < platforms.length)
    .map((item) => ({ qid: item.qid, platforms: platforms.filter((k) => !item.used.includes(k)) }))
  const scores = [...valid.entries()].map(([key, name]) => {
    const matches: Match[] = []
    let sameAnswer = 0,
      cells = 0
    const hosts = new Map<string, number>()
    for (const item of all) {
      const signals = item.matches.get(key)
      if (!signals) continue
      const kind: Kind = item.own.length
        ? 'together'
        : item.used.length === platforms.length
          ? 'exclusive'
          : 'pending'
      matches.push({ qid: item.qid, own: item.own, signals, kind })
      for (const signal of signals) {
        cells++
        if (item.own.includes(signal.platform)) sameAnswer++
        for (const host of signal.domains) hosts.set(host, (hosts.get(host) || 0) + 1)
      }
    }
    const count = (kind: Kind) => matches.filter((m) => m.kind === kind).length
    const domains = [...hosts]
      .map(([host, cells]) => ({ host, cells }))
      .sort((a, b) => b.cells - a.cells || a.host.localeCompare(b.host))
    return {
      name,
      questions: matches.length,
      cells,
      together: count('together'),
      exclusive: count('exclusive'),
      pending: count('pending'),
      sameAnswer,
      domains,
      matches,
    }
  })
  return {
    rid,
    questions: rows.length,
    eligible,
    complete: rows.length - missing.length,
    own: all.filter((item) => item.own.length).length,
    scores,
    missing,
    skipped,
  }
}
export type CompetitionSummary = ReturnType<typeof competition>
