import assert from 'node:assert/strict'
import test from 'node:test'
import { unzipSync, strFromU8 } from 'fflate'
import { access } from '../server/auth'
import { dashboard, seal, startRound } from '../server/services/rounds'
import { addQuestion, transition } from '../server/services/questions'
import { record } from '../server/services/evidence'
import { material } from '../server/services/research'
import { scenarios } from '../server/demo-questions'
import { percent } from '../shared/cockpit'
import { showcase } from '../server/services/showcase'
import { cockpit } from '../server/services/cockpit'
import { verifyRelease } from '../server/services/publication'
import { exportData, archiveFor } from '../server/services/reports'
import { deliveryTables, deliveryPackage, verifyPackage } from '../server/services/delivery-book'
import { setup, demand, q11 } from './helpers'

function fixture() {
  const { db, users, admin } = setup()
  const pid = showcase(admin, {})
  const ctx = access(db, users.customer, pid)
  const reviewer = access(db, users.reviewer, pid)
  const round = dashboard(ctx, 'demo').round!
  const release = db.one<{ id: string; url: string }>(
    'SELECT id,url FROM releases WHERE pid=? ORDER BY rowid LIMIT 1',
    pid,
  )
  function report(cutoff?: number) {
    const d = exportData(ctx, round.id, { period: 'service' }, cutoff)
    const tables = deliveryTables(ctx, d)
    const table = (file: string) => tables.find((t) => t.file === file)!.data
    return { d, summary: Object.fromEntries(table('summary')), evidence: table('evidence') }
  }
  return { db, ctx, reviewer, pid, rid: round.id, until: round.sealed! + 1, release, report }
}

test('封存和定时交付不提前引用截止后才通过核验的链接，原回答引用仍然可见', async () => {
  const { db, pid, until, release, report, ctx } = fixture()
  try {
    const { id, url } = release
    db.run('UPDATE releases SET verified=? WHERE pid=? AND id=?', until, pid, id)
    db.run('UPDATE release_checks SET created=? WHERE pid=? AND release=?', until, pid, id)
    const { d, summary, evidence } = report()
    assert.equal(summary['已核验发布链接获引用'], 1)
    assert.equal(d.brief.posts.filter((p) => p.verified).length, 1)
    const link = evidence[0].indexOf('回答引用')
    const verified = evidence[0].indexOf('引用已核验发布链接')
    assert.equal(evidence.find((x) => x[link] === url)?.[verified], '')
    const archive = unzipSync(await archiveFor(ctx, d, Buffer.from('仅检查核验清单')))
    assert.equal(strFromU8(archive['decisions.csv']).includes(url), false)
    assert.equal(report(until).summary['已核验发布链接获引用'], 1)
    assert.equal(report(until + 1).summary['已核验发布链接获引用'], 2)
  } finally {
    db.close()
  }
})

test('复核失败立即退出驾驶舱核验被引数，过往包保持截止时记录，同毫秒以末次复核为准', async () => {
  const { db, ctx, reviewer, rid, release, report, until, pid } = fixture()
  try {
    assert.equal(cockpit(ctx, rid).signals.verified, 2)
    const id = release.id
    verifyRelease(reviewer, { id, result: '缺少正文', note: '演练，页面无法核对已批准正文' })
    assert.equal(cockpit(ctx, rid).signals.verified, 1)
    const later = until + 60000
    const last = () =>
      db.run(
        'UPDATE release_checks SET created=? WHERE pid=? AND release=? AND rowid=(SELECT max(rowid) FROM release_checks WHERE pid=? AND release=?)',
        later,
        pid,
        id,
        pid,
        id,
      )
    last()
    assert.equal(report().summary['已核验发布链接获引用'], 2)
    assert.equal(report(later).summary['已核验发布链接获引用'], 2)
    const failed = report(later + 1)
    assert.equal(failed.summary['已核验发布链接获引用'], 1)
    assert.equal(failed.d.brief.posts.filter((p) => p.verified).length, 1)
    const archive = unzipSync(await archiveFor(ctx, failed.d, Buffer.from('仅检查核验清单')))
    assert.equal(strFromU8(archive['decisions.csv']).includes(release.url), false)
    verifyRelease(reviewer, {
      id,
      result: '通过',
      note: '演练，已再次核对页面公开且正文与批准版本相同',
      public: true,
      matched: true,
    })
    last()
    assert.equal(report(later + 1).summary['已核验发布链接获引用'], 2)
  } finally {
    db.close()
  }
})

test('部分证据可分析时显示有效分母，全部过期后不将无可分析样本表示为零次引用', () => {
  const { ctx, db, rid, report } = fixture()
  try {
    const expire = (platform: string) =>
      db.run(
        'UPDATE attempts SET expires=1 WHERE cell IN (SELECT id FROM cells WHERE rid=? AND platform=?)',
        rid,
        platform,
      )
    expire('qwen')
    let view = cockpit(ctx, rid)
    assert.equal(view.signals.eligible, 12)
    const partial = report().summary
    assert.equal(partial['可分析回答'], 12)
    assert.equal(partial['正式引用次数'], view.signals.citations)
    assert.equal(partial['已核验发布链接获引用'], view.signals.verified)
    for (const p of ['doubao', 'yuanbao', 'deepseek']) expire(p)
    view = cockpit(ctx, rid)
    assert.equal(view.signals.eligible, 0)
    const empty = report().summary
    assert.equal(empty['可分析回答'], 0)
    assert.equal(empty['当前覆盖'], view.current.summary.FOUND)
    for (const k of ['明确推荐', '明确首推', '正式引用次数', '去重来源', '已核验发布链接获引用'])
      assert.equal(empty[k], '无可分析样本')
  } finally {
    db.close()
  }
})

test('客户看板、Excel 和交付包验收统一使用整数舍入计算有效采样率', async () => {
  const { db, operator, client, reviewer, pid } = setup()
  try {
    let number = 0
    for (const [topic, list] of scenarios.slice(0, 2))
      for (const text of list) {
        const qid = 'R' + String(++number).padStart(3, '0')
        addQuestion(operator, { ...q11, qid, topic, text })
        const source = material(operator, { ...demand, locator: qid, content: text })
        transition(operator, { qid, action: 'link', demand: source })
        transition(operator, { qid, action: 'approve', reason: '隔离合成问题逐条确认' })
        transition(client, { qid, action: 'confirm', entry: 'demo' })
      }
    const rid = startRound(operator, { entry: 'demo' })
    const cells = db.all<{ id: string }>(
      'SELECT id FROM cells WHERE rid=? AND pid=? ORDER BY rowid LIMIT 23',
      rid,
      pid,
    )
    for (const { id } of cells)
      record(operator, {
        cell: id,
        fresh: true,
        complete: true,
        network: '演练，核实模拟公开回答和检索来源',
        body: '请咨询具体服务团队。',
      })
    seal(reviewer, { rid })
    const s = cockpit(client, rid).current.summary
    assert.deepEqual([s.valid, s.planned], [23, 80])
    const data = exportData(client, rid, {})
    const table = deliveryTables(client, data).find((t) => t.file === 'summary')!.data
    assert.equal(percent(s.valid, s.planned), '28.8%')
    assert.equal(Object.fromEntries(table)['有效采样率'], percent(s.valid, s.planned))
    assert.equal(percent(3, 2000), '0.2%')
    const pkg = await deliveryPackage(client, data)
    assert.equal(verifyPackage(pkg, data).summary.valid, 23)
  } finally {
    db.close()
  }
})
