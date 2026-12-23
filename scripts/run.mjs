import './check-node.mjs'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
if (existsSync('.env')) process.loadEnvFile()
const dev = process.argv.includes('--dev')
const children = []
function run(...args) {
  const cp = spawn(process.execPath, args, {
    stdio: args.at(-1) === 'server/main.ts' ? ['inherit', 'inherit', 'inherit', 'ipc'] : 'inherit',
  })
  children.push(cp)
  cp.on('exit', (code, signal) => stop(code ?? (signal ? 1 : 0)))
  return cp
}
let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const cp of children) if (cp.exitCode === null && !cp.killed) cp.kill('SIGTERM')
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => stop(0))
if (!dev && !existsSync('dist/index.html')) {
  console.error('请先执行 npm run build')
  process.exit(1)
}
// 迁移及可选的演示初始化完成后再启动后台任务，避免首次启动时并发争写。
run('--import', 'tsx', 'server/main.ts').once('message', (event) => {
  if (stopping || !event.ready) return
  run('--import', 'tsx', 'server/worker.ts')
  if (dev) run('node_modules/vite/bin/vite.js')
})
