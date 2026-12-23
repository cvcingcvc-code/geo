// 公式在导入时拒绝；导出为 CSV 时防止电子表格将普通文本作为指令解释。
function toCSV(rows: string[][], exporting: boolean) {
  return (
    '\uFEFF' +
    rows
      .map((cols) =>
        cols
          .map((value) => {
            const cell =
              exporting && /^(?:[\p{Z}\s\p{Cf}]*[=+\-@＝＋－＠]|[\t\r\n])/u.test(value)
                ? "'" + value
                : value
            return /[",\n\r]/.test(cell) ? '"' + cell.replaceAll('"', '""') + '"' : cell
          })
          .join(','),
      )
      .join('\r\n')
  )
}
export const exportCSV = (rows: string[][]) => toCSV(rows, true)
export async function makeWordbook(rows: string[][], sheet = '候选问题') {
  const { default: write } = await import('write-excel-file/universal-single-thread')
  return write(
    rows.map((r, i) =>
      r.map((s) =>
        i ? s : { value: s, fontWeight: 'bold' as const, backgroundColor: '#E4F5F3', color: '#14384D' },
      ),
    ),
    {
      sheet,
      stickyRowsCount: 1,
      stickyColumnsCount: 1,
      autoFilter: { from: { column: 1, row: 1 }, to: { column: rows[0].length, row: rows.length } },
      columns: rows[0].map((name) => ({ width: /问句|选题|说明|原因/.test(name) ? 56 : 19 })),
    },
  ).toArrayBuffer()
}

export async function readWordbook(raw: ArrayBuffer) {
  if (!raw.byteLength || raw.byteLength > 4_000_000) throw Error('请选择 4 MB 内的 .xlsx 文件')
  const [{ unzipSync, strFromU8 }, { readSheet }] = await Promise.all([
    import('fflate'),
    import('read-excel-file/universal-single-thread'),
  ])
  let total = 0,
    count = 0
  // 解压前限制声明大小和文件数，防止稀疏坐标在读表时导致异常内存占用。
  const files = unzipSync(new Uint8Array(raw), {
    filter: (f) => {
      total += f.originalSize
      if (total > 24_000_000 || ++count > 400) throw Error('Excel 内部数据过大，请拆分后导入')
      if (/vbaProject\.bin|^xl\/externalLinks\//i.test(f.name))
        throw Error('不支持宏或外部链接，请先另存为纯值表格')
      return /^xl\/worksheets\/[^/]+\.xml$/i.test(f.name)
    },
  })
  if (!Object.keys(files).length) throw Error('没有可读的工作表')
  for (const data of Object.values(files)) {
    const xml = strFromU8(data)
    if (/<(?:\w+:)?f(?:\s|\/?>)/i.test(xml)) throw Error('Excel 中含公式，请复制为纯值后导入')
    for (const m of xml.matchAll(/\b(?:ref|r)=["'](?:[A-Z]+\d+:)?([A-Z]+)(\d+)["']/gi)) {
      const col = Array.from(m[1].toUpperCase()).reduce((n, v) => 26 * n + v.charCodeAt(0) - 64, 0)
      if (col > 32 || Number(m[2]) > 3001) throw Error('请整理为不超过 32 列、3000 条问题的纯值表格')
    }
  }
  const cells = await readSheet(raw, 1, { detailed: true, trim: false })
  if (cells.length > 3001) throw Error('单次最多导入 3000 行')
  const columns = cells[0]?.length || 0
  if (!columns || columns > 32) throw Error('首行需要 1 到 32 个列名')
  const rows = cells
    .map((row) => {
      if (row.length > columns) throw Error('请补齐首行表头')
      return Array.from({ length: columns }, (_, index) => {
        const cell = row[index]
        if (cell?.formula) throw Error('Excel 中含公式，请先转换为纯值')
        const value = cell?.value
        return value instanceof Date ? value.toISOString() : String(value ?? '')
      })
    })
    .filter((row) => row.some((v) => v.trim()))
  return toCSV(rows, false)
}
