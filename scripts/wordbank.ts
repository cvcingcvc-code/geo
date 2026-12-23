import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { parse } from 'csv-parse/sync'
import write from 'write-excel-file/universal-single-thread'
import read from 'read-excel-file/universal-single-thread'
import { Store, sha, day } from '../server/db'
import { demoAccounts, access } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { questions } from '../server/services/questions'
import { wordbank, wordbankCommands } from '../server/services/wordbank'
import { platformNames, verdicts } from '../shared/coverage'
import { questionSheet, planSheet, careerThemes, intentKey } from '../shared/wordbank'
import { exportCSV } from '../shared/wordbank-files'

// 始终从独立内存库生成专项交付样本，不读取或修改服务器上的练习与正式记录。
const root = resolve(process.argv[2] || 'demo-output/career')
mkdirSync(root, { recursive: true })
const db = new Store('demo', ':memory:')
const date = (v: number) => new Date(v + 8 * 3600000).toISOString().slice(0, 10)
try {
  const user = demoAccounts(db).admin
  const initial = createProject(db, user, { name: '专项样本准备' })
  const pid = db.transaction(() => wordbankCommands.建立博百家职场演示(access(db, user, initial), {}))
  const ctx = access(db, user, pid)
  const all = questions(ctx)
  const bank = wordbank(ctx, all)
  const byId = new Map(all.map((q) => [q.qid, q]))
  const kept = all.filter((q) => q.status === 'candidate')
  const variants = all.filter((q) => q.status === 'variant')
  const cases = new Set(all.map((q) => q.original['工作场景']))
  const ranks = new Set(bank.high),
    focus = new Set(bank.focus)
  const titleIds = new Set(bank.plans.map((t) => t.qid))
  const days = new Set(bank.plans.map((t) => t.day))
  const unique = new Set(kept.map((q) => intentKey(q.text)))
  assert.equal(all.length, 1000)
  assert.equal(unique.size, kept.length)
  assert.equal(ranks.size, 300)
  assert.equal(focus.size, 150)
  assert.equal(titleIds.size, 100)
  assert.equal(new Set([...titleIds].map((qid) => byId.get(qid)!.intent)).size, 100)
  assert.ok([...titleIds].every((qid) => byId.get(qid)!.original['拓展层级'] === '场景主问'))
  assert.equal(days.size, 30)
  assert.equal(bank.sampling.length, 600)
  assert.ok(bank.sampling.every((x) => !x.selected && x.verdict === 'UNKNOWN'))
  assert.equal(db.count('SELECT count(*) n FROM attempts'), 0)
  const summary = {
    name: '博百家职场 · 模拟演练',
    createdAt: new Date().toISOString(),
    status: '品牌与实际业务待核实',
    candidates: all.length,
    independentCandidates: kept.length,
    variants: variants.length,
    highValue: ranks.size,
    firstBatch: focus.size,
    scenarioGroups: cases.size,
    themes: careerThemes.length,
    articleThemes: titleIds.size,
    days: days.size,
    plannedSamples: bank.sampling.length,
    signed: all.filter((q) => q.confirmedAt).length,
    validSamples: bank.sampling.filter((x) => x.selected).length,
    articles: db.count('SELECT count(*) n FROM articles WHERE pid=?', pid),
    posted: db.count('SELECT count(*) n FROM releases WHERE pid=?', pid),
  }
  const tasks = bank.sampling.map((t) => [
    t.qid,
    byId.get(t.qid)!.text,
    platformNames[t.platform],
    verdicts[t.verdict],
    '未采样',
    '演示探索，不计合同',
  ])
  const dates = Array.from({ length: 30 }, (_, i) => {
    const plans = bank.plans.filter((t) => t.day === i + 1)
    return [
      String(i + 1),
      date(bank.started + i * day),
      String(plans.length),
      plans.map((t) => t.qid).join('、'),
      '0',
      '0',
      '0',
      '计划，待确认实际素材',
    ]
  })
  const byTheme = careerThemes.map((theme) => {
    const group = all.filter((q) => q.topic === theme)
    return [
      theme,
      group.length,
      new Set(group.map((q) => q.keyword)).size,
      group.filter((q) => q.status === 'candidate').length,
      group.filter((q) => ranks.has(q.qid)).length,
      group.filter((q) => focus.has(q.qid)).length,
      group.filter((q) => titleIds.has(q.qid)).length,
    ].map(String)
  })
  const readme = [
    '基连互动 GEO ｜ 博百家职场专项（模拟演练）',
    '',
    '本项目采用职场内容方向的合成候选问题。项目实际名称、受众、品牌、业务和渠道尚未确认。',
    '候选 ' +
      all.length +
      ' 条，按保守规则去重后 ' +
      kept.length +
      ' 条，含 ' +
      cases.size +
      ' 个不同场景。所有候选均待真实需求验证与人工确认。',
    '规划清单包含高价值候选 ' +
      ranks.size +
      ' 条、首批重点 ' +
      focus.size +
      ' 条、选题 ' +
      titleIds.size +
      ' 个、排期 ' +
      days.size +
      ' 天，四个平台共规划 ' +
      bank.sampling.length +
      ' 个探索采样格。',
    '尚无正式签认、有效采样、正式覆盖判定、成稿、发布或实际引用。未绑定外部账号，未调用真实接口。',
    '',
    '去重采用 Unicode 规范化、地区及常见语气词归一、部分同义词和句式规则。相同主题不等于同一需求，仍需逐题查验近义表达。',
    '问题价值从商业意向、明确客群与关键词、行动及风险语境、已关联需求等信号评分。先选场景主问，平衡场景与角度，再按分数规划。分数仅用于排序。',
    '服务交付前需确认主体和渠道，补入真实需求及供给资料，在智能词库完成独立意图复核与客户签认。只有正式轮次才能进行合同统计。',
    '总表.xlsx 与各 CSV 的问题按稳定编号关联。首批记录未进入正式账，采样格是待办，选题未自动转成稿件。',
    '时间按北京时间，首日为本次生成日期 ' + date(bank.started) + '。',
  ].join('\n')
  const tables: Record<string, string[][]> = {
    候选问题: questionSheet(all),
    分类与去重: [['职场方向', '总数', '场景数', '规则去重候选', '高价值', '首批重点', '选题'], ...byTheme],
    意图核对: [
      ['问题ID', '用户原问', '归一意图', '工作场景', '归并到', '当前状态'],
      ...all.map((q) => [
        q.qid,
        q.text,
        intentKey(q.text),
        q.original['工作场景'],
        q.parent || '',
        q.reason,
      ]),
    ],
    高价值候选: questionSheet(bank.high.map((id) => byId.get(id)!)),
    首批重点: questionSheet(bank.focus.map((id) => byId.get(id)!)),
    选题规划: planSheet(bank.plans),
    月度排期: [['计划日', '日期', '选题数', '目标问题', '已成稿', '已审核', '已发布', '性质'], ...dates],
    探索采样计划: [['问题ID', '原问', '平台', '本轮判定', '实际进度', '类型'], ...tasks],
  }
  const book = await write(
    Object.entries(tables).map(([sheet, rows]) => ({
      sheet,
      stickyRowsCount: 1,
      stickyColumnsCount: 1,
      autoFilter: { from: { row: 1, column: 1 }, to: { row: rows.length, column: rows[0].length } },
      columns: rows[0].map((s) => ({ width: /说明|原问|问句|意图|场景|选题|目标问题/.test(s) ? 48 : 19 })),
      data: rows.map((r, i) =>
        r.map((s) =>
          i ? s : { value: s, fontWeight: 'bold' as const, backgroundColor: '#E3F5F2', color: '#153750' },
        ),
      ),
    })),
  ).toArrayBuffer()
  const loaded = await read(book)
  assert.equal(loaded.length, Object.keys(tables).length)
  const files: Record<string, Uint8Array> = {
    '专项说明.txt': strToU8(readme),
    '总表.xlsx': new Uint8Array(book),
    'summary.json': strToU8(JSON.stringify(summary, null, 2)),
  }
  for (const [name, rows] of Object.entries(tables)) {
    const sheet = loaded.find((s) => s.sheet === name)
    assert.equal(sheet?.data.length, rows.length)
    const csv = exportCSV(rows)
    assert.deepEqual(parse(csv, { bom: true }), rows)
    files[name + '.csv'] = strToU8(csv)
  }
  const zipped = zipSync(files, { level: 6 })
  const back = unzipSync(zipped)
  for (const [name, bytes] of Object.entries(files)) assert.deepEqual(back[name], bytes)
  const file = 'GEO-Career.zip'
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(root, name), bytes)
  writeFileSync(join(root, file), zipped)
  writeFileSync(join(root, file + '.sha256'), sha(Buffer.from(zipped)) + '  ' + file + '\n')
  console.info(summary, join(root, file))
} finally {
  db.close()
}
