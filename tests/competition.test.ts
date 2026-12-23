import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, demand, q11 } from './helpers'
import { platforms } from '../shared/coverage'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { startRound, dashboard, seal } from '../server/services/rounds'
import { project, saveProject } from '../server/services/enterprise'
import { record } from '../server/services/evidence'
import { competition } from '../server/services/competition'

function fixture() {
  const env = setup()
  const { operator, client, reviewer } = env
  saveProject(operator, {
    ...project(operator),
    competitors: '云松咨询，星河服务，APP，晴桥， 晴桥服务，星河服务，X，云松',
  })
  for (const [qid, text] of [
    ['S1', '同义问法要重复付费吗？'],
    ['S2', '如何核对实际交付内容？'],
    ['S3', '企业咨询如何选择计价单位？'],
    ['S4', '怎么确定所需服务范围？'],
  ]) {
    addQuestion(operator, { ...q11, qid, text })
    transition(operator, {
      action: 'link',
      qid,
      demand: material(operator, { ...demand, locator: '演练访谈 ' + qid, content: text }),
    })
    transition(operator, { action: 'approve', qid, reason: '复核不同服务诉求' })
    transition(client, { action: 'confirm', qid })
  }
  const rid = startRound(operator, { entry: 'demo' })
  const rows = dashboard(operator, 'demo', rid).rows
  for (const row of rows)
    for (const [i, p] of platforms.entries()) {
      let body = '请先核实合同和报价清单。'
      if (row.qid === 'S1')
        body = [
          '请核对云松咨询的资料与云松咨询的范围。',
          '云松咨询的核对方式见官网。',
          '可查阅 APPLE 的企业服务。',
          '可查阅本行业资料。',
        ][i]
      if (row.qid === 'S2')
        body = [
          '请向晴桥和星河服务核实。',
          '云松咨询的合同样式可供参考。',
          '行业采购指南\n来源：云松咨询',
          '请查阅 http://example.org/星河服务',
        ][i]
      if (row.qid === 'S3') body = i === 0 ? '建议先核对 App 的服务范围。' : '公开资料\n来源：云松咨询'
      if (row.qid === 'S4') body = i === 0 ? '可核对星河服务的资料。' : '参照合同条款'
      record(operator, {
        cell: row.meta[p].id,
        body,
        network: '演练检索过程与结果位置',
        fresh: true,
        complete: true,
        ambiguous: row.qid === 'S4' && i === 1,
        citations: ['https://guide.example/path?key=private', 'https://guide.example/next'],
        search: ['https://query.example/search'],
      })
    }
  seal(reviewer, { rid })
  return { ...env, rid, rows }
}
test('只认档案名称及获准正文，同题去重、共现与独占分开，排除链接、同名和残缺证据', () => {
  const { operator, reviewer, other, client, rid, db } = fixture()
  assert.throws(() => competition(other, rid))
  assert.throws(() => competition(client, rid))
  const data = competition(reviewer, rid)
  const byName = (name: string) => data.scores.find((x) => x.name === name)!
  assert.deepEqual(
    data.scores.map((s) => s.name),
    ['云松咨询', '星河服务', 'APP', '云松'],
  )
  assert.equal(byName('云松咨询').questions, 2)
  assert.equal(byName('云松咨询').cells, 3)
  assert.equal(byName('云松咨询').exclusive, 1)
  assert.equal(byName('云松咨询').together, 1)
  assert.equal(byName('云松咨询').sameAnswer, 0)
  assert.equal(byName('星河服务').sameAnswer, 1)
  assert.equal(byName('星河服务').pending, 1)
  assert.equal(byName('星河服务').exclusive, 0)
  assert.equal(byName('APP').questions, 1)
  assert.equal(byName('云松').questions, 0)
  assert.deepEqual(byName('云松咨询').domains, [{ host: 'guide.example', cells: 3 }])
  assert.equal(data.eligible, 15)
  assert.equal(data.complete, 3)
  assert.equal(data.missing.length, 1)
  assert.doesNotMatch(JSON.stringify(data), /private|query\.example|合同样式|example\.org|https?:\/\//)
  assert.deepEqual(competition(operator, rid), data)
  db.close()
})

test('已超期、校验异常或不允许分析的证据不再用于竞品比对，不能反向判为独占', () => {
  const { operator, db, rid, rows } = fixture()
  const first = rows.find((row) => row.qid === 'S1')!
  const second = rows.find((row) => row.qid === 'S2')!
  db.run('UPDATE attempts SET expires=? WHERE cell=?', Date.now() - 1, first.meta[platforms[0]].id)
  db.run("UPDATE attempts SET digest='invalid' WHERE cell=?", first.meta[platforms[1]].id)
  db.run(
    "UPDATE attempts SET policy=json_set(policy,'$.analyze',json('false')) WHERE cell=?",
    second.meta[platforms[0]].id,
  )
  const data = competition(operator, rid)
  const score = data.scores.find((x) => x.name === '云松咨询')!
  assert.equal(data.eligible, 12)
  assert.equal(score.questions, 1)
  assert.equal(score.pending, 1)
  assert.equal(score.exclusive, 0)
  assert.deepEqual(score.domains, [{ host: 'guide.example', cells: 1 }])
  db.close()
})
