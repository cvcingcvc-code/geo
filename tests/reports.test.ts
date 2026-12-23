import test from 'node:test'
import assert from 'node:assert/strict'
import { Store, sha } from '../server/db'
import { seedDemo } from '../server/demo'
import { access, demoAccounts, projects } from '../server/auth'
import { dashboard } from '../server/services/rounds'
import {
  exportData,
  csvFor,
  pdfFor,
  saveShare,
  readShare,
  dropShare,
  safeCSV,
  archiveFor,
} from '../server/services/reports'
import { draw } from '../server/services/evidence'
import { emptyFilter, filterRows } from '../shared/filter'
import { unzipSync } from 'fflate'
import { parse } from 'csv-parse/sync'
test('演示样例从同一组 ID 还原页面、抽样、筛选、导出和可撤销报告', async () => {
  const db = new Store('demo', ':memory:')
  seedDemo(db)
  seedDemo(db)
  const u = demoAccounts(db)
  const [a, b] = projects(db, u.customer)
  const ctx = access(db, u.customer, a.id)
  const view = dashboard(ctx, 'demo')
  const r = view.round!
  assert.equal(view.rows.length, 150)
  assert.deepEqual(
    [
      view.summary.valid,
      view.summary.hits,
      view.summary.FOUND,
      view.summary.NOT_FOUND,
      view.summary.PENDING,
      view.summary.net,
    ],
    [580, 100, 68, 62, 20, 8],
  )
  assert.equal(view.rows[0].qid, 'S001')
  assert.equal(view.rows.at(-1)!.qid, 'S150')
  const drawId = draw(ctx, { rid: r.id })
  for (const f of [
    { verdict: 'FOUND' },
    { change: 'lost' },
    { gap: 'yes' },
    { draw: drawId },
    { platform: 'qwen' },
    {},
  ]) {
    const ids = filterRows(view.rows, { ...emptyFilter, ...f }, dashboard(ctx, 'demo').draws[0].qids).map(
      (x) => x.qid,
    )
    const data = exportData(ctx, r.id, f)
    assert.deepEqual(
      data.rows.map((x) => x.qid),
      ids,
    )
    assert.deepEqual(data.contract, { included: 150, target: 150, gap: 0 })
    assert.equal(data.summary.gap, 0)
    const parsed = parse(csvFor(data), { bom: true, columns: true }) as { 问题ID: string }[]
    assert.deepEqual(
      parsed.map((x: { 问题ID: string }) => x.问题ID),
      ids,
    )
    if (f.draw) {
      assert.equal(ids.length, 10)
      assert.equal(new Set(ids).size, 10)
    }
  }
  const admin = access(db, u.admin, a.id)
  const id = saveShare(admin, { report: view.reports[0].id, days: 1 })
  assert.equal(readShare(ctx, id).summary.FOUND, 68)
  assert.throws(() => readShare(access(db, u.customer, b.id), id))
  dropShare(admin, { id })
  assert.throws(() => readShare(ctx, id))
  assert.match(safeCSV([['=12', '  +1', '-23', '@name']]), /'=12/)
  const report = exportData(ctx, r.id, {})
  const pdf = await pdfFor(report)
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF')
  const archive = unzipSync(await archiveFor(ctx, report, pdf))
  assert.ok(
    archive['matrix.csv'] && archive['evidence.csv'] && archive['report.pdf'] && archive['attempts.csv'],
  )
  assert.equal(parse(archive['attempts.csv'], { bom: true, columns: true }).length, 580)
  assert.equal(parse(archive['evidence.csv'], { bom: true, columns: true }).length, 600)
  const manifest = JSON.parse(new TextDecoder().decode(archive['manifest.json']))
  assert.equal(manifest.sealDigest, view.reports[0].digest)
  assert.equal(manifest.files.length, 5)
  for (const file of manifest.files) {
    const bytes = Buffer.from(archive[file.name])
    assert.equal(sha(bytes), file.sha256)
    assert.equal(file.bytes, bytes.length)
  }
  assert.deepEqual(
    manifest.ids,
    view.rows.map((row) => row.qid),
  )
  db.close()
})
