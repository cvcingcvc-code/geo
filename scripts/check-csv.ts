// 预检只使用内存中的空演示库，不执行检测，不向任何已有企业写入数据。
import { readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { Store, ensure } from '../server/db'
import { demoAccounts, access } from '../server/auth'
import { createProject } from '../server/services/enterprise'
import { importCSV, questions, counts, trial } from '../server/services/questions'

const source = process.argv[2] || 'public/GEO_template.csv'
ensure(
  extname(source).toLocaleLowerCase() === '.csv' && statSync(source).size <= 1_000_000,
  '请选择 1 MB 内的 UTF-8 CSV 文件',
)
const csv = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(source))
const db = new Store('demo', ':memory:')
try {
  const people = demoAccounts(db)
  const pid = createProject(db, people.admin, { name: '独立词单格式检查' })
  const ctx = access(db, people.operator, pid)
  db.transaction(() => {
    importCSV(ctx, { csv })
    importCSV(ctx, { csv })
  })
  const list = questions(ctx),
    totals = counts(list),
    selection = trial(list)
  const cols = [...new Set(list.map((q) => Object.keys(q.original).length))]
  const preview = {
    选购: selection.filter((q) => q.kind === '选购题').length,
    知识: selection.filter((q) => q.kind === '知识题').length,
    格数: selection.length * 4,
  }
  const noAttempts = db.count('SELECT count(*) n FROM attempts') === 0
  const compatible =
    cols.length === 1 &&
    cols[0] === 16 &&
    totals.total === 150 &&
    totals.topics === 15 &&
    totals.buying === 29 &&
    totals.knowledge === 121 &&
    !totals.confirmed &&
    noAttempts &&
    preview.选购 === 6 &&
    preview.知识 === 4
  console.info('重复导入后', totals, '列数', cols, '试问预览', preview, '无实际检测', noAttempts)
  console.info(
    compatible
      ? '符合任务书指定 150 题的数量结构，仍需人工核对原始字段和去重。'
      : '本文件与 150 题验收样例的数量结构不同。模板只含一行。',
  )
  if (process.argv.includes('--expect-150') && !compatible) process.exitCode = 1
} finally {
  db.close()
}
