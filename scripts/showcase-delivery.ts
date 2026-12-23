// 专用内存库演示，原站、现有业务数据库和浏览器缓存均不参与。
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { parse } from 'csv-parse/sync'
import { readSheet } from 'read-excel-file/node'
import { Store } from '../server/db'
import { seedDemo } from '../server/demo'
import { access, demoAccounts, projects } from '../server/auth'
import { showcase } from '../server/services/showcase'
import { dashboard } from '../server/services/rounds'
import { exportData } from '../server/services/reports'
import { deliveryPackage, verifyPackage } from '../server/services/delivery-book'

const root = resolve(process.argv[2] || 'demo-output')
mkdirSync(root, { recursive: true })
const folder = mkdtempSync(join(root, 'Showcase-'))
const db = new Store('demo', ':memory:')
try {
  seedDemo(db)
  const { admin, customer } = demoAccounts(db)
  const base = access(db, admin, projects(db, admin)[0].id)
  const id = db.transaction(() => showcase(base, {}))
  const ctx = access(db, customer, id)
  const rid = dashboard(ctx, 'demo').round!.id
  for (const period of ['service', 'day', 'week', 'month'] as const) {
    const d = exportData(ctx, rid, { period })
    const output = await deliveryPackage(ctx, d)
    const m = verifyPackage(output, d)
    const files = unzipSync(output)
    const excel = Buffer.from(files['report.xlsx'])
    const rows = await readSheet(excel, '逐题覆盖')
    assert.equal(rows.length, d.summary.total + 1)
    assert.equal(m.baseline, 1)
    assert.equal(m.summary.FOUND, 3)
    assert.equal(m.cumulative.net, 2)
    const name = period === 'service' ? 'GEO-showcase' : 'GEO-' + period
    if (period === 'service') {
      const records = (key: string) =>
        parse(strFromU8(files[key + '.csv']), { bom: true, columns: true }) as Record<string, string>[]
      assert.equal(records('articles').length, 2)
      assert.equal(records('published').length, 2)
      assert.equal(records('evidence').filter((x) => x['引用已核验发布链接']).length, 2)
      assert.deepEqual(
        records('gained')
          .map((x) => x['问题ID'])
          .sort(),
        ['Y002', 'Y003'],
      )
      for (const [filename, key] of [
        ['.xlsx', 'report.xlsx'],
        ['.pdf', 'report.pdf'],
        ['.csv', 'coverage.csv'],
        ['-evidence.csv', 'evidence.csv'],
      ]) {
        writeFileSync(join(folder, name + filename), files[key])
      }
    }
    writeFileSync(join(folder, name + '.zip'), output)
    console.log('模拟数据，非平台实测', d.title, d.brief.range, d.brief.work, '已核验文件', m.files.length)
  }
  console.info(folder)
} finally {
  db.close()
}
