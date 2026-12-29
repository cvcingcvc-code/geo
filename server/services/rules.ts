import { z } from 'zod'
import { platforms, type Entry, type Platform } from '../../shared/coverage'
import {
  permissionLabels,
  ruleSchema,
  entrySchema,
  byPlatform,
  type Policy,
  type Policies,
} from '../../shared/monitor'
import { allow, type Ctx } from '../auth'
import { ensure, json, day } from '../db'
export function entryAllowed(ctx: Ctx, entry: Entry) {
  ensure(
    ctx.db.realm === 'demo' ? entry === 'demo' : ['app', 'web', 'api'].includes(entry),
    '该入口不属于本环境',
    403,
  )
}
export function restricted(entry: Entry, platform: Platform, rule: Policy): Policy {
  if (entry === 'api' && platform === 'yuanbao' && process.env.ALLOW_YUANBAO_RETENTION !== 'true')
    return {
      ...rule,
      retain: false,
      display: false,
      stats: false,
      export: false,
      analyze: false,
      attachment: false,
      paid: false,
    }
  return rule
}
export function policies(ctx: Ctx, entry: Entry): Policies {
  entryAllowed(ctx, entry)
  if (entry === 'demo')
    return byPlatform(() =>
      ruleSchema.parse({
        capture: true,
        retain: true,
        display: true,
        stats: true,
        export: true,
        analyze: true,
        onsite: true,
        attachment: true,
        basis: '仅限隔离演示用合成数据',
        days: 365,
      }),
    )
  const rules = ctx.db.all<{ platform: Platform; config: string }>(
    'SELECT platform,config FROM rules WHERE pid=? AND entry=?',
    ctx.pid,
    entry,
  )
  return byPlatform((p) =>
    restricted(entry, p, ruleSchema.parse(JSON.parse(rules.find((r) => r.platform === p)?.config || '{}'))),
  )
}
export function intersect(frozen: Policy, current: Policy): Policy {
  const rule = { ...frozen, days: Math.min(frozen.days, current.days) }
  for (const k of Object.keys(permissionLabels) as (keyof typeof permissionLabels)[])
    rule[k] = current[k] && frozen[k]
  if (current.unitCents !== frozen.unitCents) rule.paid = false
  return rule
}
export function saveRule(ctx: Ctx, body: unknown) {
  allow(ctx, 'admin')
  ensure(ctx.db.realm === 'demo' || ctx.user.admin === 1, '需平台管理员确认供应商授权和留存范围', 403)
  const { entry, platform, config } = z
    .object({ entry: entrySchema, platform: z.enum(platforms), config: ruleSchema })
    .parse(body)
  entryAllowed(ctx, entry)
  ensure(entry !== 'demo', '演示授权固定，不会访问真实服务')
  ensure(config.basis.length >= 4, '请注明授权依据、授权范围和使用地域')
  if (config.paid)
    ensure(
      entry === 'api' &&
        config.unitCents !== null &&
        config.capture &&
        config.retain &&
        config.display &&
        config.stats,
      '付费调用前需核准单次费用上界与证据权限',
    )
  const previous = policies(ctx, entry)[platform]
  const limited = restricted(entry, platform, config)
  ensure(json(config) === json(limited), '元宝 API 未核准留存，默认禁止保存、分析、展示和导出')
  const { pid, db, user } = ctx
  db.run(
    'INSERT INTO rules VALUES(?,?,?,?,?,?) ON CONFLICT(pid,entry,platform) DO UPDATE SET config=excluded.config,updated=excluded.updated,uid=excluded.uid',
    pid,
    entry,
    platform,
    json(config),
    Date.now(),
    user.id,
  )
  const affected =
    'SELECT c.id FROM cells c JOIN rounds r ON r.id=c.rid WHERE c.pid=? AND r.entry=? AND c.platform=?'
  db.run(
    'UPDATE attempts SET expires=min(expires,observed+?) WHERE cell IN (' + affected + ')',
    config.days * day,
    pid,
    entry,
    platform,
  )
  const now = Date.now()
  const expired =
    'SELECT id FROM attempts WHERE cell IN (' + affected + ') AND purged IS NULL AND (expires<=? OR ?=0)'
  const keys = [pid, entry, platform, now, Number(config.retain)]
  if (!config.attachment)
    db.run(
      'DELETE FROM attachments WHERE attempt IN (SELECT id FROM attempts WHERE cell IN (' + affected + '))',
      pid,
      entry,
      platform,
    )
  db.run('DELETE FROM attachments WHERE attempt IN (' + expired + ')', ...keys)
  db.run(
    "UPDATE revisions SET reason='留存授权结束，复核说明已移除' WHERE attempt IN (" + expired + ')',
    ...keys,
  )
  db.run('UPDATE attempts SET purged=?,proof=NULL,digest=NULL WHERE id IN (' + expired + ')', now, ...keys)
  // 策略收紧后立即隐藏该入口的历史包，阻止正在生成的旧版本回写。
  if (
    config.days < previous.days ||
    (['capture', 'display', 'retain', 'export', 'analyze', 'stats'] as const).some(
      (key) => previous[key] && !limited[key],
    )
  ) {
    // 已汇总和尚待重试的任务保留原定时间，移除旧口径摘要。生成时会按最新授权重算。
    db.run(
      `UPDATE delivery_runs SET summary='{}',updated=?
       WHERE pid=? AND entry=? AND status IN ('summarized','failed') AND summary<>'{}'`,
      now,
      pid,
      entry,
    )
    db.run(
      `UPDATE delivery_runs SET status='failed',attempts=3,updated=?,lease=NULL,note='证据授权已变更，请按最新授权重新生成',summary='{}'
       WHERE pid=? AND entry=? AND status IN ('ready','building')`,
      now,
      pid,
      entry,
    )
  }
  return entry + '-' + platform
}
