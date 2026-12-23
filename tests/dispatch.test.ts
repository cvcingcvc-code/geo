import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { readSheet } from 'read-excel-file/node'
import { Store, day } from '../server/db'
import { access, demoAccounts, projects } from '../server/auth'
import { seedDemo } from '../server/demo'
import { exportData } from '../server/services/reports'
import { deliveryPackage } from '../server/services/delivery-book'
import { runDeliveries, readPackage } from '../server/daily'
import { scheduledReports } from '../server/services/schedule'

test('服务前与上轮分列，150 题归档中的 Excel 和各清单与同份快照相符', async () => {
  const db = new Store('demo', ':memory:')
  try {
    seedDemo(db)
    const user = demoAccounts(db).customer
    const ctx = access(db, user, projects(db, user)[0].id)
    const rid = db.one<{ id: string }>('SELECT id FROM rounds WHERE pid=? AND no=2', ctx.pid).id
    const d = exportData(ctx, rid, { period: 'service' })
    assert.equal(d.brief.baseline, 60)
    assert.equal(d.brief.cumulative.net, 8)
    assert.deepEqual(
      [
        d.summary.total,
        d.summary.FOUND,
        d.summary.gained,
        d.summary.lost,
        d.summary.net,
        d.summary.NOT_FOUND,
        d.summary.PENDING,
        d.summary.valid,
        d.summary.planned,
        d.summary.comparable,
      ],
      [150, 68, 10, 2, 8, 62, 20, 580, 600, 130],
    )
    const files = unzipSync(await deliveryPackage(ctx, d))
    for (const [file, count] of Object.entries({
      'gained.csv': 10,
      'lost.csv': 2,
      'uncovered.csv': 62,
      'pending.csv': 20,
      'evidence.csv': 600,
      'coverage.csv': 150,
    })) {
      assert.equal(strFromU8(files[file]).trim().split(/\r?\n/).length, count + 1, file)
    }
    const rows = await readSheet(Buffer.from(files['report.xlsx']), '逐题覆盖')
    assert.equal(rows.length, 151)
    assert.equal(rows[1][0], 'S001')
    assert.equal(rows.at(-1)?.[0], 'S150')
    assert.equal(strFromU8(files['report.pdf'].slice(0, 5)), '%PDF-')
    const prev = db.one<{ id: string }>('SELECT id FROM rounds WHERE pid=? AND no=1', ctx.pid).id
    assert.equal(exportData(ctx, prev, {}).brief.cumulative.net, null)
  } finally {
    db.close()
  }
})
test('北京时间 07:00 汇总，07:30 自动交付，进程并行和重启不重复，越权与篡改不可下载', async () => {
  const db = new Store('demo', ':memory:')
  try {
    seedDemo(db)
    const user = demoAccounts(db).admin
    const [first, other] = projects(db, user)
    const ctx = access(db, user, first.id)
    const nextDay = Math.floor((Date.now() + 8 * 3600_000) / day) * day + day - 8 * 3600_000
    const at = nextDay + 7 * 3600_000
    await runDeliveries(db, at - 1)
    assert.equal(scheduledReports(ctx).length, 0)
    await runDeliveries(db, at)
    const item = scheduledReports(ctx).find((r) => r.period === 'day')!
    assert.equal(item.status, 'summarized')
    assert.equal(item.summary?.FOUND, 68)
    assert.throws(() => readPackage(ctx, item.id))
    await Promise.all([runDeliveries(db, at + 1800_000), runDeliveries(db, at + 1800_000)])
    await runDeliveries(db, at + 2100_000)
    const runs = scheduledReports(ctx)
    assert.equal(runs.filter((r) => r.period === 'day').length, 1)
    assert.equal(runs.find((r) => r.id === item.id)?.status, 'ready')
    assert.ok(readPackage(access(db, demoAccounts(db).customer, first.id), item.id).length > 10000)
    assert.throws(() => readPackage(access(db, user, other.id), item.id))
    db.run("UPDATE delivery_runs SET digest='broken' WHERE id=?", item.id)
    assert.throws(() => readPackage(ctx, item.id))
  } finally {
    db.close()
  }
})

test('跨日停机补齐每个缺失自然日，月报按完整自然月，服务到期后只交一次总结', async () => {
  const db = new Store('demo', ':memory:')
  try {
    seedDemo(db)
    const user = demoAccounts(db).admin
    const ctx = access(db, user, projects(db, user)[0].id)
    const rid = db.one<{ id: string }>('SELECT id FROM rounds WHERE pid=? AND no=2', ctx.pid).id
    const year = new Date().getUTCFullYear() + 1
    const march = Date.parse(year + '-03-01T00:00:00+08:00')
    const end = new Date(march - 1 + 8 * 3600000).toISOString().slice(0, 10)
    db.run("UPDATE projects SET profile=json_set(profile,'$.end',?) WHERE id=?", end, ctx.pid)
    const monthly = exportData(ctx, rid, { period: 'month' }, march)
    assert.equal(monthly.brief.range, year + '-02-01 至 ' + end)
    await runDeliveries(db, march - 3 * day + 7 * 3600000, 0)
    await runDeliveries(db, march + day + 6 * 3600000, 0)
    await runDeliveries(db, march + 2 * day + 8 * 3600000, 0)
    const jobs = scheduledReports(ctx)
    assert.equal(jobs.filter((x) => x.period === 'day').length, 4)
    assert.equal(jobs.filter((x) => x.period === 'month').length, 1)
    assert.equal(jobs.filter((x) => x.period === 'service').length, 1)
    assert.ok(jobs.every((x) => x.cutoff <= march))
    assert.equal(jobs.find((x) => x.period === 'month')?.due, march + 450 * 60000)
  } finally {
    db.close()
  }
})
