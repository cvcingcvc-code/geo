// 显式运行 node --import tsx scripts/check-delivery-peak.ts [3..100] [1|150]。只使用独立临时库。
import assert from 'node:assert/strict'
import { mkdtempSync, statSync, rmSync } from 'node:fs'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { readSheet } from 'read-excel-file/node'
import { parse } from 'csv-parse/sync'
import { platforms, platformNames, verdicts } from '../shared/coverage'
import { scenarios } from '../server/demo-questions'
import { Store, Problem, day } from '../server/db'
import { access, insertUser, type User } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { saveRule } from '../server/services/rules'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { dashboard, seal, startRound } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { runDeliveries, readPackage } from '../server/daily'
import { scheduledReports } from '../server/services/schedule'

const input = process.argv[2] ?? '61'
assert(/^(?:[3-9]|[1-9]\d|100)$/.test(input), '请输入 3 到 100 之间的整数企业数')
const companies = Number(input)
const size = process.argv[3] ?? '1'
assert(process.argv.length <= 4 && (size === '1' || size === '150'), '每家企业仅支持 1 题或 150 题')
const questionsPerCompany = Number(size)
const questions =
  questionsPerCompany === 1
    ? [{ text: '同一项服务多问几次会重复收费吗？', topic: '计费' }]
    : scenarios.flatMap(([topic, list]) => list.map((text) => ({ topic, text })))
assert.equal(questions.length, questionsPerCompany, '固定场景题数异常')
const planned = questionsPerCompany * platforms.length
const minute = 60_000
const initial = Date.parse('2027-02-10T09:00:00+08:00')
const cutoff = Date.parse('2027-03-01T00:00:00+08:00')
const summaryTime = cutoff + 420 * minute,
  due = cutoff + 450 * minute,
  deadline = cutoff + 480 * minute
const ranges = {
  day: '2027-02-28 至 2027-02-28',
  week: '2027-02-22 至 2027-02-28',
  month: '2027-02-01 至 2027-02-28',
  service: '2027-02-10 至 2027-02-28',
}
const expected = companies * Object.keys(ranges).length
const bjt = (t: number) => new Date(t + 8 * 3600000).toISOString().slice(0, 23).replace('T', ' ')
const ms = (n: number) => Number(n.toFixed(1))

function fixture(db: Store, user: User, i: number) {
  const code = String(i + 1).padStart(3, '0')
  const name = '合成验收企业' + code
  const pid = createProject(db, user, {
    name,
    target: questionsPerCompany,
    start: '2027-02-10',
    end: '2027-02-28',
  })
  const client = insertUser(db, 'peak-client-' + code, '合成客户' + code, null)
  db.run("INSERT INTO members VALUES(?,?,'customer')", pid, client.id)
  const ctx = access(db, user, pid)
  for (const platform of platforms)
    saveRule(ctx, {
      entry: 'app',
      platform,
      config: {
        capture: true,
        retain: true,
        stats: true,
        display: true,
        export: true,
        days: 30,
        basis: '仅限临时库里的合成记录',
      },
    })
  const signer = access(db, client, pid)
  const qids = questions.map(({ topic, text }, index) => {
    const suffix = questionsPerCompany === 1 ? '' : '-S' + String(index + 1).padStart(3, '0')
    const qid = 'K' + code + suffix
    const demand = material(ctx, {
      kind: 'demand',
      category: '脱敏询盘',
      locator: '合成询盘 ' + code + suffix,
      occurred: Date.now() - day,
      unit: '独立会话',
      dedup: '按单个独立会话计数',
      content: text,
      permission: '仅限峰值验收',
    })
    addQuestion(ctx, {
      qid,
      text,
      topic,
      kind: /哪些团队|有哪些|哪家|选择|采购|服务商|找长期/.test(text) ? '选购题' : '知识题',
      audience: '采购人',
    })
    transition(ctx, { action: 'link', qid, demand })
    transition(ctx, { action: 'approve', qid, reason: '已核对合成需求' })
    transition(signer, { action: 'confirm', qid, entry: 'app' })
    return qid
  })
  const rid = startRound(ctx, { entry: 'app', ends: cutoff - 1 })
  return { ctx, client, pid, qids, name, rid }
}
type Tenant = ReturnType<typeof fixture>
function finishRound({ ctx, rid, name }: Tenant) {
  const { rows } = dashboard(ctx, 'app', rid)
  assert.equal(rows.length, questionsPerCompany)
  for (const { meta } of rows)
    for (const platform of platforms)
      record(ctx, {
        cell: meta[platform].id,
        fresh: true,
        complete: true,
        network: '合成检索记录及结果定位，仅限验收',
        body:
          platform === 'qwen' ? '可以查阅' + name + '的收费说明。' : '计费方式请以服务合同和公开条款为准。',
      })
  if (questionsPerCompany === 150)
    assert.equal(
      ctx.db.count(
        "SELECT count(*) n FROM cells WHERE pid=? AND rid=? AND selected IS NOT NULL AND verdict IN ('HIT','MISS')",
        ctx.pid,
        rid,
      ),
      planned,
    )
  seal(ctx, { rid })
}

// 150 题复用场景问句。每个问题四格均有有效的合成回答，独立于两轮 580/600 演示数据。
function checkMatrix(files: Record<string, Uint8Array>, qids: string[]) {
  const records = (file: string) =>
    parse(strFromU8(files[file]), { bom: true, columns: true }) as Record<string, string>[]
  const coverage = records('coverage.csv'),
    evidence = records('evidence.csv')
  assert.equal(coverage.length, questionsPerCompany)
  assert.equal(evidence.length, planned)
  const prompts = new Map(qids.map((id, i) => [id, questions[i].text]))
  const cells = new Map<string, string>()
  for (const row of coverage) {
    const qid = row['问题ID']
    assert.equal(row['客户原问'], prompts.get(qid))
    assert(prompts.delete(qid), '问题重复或不属于当前企业')
    for (const p of platforms) {
      const value = p === 'qwen' ? verdicts.HIT : verdicts.MISS
      assert.equal(row[platformNames[p]], value)
      cells.set(qid + '/' + platformNames[p], value)
    }
  }
  assert.equal(prompts.size, 0)
  const attempts = new Set<string>()
  for (const row of evidence) {
    const key = row['问题ID'] + '/' + row['平台']
    assert.equal(row['状态'], cells.get(key))
    assert(cells.delete(key), '证据格重复或不属于当前企业')
    assert(row['记录编号'])
    attempts.add(row['记录编号'])
  }
  assert.equal(cells.size, 0)
  assert.equal(attempts.size, planned)
}
async function verify(db: Store, tenants: Tenant[]) {
  let reads = 0,
    bytes = 0
  for (const [i, tenant] of tenants.entries()) {
    const { pid, rid, name, client, qids } = tenant
    const viewer = access(db, client, pid)
    const neighbor = tenants[(i + 1) % tenants.length]
    const jobs = scheduledReports(viewer, 'app')
    assert.deepEqual(jobs.map((j) => j.period).sort(), Object.keys(ranges).sort())
    assert.throws(
      () => access(db, neighbor.client, pid),
      (e: unknown) => e instanceof Problem && e.status === 404,
    )
    assert.throws(
      () => readPackage(access(db, neighbor.client, neighbor.pid), jobs[0].id),
      (e: unknown) => e instanceof Problem && e.status === 404,
    )
    for (const job of jobs) {
      assert(
        job.status === 'ready' &&
          job.rid === rid &&
          job.cutoff === cutoff &&
          job.attempts === 1 &&
          !job.summary,
      )
      assert(job.period !== 'round')
      const content = readPackage(viewer, job.id)
      // 生成时已通过完整交付验收。逐包核对客户读回内容，额外抽查首份 Excel 实际行值。
      const files = unzipSync(content, {
        filter: (f) =>
          f.name === 'manifest.json' ||
          f.name === 'summary.csv' ||
          (!reads && f.name === 'report.xlsx') ||
          (questionsPerCompany === 150 && (f.name === 'coverage.csv' || f.name === 'evidence.csv')),
      })
      const manifest = JSON.parse(strFromU8(files['manifest.json']))
      assert.equal(manifest.company, name)
      assert.equal(manifest.round, rid)
      assert.equal(manifest.entry, 'app')
      assert.equal(manifest.period, job.period)
      assert.equal(manifest.range, ranges[job.period])
      assert.equal(manifest.summary.total, questionsPerCompany)
      assert.equal(manifest.summary.valid, planned)
      assert.equal(manifest.summary.FOUND, questionsPerCompany)
      const summary = new Map(parse(strFromU8(files['summary.csv']), { bom: true }) as [string, string][])
      assert(summary.get('期间')?.startsWith(ranges[job.period]))
      assert.equal(summary.get('当前覆盖'), String(questionsPerCompany))
      if (questionsPerCompany === 150) {
        assert.equal(manifest.summary.planned, planned)
        assert.equal(summary.get('计划格数'), String(planned))
        assert.equal(summary.get('有效采样'), String(planned))
        checkMatrix(files, qids)
      }
      if (!reads) {
        const rows = await readSheet(Buffer.from(files['report.xlsx']), '逐题覆盖')
        assert.equal(rows.length, questionsPerCompany + 1)
        assert.deepEqual(
          rows
            .slice(1)
            .map((row) => row[0])
            .sort(),
          qids,
        )
      }
      bytes += content.length
      reads++
    }
  }
  assert.equal(reads, expected)
  return { reads, bytes }
}

async function run(db: Store) {
  const admin = insertUser(db, 'peak-admin', '合成管理员', null, true)
  const tenants = Array.from({ length: companies }, (_, i) => db.transaction(() => fixture(db, admin, i)))
  mock.timers.setTime(cutoff - 180 * minute)
  for (const tenant of tenants) db.transaction(() => finishRound(tenant))
  const rows = (sql: string) => db.count('SELECT count(*) n FROM delivery_runs WHERE ' + sql)
  const packets = () => db.count('SELECT count(*) n FROM delivery_packets')
  mock.timers.setTime(summaryTime - 1)
  await runDeliveries(db)
  assert.equal(rows('1'), 0)
  const summaryBatches: { startBjt: string; jobs: number; elapsedMs: number }[] = []
  let summarySlot = summaryTime,
    summaryMs = 0,
    summarized = 0
  while (summarySlot < due && summarized < expected) {
    mock.timers.setTime(summarySlot)
    const start = performance.now()
    await runDeliveries(db)
    const elapsed = performance.now() - start
    summaryMs += elapsed
    const count = rows("status='summarized'")
    assert(count > summarized && rows('1') === count, '汇总未取得进展或出现异常项')
    summaryBatches.push({ startBjt: bjt(summarySlot), jobs: count - summarized, elapsedMs: ms(elapsed) })
    summarized = count
    assert(summarySlot + elapsed < due, '汇总未能在模拟 07:30 前完成')
    summarySlot += Math.max(1, Math.ceil(elapsed / minute)) * minute
  }
  assert.equal(summarized, expected)
  assert.equal(
    db.count(
      "SELECT count(*) n FROM delivery_runs WHERE status='summarized' AND cutoff=? AND due=? AND created>=? AND created<? AND attempts=0",
      cutoff,
      due,
      summaryTime,
      due,
    ),
    expected,
  )
  mock.timers.setTime(due - 1)
  await runDeliveries(db)
  assert.equal(rows("status='summarized' AND attempts=0"), expected)
  assert.equal(packets(), 0)

  // 只模拟业务日期。保留单调时钟供调度器控制批量耗时。每分钟至多一批，忙碌时跳过整分触发。
  const batches: { startBjt: string; packages: number; elapsedMs: number }[] = []
  let slot = due,
    finish = slot,
    generated = 0,
    generationMs = 0
  while (generated < expected && slot < deadline) {
    mock.timers.setTime(slot)
    const clock = performance.now()
    await runDeliveries(db)
    const elapsed = performance.now() - clock
    generationMs += elapsed
    finish = slot + Math.ceil(elapsed)
    const ready = rows("status='ready'")
    assert.equal(rows("status='failed'"), 0, '存在失败的交付包，请检查授权、字体或验收日志')
    assert(ready > generated, '到期批次没有完成任何交付包')
    assert.equal(packets(), ready)
    batches.push({ startBjt: bjt(slot), packages: ready - generated, elapsedMs: ms(elapsed) })
    generated = ready
    slot += Math.max(1, Math.ceil(elapsed / minute)) * minute
  }
  assert.equal(
    generated,
    expected,
    `模拟 08:00 前仅生成 ${generated}/${expected} 份，批次 ${JSON.stringify(batches)}`,
  )
  assert(finish < deadline, '最后一批未能在模拟 08:00 前完成')
  mock.timers.setTime(deadline)
  await runDeliveries(db)
  mock.timers.setTime(summaryTime + day)
  await runDeliveries(db)
  assert.equal(rows('1'), expected, '到期后发生重复交付')
  assert.equal(db.count("SELECT count(*) n FROM audit WHERE action='自动交付内部验收通过'"), expected)
  const verifyStart = performance.now()
  const readback = await verify(db, tenants)
  const verifyMs = performance.now() - verifyStart
  for (const table of ['jobs', 'costs', 'settlements', 'shares', 'sessions'])
    assert.equal(db.count('SELECT count(*) n FROM ' + table), 0, table)
  assert.equal(db.count("SELECT count(*) n FROM audit WHERE action='下载定时交付包'"), expected)
  assert.equal(db.count('SELECT count(*) n FROM audit WHERE uid IS NULL'), 0)
  assert.equal(db.all('PRAGMA foreign_key_check').length, 0)
  db.sql.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  return {
    companies,
    entry: 'app',
    questionsPerCompany,
    ...(questionsPerCompany === 150
      ? { validCellsPerCompany: planned, totalValidCells: companies * planned }
      : {}),
    periods: ranges,
    generated,
    simulated: {
      timezone: 'Asia/Shanghai',
      summary: bjt(summaryTime),
      due: bjt(due),
      finish: bjt(finish),
      headroomSeconds: (deadline - finish) / 1000,
    },
    actualMs: {
      summary: ms(summaryMs),
      generation: ms(generationMs),
      perPackageMean: ms(generationMs / generated),
      verify: ms(verifyMs),
    },
    summaryBatches,
    batches,
    readback,
    databaseBytes: statSync(db.path).size,
    peakRssKiB: process.resourceUsage().maxRSS,
    crossTenantDownloadsRejected: companies,
    shares: 0,
    costRecords: 0,
    anonymousAuditEvents: 0,
  }
}

let outbound = 0
const denyNetwork = () => {
  outbound++
  throw Error('峰值验收禁止外联')
}
const started = performance.now()
const dir = mkdtempSync(join(tmpdir(), 'geo-delivery-peak-'))
try {
  mock.method(globalThis, 'fetch', denyNetwork)
  mock.method(Socket.prototype, 'connect', denyNetwork)
  mock.timers.enable({ apis: ['Date'], now: initial })
  const db = new Store('live', join(dir, 'peak.sqlite'))
  try {
    const result = await run(db)
    assert.equal(outbound, 0)
    console.log(
      JSON.stringify(
        {
          note:
            (questionsPerCompany === 1
              ? '临时合成库单题验收。'
              : '临时合成库 150 题峰值验收，每户有效采样 600/600，独立于固定演示样例的 580/600。') +
            '真实耗时按单调时钟记录，模拟完成时刻按批次实耗推算，未实际等待整分钟，结果不代表生产容量。',
          ...result,
          outbound,
          totalElapsedMs: ms(performance.now() - started),
        },
        null,
        2,
      ),
    )
  } finally {
    db.close()
  }
} finally {
  mock.timers.reset()
  mock.restoreAll()
  rmSync(dir, { recursive: true, force: true })
}
