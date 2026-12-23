// 独立生成交付样本。即使本地已有数据，也绝不读取正式库或者改写现有演示库。
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { Store } from '../server/db'
import { seedDemo } from '../server/demo'
import { access, demoAccounts, projects } from '../server/auth'
import { dashboard } from '../server/services/rounds'
import { exportData, csvFor, pdfFor, archiveFor } from '../server/services/reports'

const root = resolve(process.argv[2] || 'demo-output')
mkdirSync(root, { recursive: true })
const folder = mkdtempSync(join(root, 'GEO-'))
const db = new Store('demo', ':memory:')
try {
  seedDemo(db)
  const client = demoAccounts(db).customer
  const ctx = access(db, client, projects(db, client)[0].id)
  const selected = dashboard(ctx, 'demo').round!
  const report = exportData(ctx, selected.id, { period: 'month' })
  const pdf = await pdfFor(report)
  const zip = await archiveFor(ctx, report, pdf)
  writeFileSync(join(folder, 'GEO-demo.pdf'), pdf)
  writeFileSync(join(folder, 'GEO-demo.zip'), zip)
  writeFileSync(join(folder, 'GEO-demo.csv'), csvFor(report))
  console.info('模拟数据，非平台实测', report.summary)
  console.info(folder)
} finally {
  db.close()
}
