import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { access } from '../server/auth'
import { sha } from '../server/db'
import { dashboard } from '../server/services/rounds'
import { showcase } from '../server/services/showcase'
import { exportData } from '../server/services/reports'
import { deliveryPackage } from '../server/services/delivery-book'
import { reviewDelivery } from '../server/services/validate-delivery'
import { setup } from './helpers'

test('验收重新核算服务前变化、上轮有效性和摘要，不能靠改写文件清单通过', async () => {
  const { admin, users, db } = setup()
  try {
    const ctx = access(db, users.customer, showcase(admin, {}))
    const rid = dashboard(ctx, 'demo').round!.id
    const report = exportData(ctx, rid, { period: 'service' })
    const original = unzipSync(await deliveryPackage(ctx, report))
    assert.equal(reviewDelivery(original).summary.net, 2)
    const revise = (name: string, change: (text: string) => string) => {
      const file = strToU8(change(strFromU8(original[name])))
      const m = JSON.parse(strFromU8(original['manifest.json']))
      const info = m.files.find((s: { name: string }) => s.name === name)
      info.bytes = file.byteLength
      info.sha256 = sha(Buffer.from(file))
      return { ...original, [name]: file, 'manifest.json': strToU8(JSON.stringify(m)) }
    }
    const badSummary = revise('summary.csv', (x) => x.replace('当前覆盖,3', '当前覆盖,4'))
    assert.throws(() => reviewDelivery(badSummary), /摘要/)
    const badPrior = revise('evidence.csv', (x) =>
      x.replace(/(Y002,千问,[^\r\n]*?,未提及,)未提及/, '$1待核实'),
    )
    assert.throws(() => reviewDelivery(badPrior), /历史/)
    const m = JSON.parse(strFromU8(original['manifest.json']))
    m.cumulative.net += 20
    assert.throws(
      () => reviewDelivery({ ...original, 'manifest.json': strToU8(JSON.stringify(m)) }),
      /累计/,
    )
    const filtered = exportData(ctx, rid, { verdict: 'FOUND' })
    assert.equal(reviewDelivery(unzipSync(await deliveryPackage(ctx, filtered))).summary.total, 3)
  } finally {
    db.close()
  }
})
