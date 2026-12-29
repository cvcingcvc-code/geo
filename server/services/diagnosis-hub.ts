import { seal } from '../lead-crypto'
import { z } from 'zod'
import { type Ctx, allow, operations } from '../auth'
import { ensure, json, uid } from '../db'
import { recommendation } from '../../shared/cockpit'
import { entries, platforms, validCount, type Entry, type Platform } from '../../shared/coverage'
import {
  normalizeHost,
  officialSiteCitationRate,
  urlMatchesHost,
  validateLeadDraft,
  type MonitoringFrequency,
  type OfficialCitationSample,
} from '../../shared/diagnosis'
import {
  auditWebsiteGeoReadiness,
  classifySentiment,
  containsRealCnMobile,
  containsSecretPattern,
  isPrivateOrLocalUrl,
  parseRawAnswer,
  type LeadStatus,
  type WebsiteAuditCheckItem,
} from '../../shared/sampling-assist'
import { byPlatform, cleanBody } from '../../shared/monitor'
import { competition } from './competition'
import { cockpit, forEachPermitted } from './cockpit'
import { releasesBefore } from './release-state'
import { project } from './enterprise'
import { readRows, round, roundList } from './rounds'

const frequencySchema = z.object({
  frequency: z.enum(['manual', 'weekly', 'biweekly', 'monthly']),
  note: z.string().max(200).optional().default(''),
})

export interface DiagnosisSchedule {
  frequency: MonitoringFrequency
  note: string
  updated: number | null
}

export function getDiagnosisSchedule({ db, pid }: Ctx): DiagnosisSchedule {
  const row = db.get<{ frequency: MonitoringFrequency; note: string; updated: number }>(
    'SELECT frequency, note, updated FROM diagnosis_schedules WHERE pid=?',
    pid,
  )
  return row ?? { frequency: 'manual', note: '', updated: null }
}

export function saveDiagnosisSchedule(ctx: Ctx, body: unknown): string {
  operations(ctx)
  const parsed = frequencySchema.parse(body)
  const note = parsed.note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  const now = Date.now()
  ctx.db.run(
    `INSERT INTO diagnosis_schedules(pid, frequency, note, uid, updated)
     VALUES(?,?,?,?,?)
     ON CONFLICT(pid) DO UPDATE SET frequency=excluded.frequency, note=excluded.note, uid=excluded.uid, updated=excluded.updated`,
    ctx.pid,
    parsed.frequency,
    note,
    ctx.user.id,
    now,
  )
  return parsed.frequency
}

export interface ConsultationLead {
  id: string
  contact: string
  company: string
  phone: string
  tier: 'standard' | 'flagship' | 'custom'
  note: string
  status: LeadStatus
  followNote: string
  created: number
  updated: number
}

function protect(ctx: Ctx, id: string, field: string, value: string) {
  if (ctx.db.realm === 'demo' || !value) return value
  return 'enc:v1:' + seal(value, 'legacy/' + ctx.pid + '/' + id + '/' + field)
}

export function submitLead(ctx: Ctx, body: unknown): string {
  ensure(
    ctx.db.realm !== 'live' || process.env.GEO_REQUIRE_ENTITLEMENTS !== 'true',
    '旧咨询入口已停用，请经免费初查单独授权，销售人员使用销售工作台',
    403,
  )
  const raw = z
    .object({
      contact: z.string(),
      company: z.string(),
      phone: z.string(),
      tier: z.enum(['standard', 'flagship', 'custom']).default('standard'),
      note: z.string().optional().default(''),
    })
    .parse(body)
  const checked = validateLeadDraft(raw)
  ensure(checked.ok, checked.ok ? '' : checked.message, 400)
  const combined = `${checked.value.contact} ${checked.value.company} ${checked.value.phone} ${checked.value.note}`
  ensure(!containsSecretPattern(combined), '请勿提交令牌、密钥或私钥等敏感凭据', 400)
  if (ctx.db.realm === 'demo') {
    ensure(!containsRealCnMobile(combined), '演示空间请勿录入个人真实手机号，请改用示例联系方式', 400)
  }
  const id = uid('LEAD')
  const now = Date.now()
  ctx.db.run(
    "INSERT INTO consultation_leads(id, pid, contact, company, phone, tier, note, uid, created, status, follow_note, updated) VALUES(?,?,?,?,?,?,?,?,?,'new','',?)",
    id,
    ctx.pid,
    protect(ctx, id, 'contact', checked.value.contact),
    checked.value.company,
    protect(ctx, id, 'phone', checked.value.phone),
    checked.value.tier,
    protect(ctx, id, 'note', checked.value.note),
    ctx.user.id,
    now,
    now,
  )
  return id
}

export function updateLeadStatus(ctx: Ctx, body: unknown): string {
  ensure(
    ctx.db.realm !== 'live' || process.env.GEO_REQUIRE_ENTITLEMENTS !== 'true',
    '旧咨询入口已停用，请经免费初查单独授权，销售人员使用销售工作台',
    403,
  )
  operations(ctx)
  const parsed = z
    .object({
      id: z.string().min(1),
      status: z.enum(['new', 'contacted', 'pilot', 'won', 'closed']),
      followNote: z.string().max(400).optional().default(''),
    })
    .parse(body)
  const existing = ctx.db.get<{ id: string }>(
    'SELECT id FROM consultation_leads WHERE pid=? AND id=?',
    ctx.pid,
    parsed.id,
  )
  ensure(existing, '线索记录不存在', 404)
  const cleanNote = parsed.followNote.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  ctx.db.run(
    'UPDATE consultation_leads SET status=?, follow_note=?, updated=? WHERE pid=? AND id=?',
    parsed.status,
    protect(ctx, parsed.id, 'follow', cleanNote),
    Date.now(),
    ctx.pid,
    parsed.id,
  )
  return parsed.id
}

export function listLeads(ctx: Ctx): ConsultationLead[] {
  operations(ctx)
  const rows = ctx.db.all<ConsultationLead>(
    'SELECT id, contact, company, phone, tier, note, status, follow_note AS followNote, created, updated FROM consultation_leads WHERE pid=? ORDER BY created DESC LIMIT 100',
    ctx.pid,
  )
  return ctx.db.realm === 'demo'
    ? rows
    : rows.map((row) => ({ ...row, contact: '已保护', phone: '已保护', note: '', followNote: '' }))
}

export interface TracePlatformDetail {
  platform: Platform
  excerpt: string
  citations: string[]
  officialCited: boolean
}

export interface TraceQuestionRow {
  qid: string
  text: string
  topic: string
  kind: string
  result: ReturnType<typeof readRows>[number]['result']
  cells: ReturnType<typeof readRows>[number]['cells']
  valid: number
  officialCited: boolean
  competitors: string[]
  details: TracePlatformDetail[]
}

export interface HighCitationRef {
  url: string
  host: string
  questionCount: number
  qids: string[]
}

function safeExcerpt(body: string): string {
  const cleaned = cleanBody(body).replace(/\s+/g, ' ').trim()
  if (cleaned.length <= 160) return cleaned
  return `${cleaned.slice(0, 160)}…`
}

export function diagnosisTrace(ctx: Ctx, rid: string) {
  const r = round(ctx, rid)
  const rows = readRows(ctx, r)
  const website = r.entity.website || ''
  const host = normalizeHost(website)

  const detailsByQid = new Map<string, Map<Platform, TracePlatformDetail>>()
  const citationsByQid = new Map<string, Partial<Record<Platform, string[]>>>()
  const refMap = new Map<string, Set<string>>()
  const domainCounts = byPlatform(() => new Map<string, number>())

  forEachPermitted(ctx, r, 'internal', rows, ({ row, platform, proof }) => {
    if (proof.ambiguous) return
    const urls = [...new Set(proof.citations.filter((u) => /^https?:\/\//i.test(u)))]
    const byPlat = citationsByQid.get(row.qid) || {}
    byPlat[platform] = urls
    citationsByQid.set(row.qid, byPlat)

    const officialCited = !!host && urls.some((u) => urlMatchesHost(u, host))
    const detailMap = detailsByQid.get(row.qid) || new Map<Platform, TracePlatformDetail>()
    detailMap.set(platform, {
      platform,
      excerpt: safeExcerpt(proof.body),
      citations: urls,
      officialCited,
    })
    detailsByQid.set(row.qid, detailMap)

    // 每题每平台只读一份有效副本，同域名的多篇文章只计一次。
    const counts = domainCounts[platform]
    for (const domain of new Set(urls.map(normalizeHost).filter(Boolean))) {
      counts.set(domain, (counts.get(domain) || 0) + 1)
    }
    for (const url of urls) {
      const qset = refMap.get(url) || new Set<string>()
      qset.add(row.qid)
      refMap.set(url, qset)
    }
  })

  // 同题竞品：仅在账号具备查看竞品权限时附带
  const competitorsByQid = new Map<string, Set<string>>()
  if (ctx.role === 'admin' || ctx.role === 'operator' || ctx.role === 'reviewer') {
    const comp = competition(ctx, rid)
    for (const score of comp.scores) {
      for (const m of score.matches) {
        const set = competitorsByQid.get(m.qid) || new Set<string>()
        set.add(score.name)
        competitorsByQid.set(m.qid, set)
      }
    }
  }

  const samples: OfficialCitationSample[] = rows.map((row) => ({
    qid: row.qid,
    cells: row.cells,
    citationsByPlatform: citationsByQid.get(row.qid) || {},
  }))
  const officialCitation = officialSiteCitationRate(website, samples)
  const citedSet = new Set(officialCitation.citedQids)

  const questions: TraceQuestionRow[] = rows.map((row) => {
    const detailMap = detailsByQid.get(row.qid)
    const details = platforms
      .map((pl) => detailMap?.get(pl))
      .filter((x): x is TracePlatformDetail => Boolean(x))
    return {
      qid: row.qid,
      text: row.text,
      topic: row.topic,
      kind: row.kind,
      result: row.result,
      cells: row.cells,
      valid: validCount(row.cells),
      officialCited: citedSet.has(row.qid),
      competitors: [...(competitorsByQid.get(row.qid) || [])],
      details,
    }
  })

  const highCitationRefs: HighCitationRef[] = [...refMap.entries()]
    .map(([url, qset]) => ({
      url,
      host: normalizeHost(url) || '外部公开页',
      questionCount: qset.size,
      qids: [...qset].sort(),
    }))
    .sort((a, b) => b.questionCount - a.questionCount || a.url.localeCompare(b.url))
    .slice(0, 20)

  return {
    rid: r.id,
    label: r.label,
    entry: r.entry,
    sealed: r.sealed,
    website,
    officialCitation,
    schedule: getDiagnosisSchedule(ctx),
    unmentionedCount: questions.filter((q) => q.result === 'NOT_FOUND').length,
    pendingCount: questions.filter((q) => q.result === 'PENDING').length,
    foundCount: questions.filter((q) => q.result === 'FOUND').length,
    questions,
    highCitationRefs,
    citedDomains: platforms.flatMap((platform) =>
      [...domainCounts[platform]].map(([domain, count]) => ({ platform, domain, count })),
    ),
  }
}

export type DiagnosisTrace = ReturnType<typeof diagnosisTrace>

export interface BenchmarkEntity {
  name: string
  isOwn: boolean
  questions: number
  cells: number
  firstRecommend: number
  recommended: number
  positive: number
  neutral: number
  risk: number
  topDomains: { host: string; count: number }[]
}

/**
 * 竞品深度对比与品牌口碑倾向分析（仅限具备内部复核权限的角色，遵循正式授权与冻结规则交集）。
 */
export function competitorBenchmarks(ctx: Ctx, rid: string) {
  allow(ctx, 'admin', 'operator', 'reviewer')
  const r = round(ctx, rid)
  const rows = readRows(ctx, r)
  const comp = competition(ctx, rid)

  let ownCells = 0
  let ownFirst = 0
  let ownRec = 0
  let ownPos = 0
  let ownNeu = 0
  let ownRisk = 0
  const ownQids = new Set<string>()
  const ownHosts = new Map<string, number>()

  type CompAcc = {
    name: string
    qids: Set<string>
    cells: number
    firstRecommend: number
    recommended: number
    positive: number
    neutral: number
    risk: number
    hosts: Map<string, number>
  }
  const compList: CompAcc[] = []
  const matchesByCell = new Map<string, CompAcc[]>()
  for (const score of comp.scores) {
    const acc: CompAcc = {
      name: score.name,
      qids: new Set(),
      cells: 0,
      firstRecommend: 0,
      recommended: 0,
      positive: 0,
      neutral: 0,
      risk: 0,
      hosts: new Map(),
    }
    compList.push(acc)
    // 沿用竞品分析的词界、长名称优先及同名消歧结果。
    for (const item of score.matches) {
      for (const signal of item.signals) {
        const key = `${item.qid}:${signal.platform}`
        const matches = matchesByCell.get(key) || []
        matches.push(acc)
        matchesByCell.set(key, matches)
      }
    }
  }

  forEachPermitted(ctx, r, 'internal', rows, ({ row, platform, proof, match }) => {
    if (proof.ambiguous) return
    const sentiment = classifySentiment(proof.body)
    const hosts = [...new Set(proof.citations.map((u) => normalizeHost(u)).filter(Boolean))]

    if (row.cells[platform] === 'HIT') {
      ownQids.add(row.qid)
      ownCells++
      const pos = row.meta[platform].risk ? null : recommendation(proof.body, match)
      if (pos) {
        ownRec++
        if (pos === 'first') ownFirst++
      }
      if (sentiment.kind === 'positive') ownPos++
      else if (sentiment.kind === 'risk') ownRisk++
      else ownNeu++
      for (const h of hosts) ownHosts.set(h, (ownHosts.get(h) || 0) + 1)
    }

    for (const acc of matchesByCell.get(`${row.qid}:${platform}`) || []) {
      acc.qids.add(row.qid)
      acc.cells++
      const pos = recommendation(proof.body, acc.name)
      if (pos) {
        acc.recommended++
        if (pos === 'first') acc.firstRecommend++
      }
      if (sentiment.kind === 'positive') acc.positive++
      else if (sentiment.kind === 'risk') acc.risk++
      else acc.neutral++
      for (const h of hosts) acc.hosts.set(h, (acc.hosts.get(h) || 0) + 1)
    }
  })

  const toTopDomains = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([host, count]) => ({ host, count }))
      .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host))
      .slice(0, 5)

  const own: BenchmarkEntity = {
    name: r.entity.brand || r.entity.name,
    isOwn: true,
    questions: ownQids.size,
    cells: ownCells,
    firstRecommend: ownFirst,
    recommended: ownRec,
    positive: ownPos,
    neutral: ownNeu,
    risk: ownRisk,
    topDomains: toTopDomains(ownHosts),
  }

  const competitors: BenchmarkEntity[] = compList
    .map((acc) => ({
      name: acc.name,
      isOwn: false,
      questions: acc.qids.size,
      cells: acc.cells,
      firstRecommend: acc.firstRecommend,
      recommended: acc.recommended,
      positive: acc.positive,
      neutral: acc.neutral,
      risk: acc.risk,
      topDomains: toTopDomains(acc.hosts),
    }))
    .sort((a, b) => b.questions - a.questions || b.cells - a.cells || a.name.localeCompare(b.name))

  return {
    rid: r.id,
    label: r.label,
    totalQuestions: rows.length,
    own,
    competitors,
  }
}

export type CompetitorBenchmarks = ReturnType<typeof competitorBenchmarks>

export interface WebsiteAuditRecord {
  id: string
  url: string
  passed: number
  total: number
  blocked: boolean
  summary: string
  items: WebsiteAuditCheckItem[]
  created: number
}

export function saveWebsiteAudit(ctx: Ctx, body: unknown): string {
  operations(ctx)
  const parsed = z
    .object({
      url: z.string().min(4).max(500),
      content: z.string().min(10).max(50000),
    })
    .parse(body)
  ensure(
    /^https?:\/\/\S+$/i.test(parsed.url.trim()) && !isPrivateOrLocalUrl(parsed.url.trim()),
    '请填写公开可访问的 http:// 或 https:// 官网页面地址，禁止填写本机或内网地址',
    400,
  )
  ensure(
    !containsSecretPattern(`${parsed.url} ${parsed.content}`),
    '请先脱敏，移除正文中的密钥、令牌或会话凭据后再提交',
    400,
  )
  const p = project(ctx)
  const result = auditWebsiteGeoReadiness({
    url: parsed.url.trim(),
    content: parsed.content,
    brand: p.brand || p.name,
    expectedWebsite: p.website,
  })
  const id = uid('AUD')
  ctx.db.run(
    'INSERT INTO website_audits(id, pid, url, passed, total, blocked, summary, items, uid, created) VALUES(?,?,?,?,?,?,?,?,?,?)',
    id,
    ctx.pid,
    result.url,
    result.passed,
    result.total,
    result.blocked ? 1 : 0,
    result.summary,
    json(result.items),
    ctx.user.id,
    Date.now(),
  )
  return id
}

export function listWebsiteAudits(ctx: Ctx): WebsiteAuditRecord[] {
  const rows = ctx.db.all<{
    id: string
    url: string
    passed: number
    total: number
    blocked: number
    summary: string
    items: string
    created: number
  }>(
    'SELECT id, url, passed, total, blocked, summary, items, created FROM website_audits WHERE pid=? ORDER BY created DESC LIMIT 50',
    ctx.pid,
  )
  return rows.map((row) => ({
    id: row.id,
    url: row.url,
    passed: row.passed,
    total: row.total,
    blocked: Boolean(row.blocked),
    summary: row.summary,
    items: JSON.parse(row.items) as WebsiteAuditCheckItem[],
    created: row.created,
  }))
}

export interface SamplingDraftRecord {
  id: string
  qid: string
  platform: Platform
  rawText: string
  cleanedBody: string
  citations: string[]
  suggestedVerdict: 'HIT' | 'MISS' | 'UNKNOWN'
  officialCited: boolean
  competitors: string[]
  updated: number
}

export function saveSamplingDraft(ctx: Ctx, body: unknown): string {
  operations(ctx)
  const parsed = z
    .object({
      qid: z.string().min(1).max(64),
      platform: z.enum(['doubao', 'qwen', 'yuanbao', 'deepseek']),
      rawText: z.string().min(1).max(30000),
    })
    .parse(body)
  ensure(!containsSecretPattern(parsed.rawText), '请先脱敏，移除粘贴文本中的密钥、令牌或会话凭据', 400)
  const p = project(ctx)
  const result = parseRawAnswer(parsed.rawText, {
    brand: p.brand || p.name,
    aliases: p.aliases,
    website: p.website,
    competitors: p.competitors,
  })
  const existing = ctx.db.get<{ id: string }>(
    'SELECT id FROM sampling_drafts WHERE pid=? AND qid=? AND platform=?',
    ctx.pid,
    parsed.qid.trim(),
    parsed.platform,
  )
  const id = existing?.id || uid('DRF')
  const now = Date.now()
  ctx.db.run(
    `INSERT INTO sampling_drafts(id, pid, qid, platform, raw_text, cleaned_body, citations, suggested_verdict, official_cited, competitors, uid, updated)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(pid, qid, platform) DO UPDATE SET
       raw_text=excluded.raw_text,
       cleaned_body=excluded.cleaned_body,
       citations=excluded.citations,
       suggested_verdict=excluded.suggested_verdict,
       official_cited=excluded.official_cited,
       competitors=excluded.competitors,
       uid=excluded.uid,
       updated=excluded.updated`,
    id,
    ctx.pid,
    parsed.qid.trim(),
    parsed.platform,
    parsed.rawText.trim(),
    result.cleanedBody,
    json(result.citations),
    result.suggestedVerdict,
    result.officialCited ? 1 : 0,
    json(result.competitors),
    ctx.user.id,
    now,
  )
  return id
}

export function deleteSamplingDraft(ctx: Ctx, body: unknown): string {
  operations(ctx)
  const { id } = z.object({ id: z.string().min(1) }).parse(body)
  ctx.db.run('DELETE FROM sampling_drafts WHERE pid=? AND id=?', ctx.pid, id)
  return id
}

export function listSamplingDrafts(ctx: Ctx): SamplingDraftRecord[] {
  operations(ctx)
  const rows = ctx.db.all<{
    id: string
    qid: string
    platform: Platform
    raw_text: string
    cleaned_body: string
    citations: string
    suggested_verdict: 'HIT' | 'MISS' | 'UNKNOWN'
    official_cited: number
    competitors: string
    updated: number
  }>(
    'SELECT id, qid, platform, raw_text, cleaned_body, citations, suggested_verdict, official_cited, competitors, updated FROM sampling_drafts WHERE pid=? ORDER BY updated DESC LIMIT 200',
    ctx.pid,
  )
  return rows.map((row) => ({
    id: row.id,
    qid: row.qid,
    platform: row.platform,
    rawText: row.raw_text,
    cleanedBody: row.cleaned_body,
    citations: JSON.parse(row.citations) as string[],
    suggestedVerdict: row.suggested_verdict,
    officialCited: Boolean(row.official_cited),
    competitors: JSON.parse(row.competitors) as string[],
    updated: row.updated,
  }))
}

export interface IterationRoundPoint {
  rid: string
  serviceBefore: boolean
  label: string
  entry: Entry
  sealed: boolean
  sealedAt: number | null
  created: number
  total: number
  found: number
  notFound: number
  pending: number
  effective: number
  hitRate: number | null
  gained: number
  lost: number
  kept: number
  missed: number
  incomparable: number
  comparable: number
  net: number | null
  comparableWithPrev: boolean
}

export interface IterationDiffItem {
  qid: string
  text: string
  topic: string
}

export interface AttributionTimelineEvent {
  id: string
  kind: 'round' | 'audit' | 'release'
  timestamp: number
  title: string
  summary: string
  tone: 'good' | 'warn' | 'danger' | 'neutral'
  rid?: string
  url?: string
}

export interface DiagnosisIterations {
  entry: Entry
  baselineComparable: number
  latestAuditBlocked: boolean
  auditCount: number
  entriesAvailable: Entry[]
  timeline: IterationRoundPoint[]
  latestRid: string | null
  prevRid: string | null
  gainedItems: IterationDiffItem[]
  lostItems: IterationDiffItem[]
  persistentGaps: IterationDiffItem[]
  keptCount: number
  incomparableCount: number
  netChange: number | null
  actionTimeline: AttributionTimelineEvent[]
}

export function diagnosisIterations(ctx: Ctx, entryParam?: string): DiagnosisIterations {
  const allRounds = roundList(ctx)
    .filter((r) => r.scope === 'formal')
    .reverse()

  const entriesAvailable = [...new Set(allRounds.map((r) => r.entry))]
  const requestedEntry =
    entryParam && Object.hasOwn(entries, entryParam) ? (entryParam as Entry) : undefined
  const activeEntry: Entry = requestedEntry || allRounds[allRounds.length - 1]?.entry || ('app' as Entry)

  const latest = allRounds.findLast((r) => r.entry === activeEntry)
  const view = latest && cockpit(ctx, latest.id)
  const timeline: IterationRoundPoint[] = []

  for (const r of view?.trend ?? []) {
    const s = r.summary
    const effective = s.FOUND + s.NOT_FOUND
    const hitRate = effective > 0 ? Math.round((s.FOUND / effective) * 1000) / 10 : null
    timeline.push({
      rid: r.id,
      label: r.label,
      entry: activeEntry,
      serviceBefore: view?.baseline?.id === r.id,
      sealed: Boolean(r.sealed),
      sealedAt: r.sealed ?? null,
      created: r.created,
      total: s.total,
      found: s.FOUND,
      notFound: s.NOT_FOUND,
      pending: s.PENDING,
      effective,
      hitRate,
      gained: s.gained,
      lost: s.lost,
      kept: s.kept,
      missed: s.missed,
      incomparable: s.incomparable,
      comparable: s.comparable,
      net: s.net,
      comparableWithPrev: s.comparable > 0,
    })
  }

  const gainedItems: IterationDiffItem[] = []
  const lostItems: IterationDiffItem[] = []
  const persistentGaps: IterationDiffItem[] = []

  for (const row of view?.rows ?? []) {
    const item = { qid: row.qid, text: row.text, topic: row.topic }
    if (row.change === 'gained') gainedItems.push(item)
    else if (row.change === 'lost') lostItems.push(item)
    else if (row.change === 'missed') persistentGaps.push(item)
  }

  const events: AttributionTimelineEvent[] = []
  for (const pt of timeline) {
    const diffPart = pt.comparableWithPrev
      ? ` · 较上轮 ${(pt.net ?? 0) >= 0 ? `+${pt.net ?? 0}` : String(pt.net)}（新增 ${pt.gained} / 掉出 ${pt.lost}）`
      : ''
    events.push({
      id: `round:${pt.rid}`,
      kind: 'round',
      timestamp: pt.sealedAt ?? pt.created,
      title: `${pt.label}（${pt.sealed ? '封存时间' : '建轮时间，采样中'}）`,
      summary: `有效 ${pt.effective} 题 · 命中 ${pt.found}（${pt.hitRate === null ? '—' : `${pt.hitRate}%`}）${diffPart}`,
      tone:
        pt.comparableWithPrev && (pt.net ?? 0) > 0
          ? 'good'
          : pt.comparableWithPrev && (pt.net ?? 0) < 0
            ? 'danger'
            : 'neutral',
      rid: pt.rid,
    })
  }

  // 时间轴保留历史自检，官网进度只统计与当前企业档案域名匹配的记录。
  const websiteHost = normalizeHost(project(ctx).website)
  const audits = ctx.db.all<{
    id: string
    url: string
    passed: number
    total: number
    blocked: number
    created: number
  }>(
    'SELECT id, url, passed, total, blocked, created FROM website_audits WHERE pid=? ORDER BY created DESC, rowid DESC',
    ctx.pid,
  )
  const officialAudits = audits.filter((a) => urlMatchesHost(a.url, websiteHost))
  for (const a of audits.slice(0, 12)) {
    const score = a.total > 0 ? Math.round((a.passed / a.total) * 100) : 0
    const official = urlMatchesHost(a.url, websiteHost)
    events.push({
      id: `audit:${a.id}`,
      kind: 'audit',
      timestamp: a.created,
      title: official
        ? `官网 GEO 可读性自检（${a.blocked ? '被拦截' : `${score} 分`}）`
        : '页面自检（域名与当前档案不符，未计入官网进度）',
      summary: `通过 ${a.passed}/${a.total} 项结构化体检 · ${a.url}`,
      tone: !official ? 'neutral' : a.blocked || score < 60 ? 'danger' : score >= 80 ? 'good' : 'warn',
      url: a.url,
    })
  }

  const snapshot = releasesBefore(ctx.pid, Date.now() + 1)
  const releases = ctx.db.all<{
    id: string
    url: string
    channel: string
    published: number
    result: string | null
    title: string
  }>(
    `SELECT r.id, r.url, r.channel, r.published, r.result, v.title
     FROM (${snapshot.sql}) r JOIN versions v ON v.id = r.versionId AND v.pid = r.pid
     ORDER BY r.published DESC, r.id DESC LIMIT 12`,
    ...snapshot.params,
  )
  for (const rel of releases) {
    events.push({
      id: `release:${rel.id}`,
      kind: 'release',
      timestamp: rel.published,
      title: `人工发布登记 · ${rel.channel}（${rel.result || '待核验'}）`,
      summary: rel.title,
      tone: rel.result === '通过' ? 'good' : 'neutral',
      url: rel.url,
    })
  }

  events.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))
  const actionTimeline = events.slice(-30)
  const latestSummary = view?.current.summary

  return {
    entry: activeEntry,
    latestAuditBlocked: Boolean(officialAudits[0]?.blocked),
    auditCount: officialAudits.length,
    entriesAvailable,
    timeline,
    latestRid: view?.current.id ?? null,
    baselineComparable: view?.cumulative.comparable ?? 0,
    prevRid: view?.previous?.id ?? null,
    gainedItems,
    lostItems,
    persistentGaps,
    keptCount: latestSummary?.kept ?? 0,
    incomparableCount: latestSummary?.incomparable ?? 0,
    netChange: latestSummary?.net ?? null,
    actionTimeline,
  }
}
