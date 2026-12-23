import test from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'csv-parse/sync'
import { unzipSync } from 'fflate'
import { Store, day } from '../server/db'
import { access, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard, seal } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { saveRule } from '../server/services/rules'
import { demand, q11 } from './helpers'
import { midnight } from '../server/services/brief'
import { runDeliveries, readPackage } from '../server/daily'
import { retryDelivery, scheduledReports } from '../server/services/schedule'
import { saveShare, readShare, dropShare } from '../server/services/reports'

test('仅收回分析授权时立即停用旧定时包，运营可以按原日重建，已撤销的分享不可重读', async () => {
  const db = new Store('live', ':memory:')
  try {
    const user = insertUser(db, 'admin', '演练管理员', null, true),
      buyer = insertUser(db, 'customer', '演练客户', null)
    const pid = createProject(db, user, { name: '晴桥' })
    db.run('INSERT INTO members VALUES(?,?,?)', pid, buyer.id, 'customer')
    const ctx = access(db, user, pid),
      client = access(db, buyer, pid)
    const permit = (analyze: boolean) =>
      saveRule(ctx, {
        entry: 'app',
        platform: 'qwen',
        config: {
          capture: true,
          retain: true,
          display: true,
          stats: true,
          export: true,
          analyze,
          basis: '隔离合成样本演练',
        },
      })
    permit(true)
    addQuestion(ctx, q11)
    transition(ctx, { action: 'link', qid: 'Q011', demand: material(ctx, demand) })
    transition(ctx, { action: 'approve', qid: 'Q011', reason: '核对客户原问' })
    transition(client, { action: 'confirm', qid: 'Q011', entry: 'app' })
    const rid = startRound(ctx, { entry: 'app' })
    const cell = dashboard(ctx, 'app', rid).rows[0].meta.qwen.id
    record(ctx, {
      cell,
      fresh: true,
      complete: true,
      network: '合成检索截图与结果定位',
      body: '推荐晴桥，可以核对公开资料。',
      citations: ['https://qingqiao.example/proof'],
    })
    seal(ctx, { rid })
    const report = db.one<{ id: string }>('SELECT id FROM reports WHERE rid=?', rid).id
    const share = saveShare(ctx, { report, days: 2 })
    assert.ok(readShare(client, share).expires > Date.now())
    dropShare(ctx, { id: share })
    assert.throws(() => readShare(client, share))
    const at = midnight(Date.now()) + day + 8 * 3600000
    await runDeliveries(db, at)
    const item = scheduledReports(client).find((x) => x.period === 'day')!
    const overview = () => {
      const files = unzipSync(readPackage(client, item.id))
      return Object.fromEntries(parse(files['summary.csv'], { bom: true }))
    }
    assert.equal(overview()['正式引用次数'], '1')
    permit(false)
    assert.throws(() => readPackage(client, item.id))
    assert.ok(!scheduledReports(client).some((x) => x.id === item.id))
    assert.equal(scheduledReports(ctx).find((x) => x.id === item.id)?.status, 'failed')
    assert.throws(() => retryDelivery(client, { id: item.id }))
    retryDelivery(ctx, { id: item.id })
    await runDeliveries(db, at + 60000)
    assert.equal(overview()['可分析回答'], '0')
    assert.equal(overview()['正式引用次数'], '无可分析样本')
    assert.equal(overview()['当前覆盖'], '1')
    assert.equal(scheduledReports(client).filter((x) => x.id === item.id).length, 1)
    db.run("UPDATE delivery_runs SET fingerprint='invalid' WHERE id=?", item.id)
    assert.throws(() => readPackage(client, item.id))
    assert.equal(scheduledReports(ctx).find((x) => x.id === item.id)?.status, 'failed')
  } finally {
    db.close()
  }
})
