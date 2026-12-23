import { useState } from 'react'
import { platformNames, platforms, entries } from '../../shared/coverage'
import { errors } from '../../shared/monitor'
import { evidenceHeaders, parseEvidence } from '../../shared/evidence-import'
import { makeWordbook, readWordbook, exportCSV } from '../../shared/wordbank-files'
import { useApp, errorText } from '../api'
import { Action, Alert, CheckBox, Form, Modal } from './UI'

export function EvidenceImport({ close }: { close: () => void }) {
  const {
    state: { round: r, rows },
    act,
  } = useApp()
  const [data, set] = useState<Awaited<ReturnType<typeof parseEvidence>>>([])
  const [error, fail] = useState(''),
    [busy, reading] = useState(false)
  if (!r || r.sealed || r.entry === 'api') return null
  const available = rows.flatMap((row) =>
    platforms.flatMap((p) =>
      row.meta[p].limited || row.meta[p].locked || row.meta[p].count > r.config.retries
        ? []
        : [[r.id, entries[r.entry], row.qid, row.text, platformNames[p], ...Array<string>(9).fill('')]],
    ),
  )
  async function template(xlsx: boolean, chunk: number) {
    const table = [evidenceHeaders, ...available.slice(chunk * 600, chunk * 600 + 600)]
    const blob = xlsx
      ? new Blob([await makeWordbook(table, '采样模板')], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
      : new Blob([exportCSV(table)], { type: 'text/csv;charset=utf-8' })
    const el = document.createElement('a')
    el.href = URL.createObjectURL(blob)
    el.download = '采样模板-' + r!.no + '-' + (chunk + 1) + (xlsx ? '.xlsx' : '.csv')
    el.click()
    setTimeout(() => URL.revokeObjectURL(el.href), 5000)
  }
  async function load(file?: File) {
    set([])
    fail('')
    if (!file) return
    reading(true)
    try {
      if (!/\.(csv|xlsx)$/i.test(file.name) || file.size > 4_000_000)
        throw Error('请选择 4 MB 以内的 CSV 或 XLSX 文件')
      const csv = /\.xlsx$/i.test(file.name)
        ? await readWordbook(await file.arrayBuffer())
        : await file.text()
      const parsed = await parseEvidence(csv, r!.id, r!.entry)
      if (!parsed.length || parsed.length > 600) throw Error('请填写 1 至 600 条采样记录，空行会自动跳过')
      if (new TextEncoder().encode(JSON.stringify(parsed)).byteLength > 4_000_000)
        throw Error('采样正文过大，请分批导入')
      set(parsed)
    } catch (e) {
      fail(errorText(e))
    } finally {
      reading(false)
    }
  }
  return (
    <Modal title="批量回填采样" close={close} wide>
      <p>
        第 {r.no} 轮 · {entries[r.entry]} · 当前可填写 {available.length} 格。只列出有权限且仍可采样的原问。
      </p>
      {Array.from({ length: Math.ceil(available.length / 600) }, (_, i) => (
        <div className="actions" key={i}>
          <Action run={() => template(true, i)}>Excel 模板 {i + 1}</Action>
          <Action run={() => template(false, i)}>CSV 模板 {i + 1}</Action>
        </div>
      ))}
      {!!available.length && (
        <>
          <p>
            保留前五列，按北京时间填写文本（如 2026-12-23
            18:30:05）。新会话和回答完整均填“是”或“否”。网址以中文分号分隔。普通回答缺少联网证据时保留为待核实。
          </p>
          <details>
            <summary>查看异常原因代码</summary>
            <p>
              {Object.entries(errors)
                .map(([k, v]) => v + ' ' + k)
                .join(' · ')}
            </p>
          </details>
          <Form
            label="确认回填"
            cancel={close}
            disabled={busy || !data.length}
            submit={async () => {
              await act(
                '批量采样回填',
                { rid: r.id, approved: true, rows: data },
                '已记录 ' + data.length + ' 格，判定以采样清单为准',
              )
              close()
            }}
          >
            <input
              aria-label="采样记录文件"
              type="file"
              accept=".xlsx,.csv"
              disabled={busy}
              onChange={(e) => void load(e.currentTarget.files?.[0])}
            />
            {error && <Alert kind="bad">{error}</Alert>}
            {busy ? (
              <p>正在读取文件…</p>
            ) : (
              !!data.length && (
                <p>
                  将写入 {data.length} 格，含异常 {data.filter((x) => x.error).length}{' '}
                  格。整批校验失败时不会写入任何一行。
                </p>
              )
            )}
            <CheckBox
              name="accept"
              required
              label="已核对数据来源和授权，移除个人信息及密钥，并确认采样入口、时间和正文与原记录一致"
            />
          </Form>
        </>
      )}
    </Modal>
  )
}
