import { z } from 'zod'
import { type Platform, platforms, platformNames, results, type Result } from '../../shared/coverage'
import { type Round, readable } from '../../shared/monitor'
import { required } from '../../shared/project'
import { customer, type Ctx } from '../auth'
import { ensure, Problem } from '../db'
import { configured, providerFingerprint } from '../adapters'
import { checkCeiling } from '../spending'
import { assertEntitlement } from './membership'
import { sameContentConfig } from '../../shared/content-comparison'
import { forEachPermitted } from './cockpit'
import { readRows, round } from './rounds'
import { intersect, policies } from './rules'

type Approval = { platform: Platform; signed: number; rid: string; bank: string; signature: string }

// 复测从已关联的发布提醒追溯到签认的原轮，运营不能借建轮或更换题库重选平台。
export function contentScope(ctx: Ctx, r: Round) {
  let source = r
  const descendants: Round[] = []
  while (source.config.reminder) {
    const parent = ctx.db.one<{ rid: string }>(
      'SELECT rid FROM reminders WHERE pid=? AND id=?',
      ctx.pid,
      source.config.reminder,
    )
    const previous = round(ctx, parent.rid)
    ensure(previous.no < source.no && previous.sealed, '复测依据不一致')
    descendants.push(source)
    source = previous
  }
  const signed = ctx.db.get<Approval>(
    'SELECT platform,signed,rid,bank,signature FROM content_signoffs WHERE pid=? AND rid=?',
    ctx.pid,
    source.id,
  )
  ensure(
    descendants.every((x) => sameContentConfig(source, x, signed?.platform)),
    '复测依据不一致',
  )
  if (!signed) return null
  ensure(source.signature === signed.signature && source.bank === signed.bank, '签认的轮次或题库已变化')
  return { platform: signed.platform, signed: signed.signed, source: signed.rid, bank: signed.bank }
}
export function contentPlatforms(ctx: Ctx, r: Round): readonly Platform[] {
  const scope = contentScope(ctx, r)
  return scope ? [scope.platform] : platforms
}
function available(ctx: Ctx, r: Round) {
  if (r.sealed || r.scope !== 'formal' || r.config.reminder || r.ends <= Date.now())
    return '仅普通正式轮次可在首次采样前签认'
  if (!r.config.models || /未知|待确认|待核|不详/.test(r.config.models))
    return '需在建轮时登记明确的模型版本'
  if (
    ctx.db.get(
      `SELECT 1 FROM cells c WHERE c.pid=? AND c.rid=? AND (
        EXISTS(SELECT 1 FROM attempts a WHERE a.pid=c.pid AND a.cell=c.id)
        OR EXISTS(SELECT 1 FROM jobs j WHERE j.pid=c.pid AND j.cell=c.id)
      ) LIMIT 1`,
      ctx.pid,
      r.id,
    )
  )
    return '已有采样或检测任务，不能事后选择平台'
  return ''
}
// 此处只做静态准入与当前额度检查。执行时队列仍需重查授权、余额和预占。
function canSignApi(ctx: Ctx, r: Round, p: Platform, unitCents: number | null) {
  if (ctx.db.realm !== 'live' || process.env.ALLOW_DETECTION !== 'true' || !configured(p)) return false
  if (!unitCents || unitCents < 0 || r.config.provider?.[p] !== providerFingerprint(p)) return false
  if (p === 'doubao' && (r.config.strategy !== '强制搜索' || process.env.DOUBAO_TERMS_CONFIRMED !== 'true'))
    return false
  if (p === 'yuanbao' && process.env.ALLOW_YUANBAO_RETENTION !== 'true') return false
  if ((p === 'yuanbao' || p === 'deepseek') && r.config.strategy !== '自然触发') return false
  if (
    !ctx.db.get(
      'SELECT 1 FROM limits WHERE pid=? AND active=1 AND maxCalls>0 AND accountCalls>0 AND maxCents>=? AND accountCents>=?',
      ctx.pid,
      unitCents,
      unitCents,
    )
  )
    return false
  const cell = ctx.db.get<{ id: string }>(
    'SELECT id FROM cells WHERE pid=? AND rid=? AND platform=? LIMIT 1',
    ctx.pid,
    r.id,
    p,
  )
  if (!cell) return false
  try {
    checkCeiling(ctx.db, 'detection', unitCents, Math.max(Date.now(), r.starts))
    assertEntitlement(ctx, 'detection', cell.id)
  } catch (error) {
    if (error instanceof Problem) return false
    throw error
  }
  return true
}
export function contentScopeState(ctx: Ctx, r: Round | null) {
  if (!r) return null
  const scope = contentScope(ctx, r)
  const blocked = scope ? '已签认' : available(ctx, r)
  const current = blocked ? null : policies(ctx, r.entry)
  const options = platforms.filter((p) => {
    if (!current) return false
    const policy = intersect(r.config.rules[p], current[p])
    if (!policy.analyze || !readable(policy)) return false
    if (r.entry !== 'api') return true
    return policy.paid && canSignApi(ctx, r, p, policy.unitCents)
  })
  const items =
    scope && (r.sealed || ctx.role !== 'customer')
      ? contentRows(ctx, r).map(({ qid, result, description, risk }) => ({
          qid,
          result,
          description,
          risk,
        }))
      : []
  return { scope, blocked, options, items }
}
export function signContent(ctx: Ctx, body: unknown) {
  customer(ctx)
  const input = z
    .strictObject({
      rid: required(),
      platform: z.enum(platforms),
      accepted: z.literal(true),
      version: z.literal('content-v1'),
    })
    .parse(body)
  const r = round(ctx, input.rid)
  const state = contentScopeState(ctx, r)!
  ensure(!state.blocked, state.blocked, 409)
  ensure(state.options.includes(input.platform), '该平台的分析授权或检索策略不满足要求')
  ctx.db.run(
    'INSERT INTO content_signoffs(rid,pid,platform,bank,signature,version,signer,signed) VALUES(?,?,?,?,?,?,?,?)',
    r.id,
    ctx.pid,
    input.platform,
    r.bank,
    r.signature,
    input.version,
    ctx.user.id,
    Date.now(),
  )
  return r.id
}

// 仅投影内容工作台。正式矩阵、合同分母和四平台报告保持不变。
export function contentRows(
  ctx: Ctx,
  r: Round,
  qid?: string,
  visit?: Parameters<typeof forEachPermitted>[4],
) {
  const rows = readRows(ctx, r, 'internal', qid)
  const scope = contentScope(ctx, r)
  const chosen: readonly Platform[] = scope ? [scope.platform] : platforms
  const valid = new Set<string>()
  const channel = r.entry === 'demo' ? '模拟数据' : r.entry === 'api' ? '官方直连' : '人工提交'
  const matching = new Set(
    ctx.db
      .all<{ id: string }>(
        `SELECT a.id FROM attempts a JOIN cells c ON c.pid=a.pid AND c.id=a.cell AND c.selected=a.id
       WHERE c.pid=? AND c.rid=? AND a.channel=?` + (qid ? ' AND c.qid=?' : ''),
        ctx.pid,
        r.id,
        channel,
        ...(qid ? [qid] : []),
      )
      .map((x) => x.id),
  )
  forEachPermitted(ctx, r, 'internal', rows, (sample) => {
    const { row, platform, proof } = sample
    const meta = row.meta[platform]
    if (!chosen.includes(platform) || !meta.selected || !matching.has(meta.selected)) return
    if (scope && (r.bank !== scope.bank || !meta.observed || meta.observed < scope.signed)) return
    if (proof.ambiguous && !meta.reviewed) return
    valid.add(meta.selected)
    visit?.(sample)
  })
  return rows.map((row) => {
    const eligible = chosen.filter((p) => valid.has(row.meta[p].selected || ''))
    const missing = chosen.length - eligible.length
    const result: Result = eligible.some((p) => row.cells[p] === 'HIT')
      ? 'FOUND'
      : missing
        ? 'PENDING'
        : 'NOT_FOUND'
    const description = scope
      ? platformNames[scope.platform] +
        '独立内容口径 · ' +
        (result === 'NOT_FOUND' ? '未提及' : results[result])
      : results[result]
    return {
      ...row,
      result,
      missing,
      chosen,
      eligible,
      description,
      platform: scope?.platform ?? null,
      risk: eligible.some((p) => row.meta[p].risk),
      available: eligible.length > 0,
    }
  })
}
