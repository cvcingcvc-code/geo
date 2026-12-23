import test from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'csv-parse/sync'
import { unzipSync, strFromU8 } from 'fflate'
import { Store } from '../server/db'
import { access, insertUser } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { addQuestion, transition } from '../server/services/questions'
import { material } from '../server/services/research'
import { readRows, startRound, round, seal } from '../server/services/rounds'
import { saveRule } from '../server/services/rules'
import { detail, downloadAttachment, record } from '../server/services/evidence'
import { diagnose } from '../server/services/content'
import { correction } from '../server/services/publication'
import { archiveFor, exportData, saveShare, readShare } from '../server/services/reports'
import { demand, q11 } from './helpers'

function prepared() {
  const db = new Store('live', ':memory:')
  const admin = insertUser(db, 'test-owner', '合成运营', null, true)
  const buyer = insertUser(db, 'test-buyer', '合成客户', null)
  const pid = createProject(db, admin, { name: '晴桥', target: 1 })
  db.run("INSERT INTO members VALUES(?,?,'customer')", pid, buyer.id)
  const ctx = access(db, admin, pid),
    client = access(db, buyer, pid)
  const configure = (change: Record<string, boolean> = {}) =>
    saveRule(ctx, {
      entry: 'app',
      platform: 'qwen',
      config: {
        capture: true,
        retain: true,
        stats: true,
        display: true,
        attachment: true,
        analyze: true,
        export: true,
        onsite: true,
        basis: '合成测试授权',
        ...change,
      },
    })
  configure()
  addQuestion(ctx, q11)
  transition(ctx, { qid: q11.qid, action: 'link', demand: material(ctx, demand) })
  transition(ctx, { qid: q11.qid, action: 'approve', reason: '合成需求已核实' })
  transition(client, { qid: q11.qid, action: 'confirm', entry: 'app' })
  const rid = startRound(ctx, { entry: 'app', retries: 2 })
  const cell = readRows(ctx, round(ctx, rid))[0].meta.qwen.id
  const archive = async () => {
    const report = exportData(client, rid, {})
    const files = unzipSync(await archiveFor(client, report, Buffer.from('PDF 占位，仅校验 CSV 内容')))
    return {
      report,
      attempts: parse(files['attempts.csv'], { bom: true, columns: true }) as Record<string, string>[],
      evidence: strFromU8(files['evidence.csv']),
    }
  }
  const valid = {
    cell,
    fresh: true,
    complete: true,
    network: '模拟检索过程与结果位置',
    body: '晴桥存在投诉风险。',
    citations: ['https://capture.example/resource'],
  }
  return { db, ctx, client, rid, cell, configure, archive, valid }
}
async function png() {
  const sharp = (await import('sharp')).default
  const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'blue' } })
    .png()
    .toBuffer()
  return 'data:image/png;base64,' + bytes.toString('base64')
}

test('恢复导出和分析权限不改变既有样本许可，保留允许的原文查看，屏蔽下载、纠错、引用与分享判定', async () => {
  const { db, ctx, client, cell, rid, configure, valid, archive } = prepared()
  try {
    configure({ export: false, analyze: false, onsite: false })
    const id = record(ctx, { ...valid, attachment: await png() })
    configure()
    const result = detail(client, cell)
    assert.equal(result.rule.onsite, false)
    assert.equal(result.rule.export, false)
    assert.equal(result.rule.analyze, false)
    const a = result.attempts[0]
    assert.equal(a.proof?.body, valid.body)
    assert.equal(a.attachment, null)
    assert.equal(a.analyzable, false)
    assert.equal(diagnose(ctx, { rid, qid: q11.qid }).refs.length, 0)
    assert.throws(() => correction(ctx, { cell, note: '请复查投诉表述' }), /无权分析/)
    const reportId = seal(ctx, { rid })
    const link = saveShare(ctx, { report: reportId, days: 1 })
    assert.equal(readShare(client, link).summary.PENDING, 1)
    const { report, attempts, evidence } = await archive()
    assert.equal(report.summary.valid, 0)
    assert.equal(report.rows[0].meta.qwen.count, 0)
    assert.equal(attempts.length, 0)
    assert(!evidence.includes(id))
    assert(!evidence.includes('capture.example'))
    assert.equal(db.count('SELECT count(*) n FROM attachments'), 1)
    assert.equal(db.count('SELECT count(*) n FROM attempts WHERE proof IS NOT NULL'), 1)
  } finally {
    db.close()
  }
})

test('重试按每次许可独立导出，前一条受限不阻断后续获准样本', async () => {
  const { db, ctx, client, cell, rid, configure, valid, archive } = prepared()
  try {
    configure({ export: false, analyze: false })
    const hidden = record(ctx, { cell, error: 'timeout' })
    configure()
    const visible = record(ctx, valid)
    assert.equal(detail(client, cell).attempts.length, 2)
    assert.equal(diagnose(ctx, { rid, qid: q11.qid }).refs.length, 1)
    assert(correction(ctx, { cell, note: '合成纠错核查' }))
    const { report, attempts, evidence } = await archive()
    assert.equal(report.summary.FOUND, 1)
    assert.equal(report.rows[0].meta.qwen.count, 1)
    assert.deepEqual(
      attempts.map((x) => x['记录ID']),
      [visible],
    )
    assert(!JSON.stringify(attempts).includes(hidden))
    assert(evidence.includes('capture.example'))
    configure({ export: false })
    assert.equal((await archive()).attempts.length, 0)
  } finally {
    db.close()
  }
})

test('只授权早期尝试时保留其历史，不用它代替受限的当前样本', async () => {
  const { db, ctx, cell, configure, valid, archive } = prepared()
  try {
    const visible = record(ctx, { cell, error: 'timeout' })
    configure({ export: false })
    const hidden = record(ctx, valid)
    configure()
    const { report, attempts, evidence } = await archive()
    assert.equal(report.summary.PENDING, 1)
    assert.equal(report.rows[0].meta.qwen.selected, null)
    assert.deepEqual(
      attempts.map((x) => x['记录ID']),
      [visible],
    )
    assert(!evidence.includes(hidden))
    assert(!evidence.includes('capture.example'))
  } finally {
    db.close()
  }
})

test('附件读取再次核对每条记录的采样策略', async () => {
  const { db, ctx, client, cell, valid } = prepared()
  try {
    const id = record(ctx, { ...valid, attachment: await png() })
    const link = new URL(detail(client, cell).attempts[0].attachment!, 'https://example.invalid')
    const download = () =>
      downloadAttachment(
        client,
        id,
        Number(link.searchParams.get('until')),
        link.searchParams.get('token')!,
      )
    assert.equal(download().mime, 'image/png')
    db.run("UPDATE attempts SET policy=json_set(policy,'$.export',json('false')) WHERE id=?", id)
    assert.throws(download, /受限/)
  } finally {
    db.close()
  }
})
