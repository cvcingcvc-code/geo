// 按 GEO_START.md 第 9 节迁移，正式应用与测试使用同一个实现。
import test from 'node:test'
import assert from 'node:assert/strict'
import { platforms, resultOf, summarize, compare, type Cell, type Platform } from '../shared/coverage'
import { sample } from '../server/fixtures'

test('全 81 组，缺失格为 UNKNOWN，四格命中也只计一条', () => {
  const states: Cell[] = ['HIT', 'MISS', 'UNKNOWN']
  let combos = 0
  for (const d of states)
    for (const q of states)
      for (const y of states)
        for (const s of states) {
          const a = [d, q, y, s]
          const expected = a.includes('HIT')
            ? 'FOUND'
            : a.every((c) => c === 'MISS')
              ? 'NOT_FOUND'
              : 'PENDING'
          assert.equal(resultOf({ doubao: d, qwen: q, yuanbao: y, deepseek: s }), expected)
          combos++
        }
  assert.equal(resultOf({}), 'PENDING')
  assert.equal(resultOf({ qwen: 'MISS', yuanbao: 'MISS', doubao: 'MISS' }), 'PENDING')
  assert.equal(resultOf({ qwen: 'HIT' }), 'FOUND')
  assert.equal(combos, 81)
})

test('固定两轮 · 600 格，100 个命中，独立覆盖 68', () => {
  type Row = Record<Platform, Cell>
  const make = (prev: boolean): Row[] =>
    Array.from({ length: 150 }, (_, j) => {
      const i = j + 1
      const h = (v: boolean): Cell => (v ? 'HIT' : 'MISS')
      return {
        doubao: h(prev ? i <= 58 || i === 69 || i === 70 : i <= 40),
        qwen: h(!prev && (i <= 10 || (i >= 41 && i <= 60))),
        yuanbao: i >= 131 ? 'UNKNOWN' : h(!prev && (i <= 12 || (i >= 61 && i <= 68))),
        deepseek: h(!prev && i <= 10),
      }
    })
  const a = make(true),
    b = make(false)
  assert.deepEqual(sample(true), a)
  assert.deepEqual(sample(false), b)
  const count = (arr: string[], v: string) => arr.filter((x) => x === v).length
  const total = (r: Row[]) => ['FOUND', 'NOT_FOUND', 'PENDING'].map((t) => count(r.map(resultOf), t))
  assert.deepEqual(total(a), [60, 70, 20])
  assert.deepEqual(total(b), [68, 62, 20])
  assert.deepEqual(
    platforms.map((p) =>
      count(
        b.map((v) => v[p]),
        'HIT',
      ),
    ),
    [40, 30, 20, 10],
  )
  const rows = b.map((cells, i) => ({ cells, change: compare(cells, a[i]) }))
  assert.deepEqual(summarize(rows, 150), {
    total: 150,
    target: 150,
    gap: 0,
    planned: 600,
    valid: 580,
    hits: 100,
    FOUND: 68,
    NOT_FOUND: 62,
    PENDING: 20,
    gained: 10,
    lost: 2,
    kept: 58,
    missed: 60,
    incomparable: 20,
    comparable: 130,
    net: 8,
  })
})
test('合同缺口与有效采样分开，无可比项时没有净增', () => {
  const totals = summarize(
    Array.from({ length: 127 }, () => ({ cells: { qwen: 'HIT' }, change: 'incomparable' })),
    150,
  )
  assert.equal(totals.FOUND, 127)
  assert.equal(totals.planned - totals.valid, 381)
  assert.equal(totals.net, null)
  assert.equal(totals.gap, 23)
  assert.equal(compare(sample(true)[0], sample(false)[0], false), 'incomparable')
})
