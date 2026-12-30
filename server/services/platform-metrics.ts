import { z } from 'zod'
import { allow, type Ctx } from '../auth'
import { ensure, sha } from '../db'
import { entries, platforms, platformNames, type Platform } from '../../shared/coverage'
import { recommendation } from '../../shared/cockpit'
import { cleanBody, readable, type Round } from '../../shared/monitor'
import { leading } from '../../shared/questions'
import { forEachPermitted } from './cockpit'
import { competition } from './competition'
import { capturedRule, readRows, round, roundList } from './rounds'
import { assertEntitlement } from './membership'
import { formatDate, safeCSV } from './reports'
import { intersect, policies } from './rules'

const selection = z.array(z.enum(platforms)).min(1).max(platforms.length)
function rate(value: number, denominator: number, available = true) {
  return {
    numerator: available && denominator ? value : null,
    denominator: available ? denominator : null,
    ratio: available && denominator ? value / denominator : null,
  }
}
function host(url: string) {
  if (!URL.canParse(url)) return ''
  const parsed = new URL(url)
  return /^https?:$/.test(parsed.protocol) ? parsed.hostname.toLowerCase().replace(/^www\./, '') : ''
}

// 只记直指品牌的明确反对。问题、泛化风险、未识别的观点均留作待复核。
function negative(body: string, match: string) {
  const name = match.normalize('NFKC').trim().toLowerCase()
  if (!name) return false
  return cleanBody(body)
    .toLowerCase()
    .split(/[\n。！!；;]/)
    .some((part) => {
      const prefix = part.trim().match(/^(?:不推荐|不建议选择|不要选择|慎选|避免选择)\s*[:：]?\s*/)
      if (!prefix || /[?？]/.test(part)) return false
      const rest = part.trim().slice(prefix[0].length)
      return rest.startsWith(name) && /^(?:$|[\s,，、:：()（）])/.test(rest.slice(name.length))
    })
}
function observations(
  ctx: Ctx,
  r: Round,
  selected: Platform[],
  includeCompetition: boolean,
  mode: 'internal' | 'export' = 'internal',
) {
  const rows = readRows(ctx, r, mode).filter((row) => !leading(row.text, r.entity))
  if (r.sealed) {
    const index = ctx.db.one<{ manifest: string; digest: string }>(
      'SELECT manifest,digest FROM reports WHERE pid=? AND rid=?',
      ctx.pid,
      r.id,
    )
    ensure(sha(index.manifest) === index.digest, '封存索引已变化，请重新复核', 409)
    // 页面、补充报告以及复测使用同一份冻结索引。撤权和过期只缩小可读范围，
    // 仍可读的样本不得悄然改用另一次尝试或另一项判定。
    const frozen = JSON.parse(index.manifest) as {
      rid: string
      bank: string
      signature: string
      rows: {
        qid: string
        cells: Record<Platform, string>
        attempts: Record<Platform, string | null>
      }[]
    }
    ensure(
      frozen.rid === r.id && frozen.bank === r.bank && frozen.signature === r.signature,
      '封存索引与轮次不符，请重新复核',
      409,
    )
    const locked = new Map(frozen.rows.map((item) => [item.qid, item]))
    for (const row of rows) {
      const item = locked.get(row.qid)
      ensure(item, '封存索引缺少对应题目，请重新复核', 409)
      for (const p of selected) {
        const meta = row.meta[p]
        if (meta.limited || meta.expired) continue
        ensure(
          item.attempts[p] === meta.selected && (!meta.available || item.cells[p] === row.cells[p]),
          '封存索引与选中样本或判定不符，请重新复核',
          409,
        )
      }
    }
  }
  const site = host(r.entity.website)
  const wanted = new Set(selected)
  const current = policies(ctx, r.entry)
  const channel = r.entry === 'demo' ? '模拟数据' : r.entry === 'api' ? '官方直连' : '人工提交'
  // 只检查最终选中的一次，失败不被当作未提及。离线协议测试不能进入官方直连口径。
  const retained = new Set<string>()
  const failed = new Set<string>()
  const records = ctx.db.all<{ id: string; platform: Platform; policy: string; failure: number }>(
    `SELECT a.id,c.platform,a.policy,
       CASE WHEN json_valid(a.proof) THEN json_extract(a.proof,'$.public.error')
         IN ('timeout','broken','failed','rate') ELSE 0 END AS failure
     FROM attempts a
     JOIN cells c ON c.pid=a.pid AND c.selected=a.id AND c.id=a.cell
     WHERE c.pid=? AND c.rid=? AND a.channel=? AND a.purged IS NULL AND a.expires>?
     AND a.observed BETWEEN ? AND ? AND a.proof IS NOT NULL AND proof_ok(a.proof,a.digest)`,
    ctx.pid,
    r.id,
    channel,
    Date.now(),
    Math.max(r.created, r.starts),
    Math.min(r.ends, r.sealed ?? Date.now()),
  )
  for (const item of records) {
    const p = item.platform
    if (!wanted.has(p)) continue
    const allowed = capturedRule(intersect(r.config.rules[p], current[p]), item.policy)
    if (mode === 'export' && !allowed.export) continue
    if (allowed.analyze && readable(allowed)) {
      retained.add(item.id)
      if (item.failure) failed.add(item.id)
    }
  }
  const competitor = includeCompetition && ctx.role !== 'customer' ? competition(ctx, r.id) : null
  const rivalAnswers = new Set<string>()
  for (const score of competitor?.scores ?? []) {
    for (const match of score.matches) {
      for (const item of match.signals) rivalAnswers.add(match.qid + ':' + item.platform)
    }
  }
  const questions = new Map(
    rows.map((row) => [row.qid, { text: row.text, valid: 0, mentions: 0, first: Infinity, last: 0 }]),
  )
  let actual = 0
  let failures = 0
  for (const row of rows) {
    for (const p of selected) {
      const id = row.meta[p].selected
      if (id && retained.has(id)) actual++
      if (id && failed.has(id)) failures++
    }
  }
  let valid = 0
  let mentions = 0
  let recommended = 0
  let opposed = 0
  let official = 0
  let external = 0
  let citationSamples = 0
  let rivals = 0
  let eligibleForRivals = 0
  let first = Infinity
  let last = 0
  forEachPermitted(ctx, r, mode, rows, ({ row, platform, proof, match, observed }) => {
    const meta = row.meta[platform]
    if (!wanted.has(platform) || !meta.selected || !retained.has(meta.selected)) return
    if (proof.ambiguous && !meta.reviewed) return
    const question = questions.get(row.qid)!
    question.valid++
    question.first = Math.min(question.first, observed)
    question.last = Math.max(question.last, observed)
    first = Math.min(first, observed)
    last = Math.max(last, observed)
    valid++
    if (row.cells[platform] === 'HIT') {
      mentions++
      question.mentions++
      if (!meta.risk && recommendation(proof.body, match)) recommended++
      else if (negative(proof.body, match)) opposed++
    }
    if (!proof.ambiguous) {
      eligibleForRivals++
      if (rivalAnswers.has(row.qid + ':' + platform)) rivals++
    }
    const hosts = proof.citations.map(host).filter(Boolean)
    const owned = (domain: string) => domain === site || domain.endsWith('.' + site)
    if (r.entry !== 'api' || platform !== 'doubao' || hosts.length > 0) citationSamples++
    if (site && hosts.some(owned)) official++
    if (site && hosts.some((domain) => !owned(domain))) external++
  })
  const planned = rows.length * selected.length
  return {
    questions,
    planned,
    actual,
    valid,
    pending: planned - valid,
    misses: valid ? valid - mentions : null,
    failures: actual ? failures : null,
    earliest: valid ? first : null,
    latest: valid ? last : null,
    rates: {
      valid: rate(valid, actual),
      mention: rate(mentions, valid),
      recommended: rate(recommended, valid),
      official: rate(official, citationSamples, !!site),
      external: rate(external, citationSamples, !!site),
      competitor: rate(rivals, eligibleForRivals, !!competitor?.scores.length),
    },
    tone: { positive: recommended, negative: opposed, unclassified: mentions - recommended - opposed },
  }
}

function mismatch(r: Round, prev: Round | undefined, selected: Platform[]) {
  if (!r.sealed || r.scope !== 'formal') return '仅已封存的正式轮次可以比较'
  if (!prev) return '尚无同入口的已封存上轮'
  if (r.bank !== prev.bank || r.version !== prev.version) return '题库版本或企业主体不同'
  const a = r.config
  const b = prev.config
  if (a.region !== b.region || a.strategy !== b.strategy) return '地区或搜索策略不同'
  if (a.rule !== b.rule || a.params !== b.params || a.retries !== b.retries) return '采样参数或判定规则不同'
  if (!a.models || /未知|待确认|待核|不详/.test(a.models)) return '模型版本未确认'
  if (a.models !== b.models) return '记录的模型版本不同'
  if (r.entry === 'api' && selected.some((p) => !a.provider?.[p] || a.provider[p] !== b.provider?.[p]))
    return '所选平台的接口配置不同或缺失'
  return ''
}
function change(
  ctx: Ctx,
  r: Round,
  selected: Platform[],
  now: ReturnType<typeof observations>['questions'],
  mode: 'internal' | 'export' = 'internal',
) {
  const previous = roundList(ctx).find(
    (x) => x.scope === 'formal' && x.entry === r.entry && x.no < r.no && x.sealed,
  )
  const reason = mismatch(r, previous, selected)
  const before = !reason && previous ? observations(ctx, previous, selected, false, mode).questions : null
  let comparable = 0
  let gained = 0
  let lost = 0
  for (const [id, item] of now) {
    const prior = before?.get(id)
    if (!prior || prior.text !== item.text || prior.last > item.first) continue
    if (item.valid !== selected.length || prior.valid !== selected.length) continue
    comparable++
    if (!prior.mentions && item.mentions) gained++
    if (prior.mentions && !item.mentions) lost++
  }
  return {
    previous: previous?.no ?? null,
    reason: reason || (comparable ? '' : '没有两轮证据完整且采样顺序一致的相同问题'),
    comparable,
    incomparable: now.size - comparable,
    gained: comparable ? gained : null,
    lost: comparable ? lost : null,
    net: comparable ? gained - lost : null,
  }
}

function billing(ctx: Ctx, r: Round, selected: Platform[], valid: number, planned: number) {
  if (r.entry !== 'api' || !['admin', 'operator'].includes(ctx.role)) return null
  const { db, pid } = ctx
  const totals = db.one<{ calls: number; pending: number; cents: number | null }>(
    `SELECT count(*) calls,count(*)-count(s.job) pending,sum(s.cents) cents FROM costs k
     JOIN jobs j ON j.pid=k.pid AND j.id=k.job AND j.kind='detection'
     JOIN cells c ON c.pid=j.pid AND c.id=j.cell
     LEFT JOIN settlements s ON s.job=k.job AND s.pid=k.pid
     WHERE k.pid=? AND c.rid=? AND c.platform IN (${selected.map(() => '?').join(',')})`,
    pid,
    r.id,
    ...selected,
  )
  const actualCents = totals.pending ? null : totals.cents
  const hasReport = !!(
    r.sealed &&
    r.scope === 'formal' &&
    valid > 0 &&
    valid === planned &&
    db.get('SELECT 1 FROM reports WHERE pid=? AND rid=?', pid, r.id)
  )
  return {
    calls: totals.calls,
    pending: totals.pending,
    actualCents,
    perReportCents: hasReport ? actualCents : null,
  }
}
export function platformMetrics(ctx: Ctx, rid: string, requested: Platform[]) {
  allow(ctx, 'admin', 'operator', 'reviewer', 'customer')
  const valid = selection.parse(requested)
  const selected = platforms.filter((p) => valid.includes(p))
  ensure(selected.length === valid.length, '平台不得重复')
  const r = round(ctx, rid)
  if (ctx.role === 'customer') ensure(r.sealed && r.scope === 'formal', '只可查看已封存的正式轮次', 403)
  const { questions, ...stats } = observations(ctx, r, selected, true)
  return {
    rid: r.id,
    no: r.no,
    selected,
    scope: r.scope,
    entry: r.entry,
    starts: r.starts,
    ends: r.ends,
    version: r.version,
    region: r.config.region,
    models: r.config.models,
    strategy: r.config.strategy,
    ...stats,
    delta: change(ctx, r, selected, questions),
    billing: billing(ctx, r, selected, stats.valid, stats.planned),
  }
}
export type PlatformMetricsData = ReturnType<typeof platformMetrics>

// 补充报告只含已授权的汇总。与正式四平台报告共用封存、导出和权益约束。
export function platformReport(ctx: Ctx, rid: string, requested: Platform[]) {
  allow(ctx, 'admin', 'operator', 'customer')
  assertEntitlement(ctx, 'download')
  const list = selection.parse(requested)
  const selected = platforms.filter((p) => list.includes(p))
  ensure(selected.length === list.length, '平台不得重复')
  const r = round(ctx, rid)
  ensure(r.scope === 'formal' && r.sealed, '只能导出已封存的正式轮次', 403)
  const scope = policies(ctx, r.entry)
  for (const p of selected) {
    const permitted = intersect(r.config.rules[p], scope[p])
    ensure(permitted.export && permitted.analyze && readable(permitted), '所选平台缺少分析或导出权限', 403)
  }
  const stats = observations(ctx, r, selected, false, 'export')
  ensure(stats.valid > 0, '暂无可授权导出的有效样本', 409)
  const delta = change(ctx, r, selected, stats.questions, 'export')
  const rate = (name: string, v: typeof stats.rates.valid) => [
    name,
    v.numerator === null || !v.denominator
      ? null
      : (Math.round((v.numerator * 10000) / v.denominator) / 100).toFixed(2) + '%',
    v.numerator,
    v.denominator,
  ]
  return safeCSV([
    ['按平台补充报告', '仅限所选平台，不替代四平台验收，不代表销售增长'],
    ['企业', r.entity.name],
    ['平台', selected.map((p) => platformNames[p]).join('、')],
    ['检测入口', entries[r.entry]],
    ['搜索策略', r.config.strategy],
    ['模型版本', r.config.models],
    ['地区', r.config.region],
    ['轮次及题库版本', r.no, r.version],
    ['观测时段（北京时间）', formatDate(stats.earliest), formatDate(stats.latest)],
    ['统计口径', '仅限获准分析和导出的自然曝光问题。空值表示不可判定。'],
    ['指标', '数值', '分子', '分母'],
    ['计划检测数', stats.planned],
    ['可复核实际检测数', stats.actual],
    ['有效回答数', stats.valid],
    ['有效未提及', stats.misses],
    ['待核实或未采样', stats.pending],
    ['其中明确请求失败', stats.failures],
    ['失败口径', '仅统计超时、限流、响应中断和调用失败。未采样不计失败。'],
    rate('检测有效率', stats.rates.valid),
    rate('自然提及率', stats.rates.mention),
    rate('明确推荐率', stats.rates.recommended),
    rate('官网引用率', stats.rates.official),
    rate('第三方引用率', stats.rates.external),
    ['直接反对数', stats.tone.negative],
    ['倾向未判定数', stats.tone.unclassified],
    ['比较基线轮次', delta.previous],
    ['比较说明', delta.reason || '同题、同条件、同一组平台'],
    ['可比题数', delta.comparable],
    ['不可比题数', delta.incomparable],
    ['新增覆盖', delta.gained],
    ['丢失覆盖', delta.lost],
    ['净增覆盖', delta.net],
  ])
}
