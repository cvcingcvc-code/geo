import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './helpers'
import { access } from '../server/auth'
import { showcase } from '../server/services/showcase'
import { dashboard } from '../server/services/rounds'
import { exportData } from '../server/services/reports'
import { deliveryTables } from '../server/services/delivery-book'

test('交付清单按问题关联文稿和引用，定时包不复制回答来源，证据失效后立即重算', () => {
  const { db, admin, users } = setup()
  try {
    const pid = showcase(admin, {})
    const ctx = access(db, users.customer, pid)
    const r = dashboard(ctx, 'demo').round!
    const table = (file: string, scheduled = false) =>
      deliveryTables(
        ctx,
        exportData(ctx, r.id, { period: 'service' }, scheduled ? Date.now() + 1 : undefined),
      ).find((x) => x.file === file)!.data
    const evidence = table('evidence')
    const proof = evidence.find((x) => x[0] === 'Y002' && x[1] === '千问')!
    const url = 'https://chenghe.example/guide/materials'
    assert.ok(proof[evidence[0].indexOf('回答引用')].toString().includes(url))
    assert.equal(proof[evidence[0].indexOf('引用已核验发布链接')], url)
    assert.equal(proof[evidence[0].indexOf('推荐位置')], '推荐')
    assert.equal(proof[evidence[0].indexOf('上轮状态')], '未提及')
    assert.equal(JSON.stringify(table('evidence', true)).includes('https://'), false)
    const releases = table('published')
    const release = releases.find((x) => x.includes(url))!
    const article = table('articles')
    assert.equal(release[releases[0].indexOf('关联问题')], 'Y002')
    assert.equal(article.find((x) => x[0] === release[0])?.[article[0].indexOf('关联问题')], 'Y002')
    db.run('UPDATE attempts SET expires=1 WHERE pid=?', pid)
    assert.equal(JSON.stringify(table('evidence')).includes(url), false)
  } finally {
    db.close()
  }
})
