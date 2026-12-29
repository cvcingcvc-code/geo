import { assertEntitlement } from './membership'
import { briefFor, periodSchema, periods } from './brief'
import { registerChinese } from './chinese-font'
import { releasesBefore } from './release-state'
import { stringify } from 'csv-stringify/sync'
import { zipSync, strToU8 } from 'fflate'
import { z } from 'zod'
import { activeFilter, emptyFilter, filterRows, type Filter } from '../../shared/filter'
import {
  changes,
  entries,
  platformNames,
  platforms,
  results,
  summarize,
  verdicts,
} from '../../shared/coverage'
import { required } from '../../shared/project'
import { byPlatform, type Proof } from '../../shared/monitor'
import { canExportAttempt, matrix, round, roundList } from './rounds'
import { intersect, policies } from './rules'
import { operations, type Ctx } from '../auth'
import { ensure, uid, day, json, sha } from '../db'

export const formatDate = (v: number | null) =>
  v ? new Date(v + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : '—'
export function safeCSV(rows: unknown[][]) {
  const safe = rows.map((row) =>
    row.map((v) =>
      typeof v === 'string' && /^(?:[\p{Z}\s\p{Cf}]*[=+\-@＝＋－＠]|[\t\r\n])/u.test(v) ? "'" + v : v,
    ),
  )
  return stringify(safe, { bom: true, record_delimiter: 'windows' })
}
export function exportData(
  ctx: Ctx,
  rid: string,
  query: Partial<Filter> & { period?: string },
  cutoff?: number,
) {
  const { db, pid } = ctx
  const r = round(ctx, rid),
    all = roundList(ctx)
  const f = { ...emptyFilter }
  for (const k of Object.keys(f) as (keyof Filter)[])
    if (query[k]) f[k] = z.string().max(500).parse(query[k])
  const draw = f.draw
    ? db.one<{ qids: string; seed: string }>(
        'SELECT qids,seed FROM draws WHERE pid=? AND rid=? AND id=?',
        pid,
        rid,
        f.draw,
      )
    : null
  const actual = matrix(ctx, r, 'export', all)
  const filtered = activeFilter(f)
  const sample = draw ? (JSON.parse(draw.qids) as string[]) : undefined
  // 权限降级不能把屏幕外的其他问题带入筛选报告。
  const available = filterRows(actual, f, sample)
  const visible =
    filtered && actual.some((x) => platforms.some((p) => x.meta[p].limited))
      ? new Set(filterRows(matrix(ctx, r, 'internal', all), f, sample).map((x) => x.qid))
      : null
  const rows = visible ? available.filter((x) => visible.has(x.qid)) : available
  // 合同缺口取整轮入选数。筛选只改变本次明细和有效采样的分母。
  const contract =
    r.scope === 'formal'
      ? { included: actual.length, target: r.target, gap: Math.max(0, r.target - actual.length) }
      : null
  const summary = { ...summarize(rows, r.target), gap: contract?.gap ?? 0 }
  const seal = r.sealed
    ? db.one<{ manifest: string; digest: string }>(
        'SELECT manifest,digest FROM reports WHERE pid=? AND rid=?',
        pid,
        rid,
      )
    : null
  if (seal) ensure(sha(seal.manifest) === seal.digest, '封存索引校验失败，请联系审核人复查', 409)
  const { entity, entry, config } = r
  const simulated = entry === 'demo' ? '模拟数据，非平台实测' : ''
  const limited = actual.some((x) => platforms.some((p) => x.meta[p].limited))
  const period = periodSchema.parse(query.period)
  const time = r.sealed || Date.now()
  const brief = briefFor(ctx, r, all, rows, period, cutoff ?? time + 1, filtered, cutoff !== undefined)
  const since = brief.start
  const trend =
    period === 'round'
      ? []
      : all
          .filter(
            (x) =>
              x.scope === r.scope &&
              x.entry === entry &&
              x.sealed &&
              x.no <= r.no &&
              x.sealed <= time &&
              x.sealed >= since,
          )
          .map((x) => {
            const list = matrix(ctx, x, 'export', all)
            return { no: x.no, version: x.version, created: x.sealed, ...summarize(list, x.target) }
          })
  const scope = filtered
    ? '筛选明细 ' + rows.length + ' / ' + actual.length + ' 条'
    : '全部 ' + actual.length + ' 条'
  const title = [
    entity.name,
    entries[entry],
    r.scope === 'explore' ? '探索批次（不作验收）' : '检索覆盖',
    cutoff !== undefined && period === 'month' ? '客户月报（自然月）' : periods[period],
  ].join(' · ')
  const stamp = [
    simulated,
    r.sealed ? '已封存' : '进行中 · 非封存结果',
    scope,
    limited ? '含受限项，已按导出权限隐藏并重算' : '',
  ]
    .filter(Boolean)
    .join('  |  ')
  return {
    title,
    scheduled: cutoff !== undefined,
    brief,
    stamp,
    limited,
    filtered,
    scope,
    contract,
    summary,
    rows,
    trend,
    sealDigest: seal?.digest ?? null,
    round: r,
    filter: f,
    seed: draw?.seed,
    context: `第 ${r.no} 轮 · 题库 V${r.version} · ${formatDate(r.starts)} 至 ${formatDate(r.ends)} · ${config.region} · ${config.strategy} · ${config.models}`,
  }
}
export type ExportData = ReturnType<typeof exportData>
export function csvFor(d: ExportData) {
  return safeCSV([
    [
      '问题ID',
      '自然问句',
      '主题',
      ...Object.values(platformNames),
      '独立结论',
      '待核次数',
      '变化',
      '事实风险',
      '服务前基线',
      '需求ID',
      '报告范围',
      '入口与项目',
      '检测配置',
      '规则版本',
      '采样编号',
    ],
    ...d.rows.map((row) => [
      row.qid,
      row.text,
      row.topic,
      ...platforms.map((p) => verdicts[row.cells[p]]),
      results[row.result],
      row.missing,
      changes[row.change],
      row.risk ? '存在负面或事实风险' : '',
      row.baseline ? results[row.baseline] : '无基线或无共同问题',
      row.demand,
      d.stamp,
      d.title,
      d.context,
      d.round.config.rule,
      d.round.id,
    ]),
  ])
}
export async function pdfFor(d: ExportData) {
  const { default: PDFDocument } = await import('pdfkit')
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 34, left: 34, right: 34, bottom: 18 },
    autoFirstPage: false,
    info: { Title: d.title, Author: '基连互动 GEO' },
  })
  const bytes: Buffer[] = []
  const output = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (buf) => bytes.push(buf))
    doc.on('error', reject)
    doc.on('end', () => resolve(Buffer.concat(bytes)))
  })
  await registerChinese(doc)
  let page = 0
  const s = d.summary
  const text = (
    value: string,
    x: number,
    y: number,
    width: number,
    size = 9,
    color = '#253d56',
    height?: number,
  ) => {
    doc.fillColor(color).fontSize(size).text(value, x, y, { width, height, ellipsis: !!height, lineGap: 1 })
  }
  let y = 0
  function header() {
    doc.addPage()
    text('基连互动  GEO    /    企业检索交付', 34, 28, 390, 10, '#087e78')
    text('第 ' + ++page + ' 页', 512, 28, 58, 9)
    text(d.title, 34, 55, 526, 15, '#152e49', 46)
    text(d.stamp, 34, 108, 526, 9, '#996117', 32)
    text(d.context, 34, 142, 526, 8, '#586c80', 28)
    doc.moveTo(34, 799).lineTo(561, 799).lineWidth(0.6).stroke('#dce5ec')
    text(
      (d.round.entry === 'demo' ? '模拟数据，非平台实测    /    ' : '') +
        (d.round.scope === 'explore' ? '探索批次    /    ' : '') +
        '第 ' +
        d.round.no +
        ' 轮    /    题库 V' +
        d.round.version +
        '    /    ' +
        (d.filtered ? '筛选明细' : '本期全量') +
        '    /    ' +
        (d.sealDigest ? '封存索引 ' + d.sealDigest.slice(0, 16) : '本轮进行中'),
      34,
      803,
      527,
      7,
      '#586c80',
      15,
    )
    y = 177
  }
  function table() {
    doc.rect(34, y, 527, 24).fill('#edf4f7')
    ;['问题', '豆包', '千问', '元宝', 'DeepSeek', '结论', '变化'].forEach((t, i) =>
      text(t, [40, 254, 297, 340, 383, 435, 501][i], y + 5, [204, 43, 43, 43, 50, 64, 58][i], 8),
    )
    y += 24
  }
  header()
  doc.roundedRect(34, y, 527, 65, 6).fill('#edf9f7')
  text(
    `已搜到 ${s.FOUND} 条    /    四平台均未搜到 ${s.NOT_FOUND} 条    /    待核实 ${s.PENDING} 条`,
    46,
    y + 8,
    501,
    12,
    '#076e68',
  )
  text(
    `有效采样 ${s.valid} / ${s.planned} 次     ${s.net === null ? '无可比问题，不报增长' : '可比 ' + s.comparable + ' 条，新增 ' + s.gained + '，丢失 ' + s.lost + '，净增 ' + s.net}`,
    46,
    y + 36,
    501,
    9,
  )
  y += 76
  if (d.contract) {
    text(
      `整轮合同进度    已纳入 ${d.contract.included} / ${d.contract.target} 条    待补 ${d.contract.gap} 条${d.filtered ? '    上方数字仅统计筛选范围' : ''}`,
      34,
      y,
      527,
      9,
    )
    y += 19
  }
  const brief = d.brief
  const notes = [
    ['交付期间', brief.scope],
    ['本期工作', brief.work],
    ['前后对比', brief.summary],
    ['接下来', brief.next],
  ]
  for (const [label, content] of notes) {
    text(label, 35, y, 64, 9, '#007569')
    doc.fontSize(9)
    const height = doc.heightOfString(content, { width: 458, lineGap: 1 })
    text(content, 102, y, 458, 9)
    y += Math.max(20, height + 7)
  }
  text(
    `判定：${d.round.config.rule}。同题跨平台只计一次。缺测不计未搜到，变化不代表发文带来的效果。`,
    34,
    y,
    527,
    8,
    '#64768d',
    28,
  )
  y += 29
  if (d.round.config.models.includes('未知')) {
    text('模型版本未知。平台调整可能影响前后比较，请结合原始记录复核。', 34, y, 527, 8, '#996117')
    y += 18
  }
  if (s.planned > s.valid) {
    text(
      `下一步    还需核实 ${s.planned - s.valid} 个采样格。${d.round.sealed ? '请逐项检查失败和受限原因，并按原问另行复测。' : '请先在本轮窗口内检查缺测原因和允许的补测次数。'}`,
      34,
      y,
      527,
      9,
    )
    y += 23
  }
  if (d.trend.length) {
    text('区间封存轮次（各轮全量分别统计）', 34, y, 525, 10)
    y += 21
    for (const t of d.trend) {
      if (y > 750) {
        header()
        text('区间封存轮次（续）', 34, y, 525, 10)
        y += 21
      }
      text(
        `第 ${t.no} 轮  /  V${t.version}  /  ${formatDate(t.created)}    已搜到 ${t.FOUND}    未搜到 ${t.NOT_FOUND}    待核实 ${t.PENDING}`,
        34,
        y,
        527,
        9,
      )
      y += 18
    }
  }
  if (y > 705) header()
  table()
  for (const item of d.rows) {
    const title = item.qid + '    ' + item.text + (item.risk ? ' · 存在负面或事实风险' : '')
    const height = Math.max(37, doc.fontSize(8).heightOfString(title, { width: 205, lineGap: 1 }) + 16)
    if (y + height > 793) {
      header()
      table()
    }
    text(title, 40, y + 7, 205, 8, item.risk ? '#b34442' : '#213953')
    platforms.forEach((p, i) =>
      text(
        verdicts[item.cells[p]],
        [254, 297, 340, 383][i],
        y + 7,
        43,
        8,
        item.cells[p] === 'HIT' ? '#068378' : '#50647c',
      ),
    )
    text(results[item.result], 435, y + 7, 64, 8)
    text(changes[item.change], 501, y + 7, 57, 8)
    y += height
    doc.moveTo(34, y).lineTo(561, y).lineWidth(0.5).stroke('#dce5ec')
  }
  doc.end()
  return output
}
export async function archiveFor(ctx: Ctx, d: ExportData, pdf?: Buffer) {
  const { db, pid } = ctx
  const { round: r } = d
  const evidence: unknown[][] = [
    [
      '问题ID',
      '平台',
      '状态',
      '采样时间',
      '尝试次数',
      '记录ID',
      '审核状态',
      '原因',
      '可回放',
      '校验值',
      '引用',
      '原始链接',
      '检索列表',
      '联网依据',
      '报告范围',
    ],
  ]
  const attempts: unknown[][] = [
    [
      '问题ID',
      '平台',
      '尝试序号',
      '记录ID',
      '途径',
      '采样时间',
      '入库时间',
      '原始判断',
      '失败或判定原因',
      '当前选中',
      '复核次数',
      '留存状态',
      '报告范围',
    ],
  ]
  const current = policies(ctx, r.entry)
  const permissions = byPlatform((p) => intersect(r.config.rules[p], current[p]))
  const records = db.sql
    .prepare(`SELECT a.id,a.seq,a.channel,a.observed,a.created,a.verdict,a.reason,a.purged,a.expires,a.policy,proof_ok(a.proof,a.digest) ok,
 (SELECT count(*) FROM revisions v WHERE v.attempt=a.id AND v.pid=a.pid) reviewed FROM attempts a WHERE pid=? AND cell=? ORDER BY seq`)
  const docs: unknown[][] = [
    [
      '问题ID',
      '需求来源',
      '原始时间',
      '去重口径',
      '选题决策',
      '核验发布链接',
      '复测日期',
      '报告范围',
      '原轮次ID',
      '决策ID',
      '决策时间',
      '公开资料缺口',
      '渠道',
      '渠道理由',
      '复测计划',
      '已选事实编号',
      '已选资料编号',
    ],
  ]
  const material = db.sql.prepare('SELECT locator,occurred,dedup FROM materials WHERE pid=? AND id=?')
  const proof = db.sql.prepare(
    'SELECT digest,proof FROM attempts WHERE pid=? AND id=? AND purged IS NULL AND expires>?',
  )
  const until = d.brief.until
  const releases = releasesBefore(pid, until)
  type Decision = {
    qid: string
    plan: string
    id: string
    rid: string
    created: number
    url: string | null
    due: number | null
  }
  const decisions = new Map<string, Decision[]>()
  for (const entry of db.all<Decision>(
    `SELECT DISTINCT d.qid,d.plan,d.id,d.rid,d.created,l.url,m.due
     FROM decisions d JOIN rounds rr ON rr.id=d.rid AND d.pid=rr.pid LEFT JOIN sections s ON s.decision=d.id
     LEFT JOIN (${releases.sql}) l ON l.versionId=s.versionId AND l.result='通过' AND l.pid=d.pid
     LEFT JOIN reminders m ON m.release=l.id AND m.pid=d.pid AND m.rid=d.rid
     WHERE d.pid=? AND d.created<? AND rr.entry=? AND rr.scope=?`,
    ...releases.params,
    pid,
    until,
    r.entry,
    r.scope,
  )) {
    const plans = decisions.get(entry.qid) ?? []
    plans.push(entry)
    decisions.set(entry.qid, plans)
  }
  for (const row of d.rows) {
    for (const p of platforms) {
      const a = row.meta[p]
      const allowed = records
        .all(pid, a.id)
        .filter(
          (log) =>
            (log.purged === null || Number(log.purged) >= Number(log.expires)) &&
            canExportAttempt(permissions[p], String(log.policy)),
        )
      for (const log of allowed) {
        const expired = log.purged || Number(log.expires) <= Date.now()
        const state = expired ? '已到期，不可回放' : log.ok ? '可核验' : '未留存或校验失败'
        attempts.push([
          row.qid,
          platformNames[p],
          log.seq,
          log.id,
          log.channel,
          formatDate(Number(log.observed)),
          formatDate(Number(log.created)),
          verdicts[String(log.verdict) as keyof typeof verdicts],
          log.reason,
          log.id === a.selected ? '是' : '否',
          log.reviewed,
          state,
          d.stamp,
        ])
      }
      const e =
        a.available && a.selected && allowed.some((log) => log.id === a.selected)
          ? proof.get(pid, a.selected, Date.now())
          : null
      const data: Proof | null =
        e && sha(String(e.proof)) === e.digest ? JSON.parse(String(e.proof)).public : null
      evidence.push([
        row.qid,
        platformNames[p],
        verdicts[row.cells[p]],
        formatDate(a.observed),
        allowed.length,
        a.selected,
        a.reviewed ? '已复核' : '未复核',
        a.reason,
        a.expired ? '已到期' : data ? '可查' : '不可查',
        data ? e?.digest : '',
        data?.citations.join(' '),
        data?.url,
        data?.search.join(' '),
        data?.network,
        d.stamp,
      ])
    }
    const m = material.get(pid, row.demand)
    const plans = decisions.get(row.qid) ?? []
    for (const rec of plans.length ? plans : [null]) {
      const plan = rec ? (JSON.parse(String(rec.plan)) as import('./content').Plan) : null
      const readable = platforms.every((p) => !row.meta[p].limited)
      docs.push([
        row.qid,
        m?.locator,
        m ? formatDate(Number(m.occurred)) : '',
        m?.dedup,
        plan?.action,
        rec?.url,
        rec?.due ? formatDate(Number(rec.due)) : '',
        d.stamp,
        rec?.rid,
        rec?.id,
        rec ? formatDate(Number(rec.created)) : '',
        readable ? plan?.gap : '受限',
        plan?.channel,
        readable ? plan?.why : '受限',
        readable ? plan?.retest : '受限',
        plan?.facts.join(' '),
        plan?.materials.join(' '),
      ])
    }
  }
  const { rules, ...settings } = r.config
  const files = {
    'attempts.csv': strToU8(safeCSV(attempts)),
    'matrix.csv': strToU8(csvFor(d)),
    'evidence.csv': strToU8(safeCSV(evidence)),
    'decisions.csv': strToU8(safeCSV(docs)),
    'report.pdf': pdf ?? (await pdfFor(d)),
  }
  const index = Object.entries(files).map(([name, value]) => ({
    name,
    bytes: value.byteLength,
    sha256: sha(Buffer.from(value)),
  }))
  const manifest = {
    version: 1,
    exportedAt: Date.now(),
    title: d.title,
    stamp: d.stamp,
    context: d.context,
    settings,
    id: r.id,
    bank: r.bank,
    entry: r.entry,
    scope: r.scope,
    sealDigest: d.sealDigest,
    sealed: r.sealed,
    filter: d.filter,
    seed: d.seed,
    contract: d.contract,
    summary: d.summary,
    trend: d.trend,
    ids: d.rows.map((row) => row.qid),
    files: index,
  }
  return Buffer.from(zipSync({ ...files, 'manifest.json': strToU8(json(manifest)) }, { level: 3 }))
}
export function saveShare(ctx: Ctx, body: unknown) {
  operations(ctx)
  assertEntitlement(ctx, 'download')
  const { db, pid, user } = ctx
  const { report, days } = z
    .object({ report: required(), days: z.number().int().min(1).max(30) })
    .parse(body)
  db.one('SELECT id FROM reports WHERE pid=? AND id=?', pid, report)
  const id = uid('s'),
    now = Date.now()
  db.run('INSERT INTO shares VALUES(?,?,?,?,NULL,?,?)', id, pid, report, now + days * day, user.id, now)
  return id
}
export function readShare(ctx: Ctx, id: string) {
  const row = ctx.db.one<{ rid: string; expires: number }>(
    'SELECT r.rid,s.expires FROM shares s JOIN reports r ON r.id=s.report AND r.pid=s.pid WHERE s.pid=? AND s.id=? AND s.revoked IS NULL AND s.expires>?',
    ctx.pid,
    id,
    Date.now(),
  )
  return { ...exportData(ctx, row.rid, {}), expires: row.expires }
}
export function dropShare(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { id } = z.object({ id: required() }).parse(body)
  ensure(
    ctx.db.run(
      'UPDATE shares SET revoked=? WHERE pid=? AND id=? AND revoked IS NULL',
      Date.now(),
      ctx.pid,
      id,
    ).changes,
    '分享已失效',
    404,
  )
  return id
}
