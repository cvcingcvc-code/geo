import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { relative, resolve, join } from 'node:path'
import initSqlJs from 'sql.js'
import { unzipSync, zipSync } from 'fflate'

const dir = resolve('netlify-site')
const archive = resolve('delivery/GEO-Netlify.zip')
const option = process.argv[2]
const digest = (data) => createHash('sha256').update(data).digest('hex')
function readDir() {
  const contents = {}
  for (const item of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (item.isDirectory()) continue
    assert(item.isFile(), '发布包中不允许链接')
    const path = join(item.parentPath, item.name)
    contents[relative(dir, path).replaceAll('\\', '/')] = new Uint8Array(readFileSync(path))
  }
  return contents
}
function validateReport(bytes) {
  const pdf = Buffer.from(bytes).toString('latin1')
  assert.match(pdf, /^%PDF-1\.\d/)
  const offset = pdf.match(/startxref\s+(\d+)\s+%%EOF\s*$/)?.[1]
  assert(offset && pdf.startsWith('xref', Number(offset)), '公开报告缺少完整的 PDF 索引')
  assert((pdf.match(/\/Type\s+\/Page\b/g) ?? []).length >= 10, '公开报告应包含全部 150 题')
  assert.match(pdf, /\/FontFile3\b/)
  assert.match(pdf, /\/ToUnicode\b/)
  for (const text of ['基连互动 GEO', '检索覆盖'])
    assert(pdf.includes(Buffer.from(text, 'utf16le').swap16().toString('latin1')), '报告元数据不匹配')
  // PDFKit 的对象均按行输出，检查字典项时不扫描压缩的字体和页面流。
  const objects = pdf.replace(/\nstream\r?\n[\s\S]*?\nendstream\b/g, '')
  assert(
    !/\/(?:JavaScript|JS|OpenAction|Launch|URI|EmbeddedFiles?|Encrypt)\b/.test(objects),
    '公开报告包含非预期对象',
  )
}

function validate(files) {
  const asText = (name) => new TextDecoder().decode(files[name])
  const manifest = JSON.parse(asText('runtime-cache.json'))
  assert.equal(manifest.realm, 'demo')
  assert.equal(manifest.algorithm, 'SHA-256')
  assert.match(manifest.version, /^[a-f0-9]{20}$/)
  const resources = ['assets/ReportSC.otf', 'assets/engine.wasm', 'assets/demo-cache.bin']
  const names = Object.keys(files).filter((name) => name !== 'runtime-cache.json')
  assert.deepEqual(names.map((n) => '/' + n).sort(), Object.keys(manifest.files).sort())
  const runtime = names.filter((name) => /^assets\/runtime-[\w-]+\.js$/.test(name))
  assert.equal(runtime.length, 1, '需要唯一的演示工作线程脚本')
  const required = [
    'index.html',
    'preview/index.html',
    'demo/index.html',
    'login/index.html',
    'overview.js',
    'assets/evidence.bin',
    'workbench.html',
    '_headers',
    '_redirects',
    'OFL.txt',
    'THIRD-PARTY.txt',
    'geo-sw.js',
    'logo.svg',
    'GEO_template.csv',
    'GEO-report.pdf',
    'GEO-report.xlsx',
    'GEO-delivery.zip',
    ...resources,
    ...runtime,
  ]
  for (const name of required) assert(files[name]?.byteLength > 0, '缺少资源 ' + name)
  const worker = [runtime[0], ...names.filter((n) => n.startsWith('assets/lazy-'))].map(asText).join('\n')
  for (const name of names) {
    assert(
      required.includes(name) ||
        /^assets\/(?:index-[\w-]+\.(?:css|js)|(?:library|Diagnosis|Showcase|SamplingProgress)-[\w-]+\.css|(?:portable-start|lazy|page-writing|page-library)-[\w-]+\.js)$/.test(
          name,
        ),
      '禁止发布 ' + name,
    )
    const hash = digest(files[name])
    assert.equal(hash, manifest.files['/' + name], name + ' 摘要不一致')
    if (resources.includes(name)) assert(worker.includes(hash), name + ' 未纳入工作线程校验')
    if (name.endsWith('.js') || name.endsWith('.html'))
      assert.doesNotMatch(
        asText(name),
        /-----BEGIN [^-\n]*PRIVATE KEY-----|https?:\/\/(?:api\.deepseek\.com|dashscope\.aliyuncs\.com|ark\.cn-beijing\.volces\.com|api\.netlify\.com)\//,
      )
  }
  validateReport(files['GEO-report.pdf'])
  const reportFiles = unzipSync(files['GEO-delivery.zip'])
  for (const ext of ['pdf', 'xlsx'])
    assert.equal(digest(reportFiles['report.' + ext]), digest(files['GEO-report.' + ext]))
  assert(unzipSync(files['GEO-report.xlsx'])['xl/workbook.xml'])
  assert.equal(new TextDecoder().decode(reportFiles['coverage.csv']).trim().split('\n').length, 151)
  const overview = asText('index.html')
  assert.equal(asText('preview/index.html'), overview)
  assert.equal(asText('demo/index.html'), asText('workbench.html'))
  assert.equal(asText('login/index.html'), asText('workbench.html'))
  assert.match(overview, /data-geo-preview/)
  assert.match(overview, /src=["']\/overview\.js["']/)
  assert.doesNotMatch(overview, /src=["']\/assets\/index-[\w-]+\.js["']/)
  const workbench = asText('workbench.html')
  for (const html of [overview, workbench])
    assert(/href=["']\/GEO-report\.pdf["']/.test(html), '缺少公开 PDF 下载入口')
  assert(/<div id="root">\s*<main data-geo-fallback/.test(workbench), '工作台缺少静态概览')
  assert(workbench.includes('href="/preview/"'), '工作台缺少完整预览链接')
  assert(workbench.includes('模拟数据，非平台实测'), '工作台静态概览缺少演示提示')
  const boot = workbench.match(
    /id="geo-sample" type="application\/octet-stream">([A-Za-z0-9+/=]+)<\/script>/,
  )?.[1]
  assert(boot, '工作台缺少首屏样例')
  const snapshot = JSON.parse(gunzipSync(Buffer.from(boot, 'base64')).toString())
  const evidence = JSON.parse(gunzipSync(files['assets/evidence.bin']).toString())
  assert.equal(snapshot.session.demo, true)
  assert.equal(snapshot.session.projects.length, 2)
  for (const state of Object.values(snapshot.workspaces)) {
    assert.equal(state.customerOutcomes.before, null)
    assert.equal(state.customerOutcomes.current, null)
  }
  const first = snapshot.workspaces[snapshot.session.projects[0].id]
  assert.equal(first.summary.FOUND, 68)
  assert.equal(first.rows.length, 150)
  assert.equal(Object.keys(evidence).length, 1200)
  assert.equal(evidence[first.rows[0].meta.doubao.id].cell.qid, 'S001')
  for (const ext of ['js', 'css']) {
    const entry = names.find((name) => name.startsWith('assets/index-') && name.endsWith('.' + ext))
    assert(entry && workbench.includes('/' + entry), '工作台未引用构建资源 ' + ext)
  }
  assert.match(asText('geo-sw.js'), /\.unregister\(/)
  assert.doesNotMatch(asText('geo-sw.js'), /addEventListener\(\s*['"]fetch['"]/)
  assert.match(asText('_headers'), /connect-src 'self'/)
  assert.match(asText('_headers'), /frame-ancestors 'none'/)
  const redirects = asText('_redirects')
  assert.match(redirects, /^\/preview\/?\s+\/index\.html\s+200!?\s*$/m)
  for (const route of ['demo', 'login'])
    assert.match(redirects, new RegExp('^/' + route + '/?\\s+/workbench\\.html\\s+200!?\\s*$', 'm'))
  assert(WebAssembly.validate(files['assets/engine.wasm']))
  return manifest.version
}

async function checkDatabase(files) {
  const SQL = await initSqlJs({ wasmBinary: files['assets/engine.wasm'] })
  const db = new SQL.Database(gunzipSync(files['assets/demo-cache.bin']))
  const rows = (sql) => db.exec(sql)[0]?.values ?? []
  const count = (table, condition = '1') =>
    rows('SELECT count(*) FROM ' + table + ' WHERE ' + condition)[0][0]
  try {
    assert.deepEqual(rows('PRAGMA integrity_check'), [['ok']])
    assert.deepEqual(rows('PRAGMA foreign_key_check'), [])
    assert.deepEqual(rows('SELECT name FROM realm'), [['demo']])
    assert.deepEqual(rows('SELECT name FROM projects ORDER BY name'), [
      ['云溪咨询 · 练习项目'],
      ['青岚数字科技'],
    ])
    assert.deepEqual(rows('SELECT username FROM users ORDER BY username').flat(), [
      'demo.admin',
      'demo.customer',
      'demo.operator',
      'demo.reviewer',
    ])
    assert.equal(count('users', 'password IS NOT NULL'), 0)
    for (const table of [
      'sessions',
      'attachments',
      'shares',
      'jobs',
      'costs',
      'web_checks',
      'suggestions',
      'receipts',
      'settlements',
      'releases',
      'diagnosis_schedules',
      'consultation_leads',
      'website_audits',
      'sampling_drafts',
      'project_memberships',
      'billing_orders',
      'customer_outcomes',
    ])
      assert.equal(count(table), 0, table)
    assert.equal(count('rounds'), 2)
    assert.equal(count('rounds', "entry='demo' AND sealed IS NOT NULL"), 2)
    assert.equal(count('cells'), 1200)
    assert.equal(count('attempts'), 1160)
    assert.equal(count('attempts', "channel='模拟数据'"), 1160)
    for (const [proof, hash] of rows('SELECT proof,digest FROM attempts')) assert.equal(digest(proof), hash)
    assert.deepEqual(
      rows(
        `SELECT verdict,count(*) FROM cells WHERE rid=(SELECT id FROM rounds WHERE no=2) GROUP BY verdict ORDER BY verdict`,
      ),
      [
        ['HIT', 100],
        ['MISS', 480],
        ['UNKNOWN', 20],
      ],
    )
    assert.deepEqual(
      rows(`SELECT category,count(*) FROM (SELECT qid, CASE WHEN SUM(verdict='HIT')>0 THEN 'HIT' WHEN SUM(verdict='MISS')=4 THEN 'MISS' ELSE 'UNKNOWN' END AS category
  FROM cells WHERE rid=(SELECT id FROM rounds WHERE no=2) GROUP BY qid) GROUP BY category ORDER BY category`),
      [
        ['HIT', 68],
        ['MISS', 62],
        ['UNKNOWN', 20],
      ],
    )
  } finally {
    db.close()
  }
}
const files = option && option !== '--pack' ? unzipSync(readFileSync(option)) : readDir()
const version = validate(files)
await checkDatabase(files)
if (option === '--pack') {
  mkdirSync('delivery', { recursive: true })
  const zip = zipSync(files, { level: 9 })
  validate(unzipSync(zip))
  writeFileSync(archive, zip)
  writeFileSync(archive + '.sha256', digest(zip) + '  GEO-Netlify.zip\n')
  console.log('已打包 delivery/GEO-Netlify.zip', zip.byteLength, 'bytes', digest(zip))
}
console.log(
  '已核对版本',
  version,
  '资源',
  Object.keys(files).length,
  '项。仅含演示数据，2 个项目、2 轮、1,160 次模拟采样，无密码、会话、上传附件及付费任务。',
)
