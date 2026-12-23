import { publicReport } from './public-report'
import { mkdirSync, renameSync } from 'node:fs'
import { build as viteBuild } from 'vite'
import { build } from 'esbuild'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import assert from 'node:assert/strict'

const root = process.cwd()
const output = resolve('netlify-site')
const file = (name: string) => join(output, name)
const digest = (input: Uint8Array | string) => createHash('sha256').update(input).digest('hex')

// 使用独立的空目录和内存数据库生成固定演示。启动时不加载仓库 .env 或 .data。
async function makeSeed() {
  const temp = mkdtempSync(join(tmpdir(), 'geo-seed-'))
  try {
    process.chdir(temp)
    const { Store } = await import('../server/db')
    const { seedDemo } = await import('../server/demo')
    const db = new Store('demo', ':memory:')
    try {
      seedDemo(db)
      assert.equal(db.count('SELECT COUNT(*) AS n FROM projects'), 2)
      assert.equal(db.count('SELECT COUNT(*) AS n FROM attempts'), 1160)
      assert.equal(db.count('SELECT COUNT(*) AS n FROM users WHERE password IS NOT NULL'), 0)
      for (const name of ['sessions', 'jobs', 'costs', 'attachments', 'shares']) {
        assert.equal(db.count('SELECT COUNT(*) AS n FROM ' + name), 0)
      }
      const { exportData } = await import('../server/services/reports')
      const { demoAccounts, access } = await import('../server/auth')
      const { pid, id } = db.one<{ pid: string; id: string }>('SELECT pid,id FROM rounds WHERE no=2')
      const d = exportData(access(db, demoAccounts(db).customer, pid), id, {})
      writeFileSync(file('index.html'), publicReport(d, root))
      const { instantDemo } = await import('./instant-demo')
      const { boot, evidence } = instantDemo(db)
      const payload = gzipSync(boot, { level: 9 }).toString('base64')
      const workbench = readFileSync(file('workbench.html'), 'utf8')
      assert.match(workbench, /<div id="root"><\/div>/)
      writeFileSync(
        file('workbench.html'),
        workbench.replace(
          '</body>',
          `<script id="geo-sample" type="application/octet-stream">${payload}</script></body>`,
        ),
      )
      writeFileSync(file('assets/evidence.bin'), gzipSync(evidence, { level: 9 }))
      const path = join(temp, 'sample.sqlite')
      db.run('VACUUM INTO ?', path)
      writeFileSync(file('assets/demo-cache.bin'), gzipSync(readFileSync(path), { level: 9 }))
    } finally {
      db.close()
    }
  } finally {
    process.chdir(root)
    rmSync(temp, { recursive: true, force: true })
  }
}

await viteBuild({
  mode: 'netlify',
  define: { 'import.meta.env.VITE_RUNTIME_URL': JSON.stringify('/assets/runtime-geo.js') },
  envDir: false,
  publicDir: false,
  build: { outDir: output, emptyOutDir: true, sourcemap: false },
})
renameSync(file('index.html'), file('workbench.html'))
copyFileSync(resolve('netlify-demo/overview.js'), file('overview.js'))
copyFileSync(resolve('netlify-demo/retire.js'), file('geo-sw.js'))
for (const name of ['logo.svg', 'GEO_template.csv']) copyFileSync(resolve('public', name), file(name))
copyFileSync(resolve('netlify-demo/res/OFL.txt'), file('OFL.txt'))
copyFileSync(resolve('netlify-demo/res/ReportSC.otf'), file('assets/ReportSC.otf'))
copyFileSync(resolve('node_modules/sql.js/dist/sql-wasm-browser.wasm'), file('assets/engine.wasm'))
await makeSeed()
// 独立入口确保未启用重写的静态托管也能分别打开报表和工作台。
for (const route of ['preview', 'demo', 'login']) {
  mkdirSync(file(route), { recursive: true })
  copyFileSync(file(route === 'preview' ? 'index.html' : 'workbench.html'), file(route + '/index.html'))
}

const assets: Record<string, string> = {}
for (const item of readdirSync(output, { recursive: true, withFileTypes: true })) {
  if (!item.isFile()) continue
  const full = join(item.parentPath, item.name)
  const path = '/' + relative(output, full).replaceAll('\\', '/')
  assets[path] = digest(readFileSync(full))
}
const version = digest(JSON.stringify(assets)).slice(0, 20)
const replacements: Record<string, string> = {
  'server/db': 'database',
  'server/services/chinese-font': 'font',
  'server/adapters': 'disabled',
  'server/adapters/web': 'disabled',
  'server/agents/assist': 'disabled',
}
const browserModules: Record<string, string> = {
  'node:crypto': 'netlify-demo/crypto.ts',
  pdfkit: 'node_modules/pdfkit/js/pdfkit.standalone.js',
  'csv-parse/sync': 'node_modules/csv-parse/dist/esm/sync.js',
  'csv-stringify/sync': 'node_modules/csv-stringify/dist/esm/sync.js',
}
const bundled = await build({
  entryPoints: { 'runtime-geo': 'netlify-demo/worker.ts' },
  outdir: file('assets'),
  splitting: true,
  chunkNames: 'lazy-[hash]',
  bundle: true,
  minify: true,
  target: 'es2022',
  platform: 'browser',
  format: 'esm',
  metafile: true,
  // PDFKit 仅在既无 document 也无 location 的 Node 分支调用 require('url')。
  external: ['url'],
  legalComments: 'eof',
  inject: [resolve('netlify-demo/buffer.ts')],
  define: {
    'process.env': '{}',
    global: 'globalThis',
    GEO_ASSETS: JSON.stringify(
      Object.fromEntries(
        ['/assets/ReportSC.otf', '/assets/demo-cache.bin', '/assets/engine.wasm'].map((path) => [
          path,
          assets[path],
        ]),
      ),
    ),
  },
  plugins: [
    {
      name: 'local-only',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, (args) => {
          if (Object.hasOwn(browserModules, args.path)) return { path: resolve(browserModules[args.path]) }
          if (args.path.startsWith('.') && args.importer.startsWith(resolve('server'))) {
            const key = relative(root, resolve(args.resolveDir, args.path)).replaceAll('\\', '/')
            if (Object.hasOwn(replacements, key))
              return { path: resolve('netlify-demo', replacements[key] + '.ts') }
          }
        })
      },
    },
  ],
})
const packages = new Set(['react', 'react-dom', 'scheduler', 'lucide-react'])
for (const input of Object.keys(bundled.metafile.inputs)) {
  if (input.startsWith('server/adapters/') && input !== 'server/adapters/page-text.ts')
    throw new Error('构建包含在线适配器 ' + input)
  assert(
    ![
      'server/db.ts',
      'server/app.ts',
      'server/agents/assist.ts',
      'server/services/chinese-font.ts',
    ].includes(input),
    input,
  )
  const id = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(input)?.[1]
  if (id) packages.add(id)
}
const notices = Array.from(packages)
  .sort()
  .map((id) => {
    const dir = resolve('node_modules', id)
    const name = readdirSync(dir).find((x) => /^licen[sc]e(\.(md|txt))?$/i.test(x))
    assert(name, '缺少许可声明 ' + id)
    return id + '\n\n' + readFileSync(join(dir, name), 'utf8').trim()
  })
writeFileSync(file('THIRD-PARTY.txt'), notices.join('\n\n----------------\n\n') + '\n')
for (const name of ['_headers', '_redirects']) copyFileSync(resolve('netlify-demo', name), file(name))
const files = { ...assets }
for (const name of readdirSync(file('assets')).filter((x) => /^lazy-[\w-]+\.js$/.test(x)))
  files['/assets/' + name] = digest(readFileSync(file('assets/' + name)))
for (const name of ['assets/runtime-geo.js', 'THIRD-PARTY.txt', '_headers', '_redirects'])
  files['/' + name] = digest(readFileSync(file(name)))
writeFileSync(
  file('runtime-cache.json'),
  JSON.stringify({ version, realm: 'demo', algorithm: 'SHA-256', files }, null, 2) + '\n',
)
console.log('Netlify 在线演示版本', version)
