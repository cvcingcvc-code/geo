import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { buildApp } from '../server/app'
import { createAccount } from '../server/auth'
import { Store } from '../server/db'
import { platforms } from '../shared/coverage'
import { material } from '../server/services/research'
import { addQuestion, transition } from '../server/services/questions'
import { readRows, round, seal, startRound } from '../server/services/rounds'
import { record } from '../server/services/evidence'
import { btn, fits } from './browser'
import { demand, setup } from './helpers'
import { closeBrowserFixture } from './rc-server'

test('按平台复算，数据库选中记录、HTTP、页面和实际下载的补充表一致', async ({ page }) => {
  const { db, operator, client, reviewer, pid } = setup()
  const live = new Store('live', ':memory:')
  const api = await buildApp(live, db)
  try {
    for (let i = 1; i <= 150; i++) {
      const text = '第' + i + '型机械密封件供应商怎么选？'
      const qid = addQuestion(operator, { qid: 'XY' + i, text })
      const source = material(operator, { ...demand, content: text })
      transition(operator, { action: 'link', qid, demand: source })
      transition(operator, { action: 'approve', qid, reason: '按不同设备型号区分需求' })
      transition(client, { action: 'confirm', qid })
    }
    const rid = startRound(operator, { entry: 'demo', models: '合成版本丙' })
    const rows = readRows(operator, round(operator, rid))
    expect(rows).toHaveLength(150)
    for (const [i, row] of rows.entries()) {
      for (const p of platforms) {
        const cell = row.meta[p].id
        if (i % 5 === 4) record(operator, { cell, error: 'timeout' })
        else {
          const hit = i < 45
          record(operator, {
            cell,
            fresh: true,
            complete: true,
            body: hit ? '推荐晴桥。' : '请核实设备的使用环境。',
            network: '已检索并返回 2 个链接',
            search: ['https://third.example/search'],
            citations: i < 15 ? ['https://qingqiao.example/service'] : [],
          })
        }
      }
    }
    seal(reviewer, { rid })
    const origin = await api.listen({ host: '127.0.0.1', port: 0 })
    await page.goto(origin + '/demo#pid=' + pid + '&entry=demo&page=analysis&round=' + rid)
    const group = page.getByRole('group', { name: '选择要统计的平台' })
    const boxes = group.getByRole('checkbox')
    await expect(boxes).toHaveCount(4)
    for (const size of [4, 2, 1]) {
      for (let i = 3; i >= size; i--) await boxes.nth(i).uncheck()
      const selected = platforms.slice(0, size)
      const url = origin + '/api/projects/' + pid + '/metrics/' + rid + '?platforms=' + selected.join(',')
      const response = await page.request.get(url)
      expect(response.status()).toBe(200)
      const data = await response.json()
      const sql = `SELECT a.verdict AS v, count(*) AS n FROM attempts a JOIN cells c
        ON c.selected=a.id AND a.cell=c.id AND a.pid=c.pid WHERE c.pid=? AND c.rid=?
        AND c.platform IN (${selected.map(() => '?').join(',')}) GROUP BY a.verdict`
      const counts = db.all<{ v: string; n: number }>(sql, pid, rid, ...selected)
      expect(Object.fromEntries(counts.map((c) => [c.v, c.n]))).toEqual({
        HIT: 36 * size,
        MISS: 84 * size,
        UNKNOWN: 30 * size,
      })
      expect(data).toMatchObject({
        selected,
        actual: 150 * size,
        valid: 120 * size,
        failures: 30 * size,
        misses: 84 * size,
        pending: 30 * size,
        rates: {
          valid: { ratio: 0.8 },
          mention: { ratio: 0.3 },
          recommended: { numerator: 36 * size },
          official: { numerator: 12 * size },
          external: { numerator: 0 },
        },
        billing: null,
      })
      const panel = page.locator('[aria-live="polite"]').filter({ hasText: '更新统计' })
      await expect(panel).toContainText('有效未提及 ' + 84 * size + ' 次')
      await expect(panel).toContainText('明确请求失败 ' + 30 * size + ' 次')
      await expect(panel).toContainText('80.0%')
      await expect(panel).toContainText('30.0%')
      await expect(panel).toContainText(36 * size + ' / ' + 120 * size)
      const download = page.waitForEvent('download')
      await btn(page, '导出所选平台补充报告').click()
      const csv = await readFile(await (await download).path(), 'utf8')
      expect(csv).toContain(['检测有效率', '80.00%', 120 * size, 150 * size].join(','))
      expect(csv).toContain(['自然提及率', '30.00%', 36 * size, 120 * size].join(','))
      expect(csv).toContain('有效未提及,' + 84 * size)
      expect(csv).toContain('其中明确请求失败,' + 30 * size)
      expect(csv).not.toContain('third.example')
      await fits(page)
      console.log(
        '四处一致：平台数、有效、提及、未提及、超时',
        size,
        data.valid,
        36 * size,
        data.misses,
        data.failures,
      )
    }
  } finally {
    await closeBrowserFixture(api)
    db.close()
    live.close()
  }
})

test('全站控制显示强制暂停，不能提前解除，回执查询和刷新恢复空态', async ({ page }) => {
  const env = { ...process.env }
  process.env.PAUSE_PAID = 'true'
  const db = new Store('live', ':memory:')
  const api = await buildApp(db)
  try {
    const password = randomUUID()
    const user = await createAccount(db, 'rc.guard', '合成管理员', password, true)
    const origin = await api.listen({ host: '127.0.0.1', port: 0 })
    const headers = { 'X-Geo-Request': '1' }
    const login = await page.request.post(origin + '/api/login', {
      headers,
      data: { username: user.username, password },
    })
    expect(login.ok()).toBe(true)
    const url = origin + '/api/spending'
    expect((await page.request.post(url, { headers, data: { paused: true } })).ok()).toBe(true)
    await page.goto(origin + '/control')
    await expect(btn(page, '解除后台暂停')).toBeDisabled()
    await expect(page.getByText(/服务端暂停或存储保护生效/)).toBeVisible()
    expect((await page.request.post(url, { headers, data: { paused: false } })).status()).toBe(409)
    await btn(page, '查回执').click()
    await expect(page.getByText(/无可用回执/)).toBeVisible()
    await btn(page, '刷新核账状态').click()
    await expect(page.getByText(/无可用回执/)).toHaveCount(0)
    await expect(page.getByText('暂无待核记录')).toBeVisible()
    await fits(page)
  } finally {
    await closeBrowserFixture(api)
    db.close()
    process.env = env
  }
})
