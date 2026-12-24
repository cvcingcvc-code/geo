import { z } from 'zod'
import { type Ctx, operations } from '../auth'
import { ensure, uid } from '../db'
import { platforms, validCount, type Platform } from '../../shared/coverage'
import {
  normalizeHost,
  officialSiteCitationRate,
  urlMatchesHost,
  validateLeadDraft,
  type MonitoringFrequency,
  type OfficialCitationSample,
} from '../../shared/diagnosis'
import { cleanBody } from '../../shared/monitor'
import { competition } from './competition'
import { forEachPermitted } from './cockpit'
import { project } from './enterprise'
import { readRows, round } from './rounds'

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
  created: number
}

export function submitLead(ctx: Ctx, body: unknown): string {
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
  const id = uid('LEAD')
  ctx.db.run(
    'INSERT INTO consultation_leads(id, pid, contact, company, phone, tier, note, uid, created) VALUES(?,?,?,?,?,?,?,?,?)',
    id,
    ctx.pid,
    checked.value.contact,
    checked.value.company,
    checked.value.phone,
    checked.value.tier,
    checked.value.note,
    ctx.user.id,
    Date.now(),
  )
  return id
}

export function listLeads(ctx: Ctx): ConsultationLead[] {
  operations(ctx)
  return ctx.db.all<ConsultationLead>(
    'SELECT id, contact, company, phone, tier, note, created FROM consultation_leads WHERE pid=? ORDER BY created DESC LIMIT 100',
    ctx.pid,
  )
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
  const p = project(ctx)
  const rows = readRows(ctx, r)
  const host = normalizeHost(p.website)

  const detailsByQid = new Map<string, Map<Platform, TracePlatformDetail>>()
  const citationsByQid = new Map<string, Partial<Record<Platform, string[]>>>()
  const refMap = new Map<string, Set<string>>()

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
  const officialCitation = officialSiteCitationRate(p.website, samples)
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
    website: p.website || '',
    officialCitation,
    schedule: getDiagnosisSchedule(ctx),
    unmentionedCount: questions.filter((q) => q.result === 'NOT_FOUND').length,
    pendingCount: questions.filter((q) => q.result === 'PENDING').length,
    foundCount: questions.filter((q) => q.result === 'FOUND').length,
    questions,
    highCitationRefs,
  }
}

export type DiagnosisTrace = ReturnType<typeof diagnosisTrace>
