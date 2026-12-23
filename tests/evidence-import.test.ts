import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Store } from '../server/db'
import { insertUser, access, type Ctx } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { addQuestion, transition } from '../server/services/questions'
import { material } from '../server/services/research'
import { saveRule } from '../server/services/rules'
import { dashboard, startRound } from '../server/services/rounds'
import { dispatch } from '../server/commands'
import { demand, q11 } from './helpers'
import { entries, platforms, platformNames } from '../shared/coverage'
import { parseEvidence, evidenceHeaders } from '../shared/evidence-import'
import { makeWordbook, readWordbook, exportCSV } from '../shared/wordbank-files'

test('网页实测模板按原问和冻结轮次导入，保留失败，阻断跨企业、伪装 API、重复证据和部分写入', async () => {
  const db = new Store('live', ':memory:')
  try {
    const user = insertUser(db, 'boss', '管理', null, true),
      buyer = insertUser(db, 'buyer', '买方', null)
    const pid = createProject(db, user, { name: '晴桥', brand: '晴桥', target: 1 })
    const other = access(db, user, createProject(db, user, { name: '其他' }))
    db.run('INSERT INTO members VALUES(?,?,?)', pid, buyer.id, 'customer')
    const ctx = access(db, user, pid),
      client = access(db, buyer, pid)
    const { qid, text } = q11
    addQuestion(ctx, q11)
    transition(ctx, { qid, action: 'link', demand: material(ctx, demand) })
    transition(ctx, { qid, action: 'approve', reason: '真实意图已核查' })
    for (const entry of ['web', 'api']) {
      transition(client, { qid, action: 'confirm', entry })
      for (const platform of platforms)
        saveRule(ctx, {
          entry: 'web',
          platform,
          config: {
            capture: true,
            retain: true,
            display: true,
            stats: true,
            export: true,
            basis: '隔离演练的合成授权',
          },
        })
    }
    const rid = startRound(ctx, { entry: 'web' }),
      api = startRound(ctx, { entry: 'api' })
    const time = new Date(Date.now() + 28800000).toISOString().slice(0, -1)
    const table = [
      evidenceHeaders,
      ...platforms.map((p) => [
        rid,
        entries.web,
        qid,
        text,
        platformNames[p],
        time,
        '是',
        '是',
        p === 'deepseek' ? '已开启' : '已搜索，结果卡片 3 条',
        p === 'qwen' ? '可核查晴桥的服务内容。' : p === 'yuanbao' ? '' : '见解决方案',
        '',
        '',
        '',
        p === 'yuanbao' ? 'rate' : '',
      ]),
    ]
    const rows = await parseEvidence(exportCSV(table), rid, 'web')
    assert.deepEqual(await parseEvidence(await readWordbook(await makeWordbook(table)), rid, 'web'), rows)
    await assert.rejects(parseEvidence(exportCSV(table), rid, 'app'))
    const submit = (actor: Ctx, data: unknown, round = rid, request = randomUUID()) =>
      dispatch(actor, { action: '批量采样回填', data: { rid: round, approved: true, rows: data }, request })
    assert.throws(() => submit(other, rows))
    assert.throws(() => submit(client, rows))
    assert.throws(() => submit(ctx, rows, api))
    assert.throws(() => submit(ctx, [rows[0], { ...rows[1], question: '不同的原问？' }]), /原问/)
    assert.throws(() => submit(ctx, [rows[0], rows[0]]), /重复/)
    assert.equal(db.count('SELECT count(*) n FROM attempts'), 0)
    const command = randomUUID()
    submit(ctx, rows, rid, command)
    submit(ctx, rows, rid, command)
    assert.throws(() => submit(ctx, [rows[2]]), /晚于/)
    assert.equal(db.count("SELECT count(*) n FROM attempts WHERE channel='人工提交'"), 4)
    const s = dashboard(client, 'web', rid).summary
    assert.deepEqual([s.valid, s.planned, s.FOUND], [2, 4, 1])
    assert.equal(dashboard(client, 'api', api).summary.FOUND, 0)
  } finally {
    db.close()
  }
})
