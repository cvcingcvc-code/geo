import { channelNotes } from './production'

export const importLabels = ['版本编号', '发布链接', '正文位置', '发布时间（北京时间）']
export function listCSV(lines: (string | number)[][]) {
  return (
    '\ufeff' +
    lines
      .map((line) =>
        line
          .map((x) => {
            const raw = String(x).replace(/[\r\n\t]/g, ' ')
            const value = /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(raw) ? "'" + raw : raw
            return '"' + value.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n')
  )
}

export async function releaseRows(input: string) {
  if (input.length > 2000000) throw Error('CSV 文件请控制在 2 MB 以内')
  const { parse } = await import('csv-parse/browser/esm/sync')
  const [header, ...rows] = parse(input, {
    bom: true,
    skip_empty_lines: true,
    trim: true,
    max_record_size: 8000,
  }) as string[][]
  if (!header || header.length !== importLabels.length || importLabels.some((x, i) => x !== header[i]))
    throw Error('请使用发布回填模板并保留原表头。')
  if (!rows.length || rows.length > 500) throw Error('每次需填写 1 至 500 条发布记录。')
  return rows.map(([versionId, url, position, timestamp], i) => {
    const time = timestamp.trim().replace(' ', 'T')
    const published = Date.parse(time + '+08:00')
    if (
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(time) ||
      !Number.isFinite(published) ||
      new Date(published + 8 * 3600000).toISOString().slice(0, time.length) !== time
    )
      throw Error('第 ' + (i + 2) + ' 行请填写北京时间，如 2026-12-23 16:20:30。')
    if (!versionId || !position || !url)
      throw Error('第 ' + (i + 2) + ' 行请填写版本编号、发布链接与正文位置。')
    return { versionId, url, position, published }
  })
}

type Draft = {
  title: string
  body: string
  version: number
  approved: number | null
  confirmed: number | null
  valid: boolean
}
export function channelDraft(v: Draft, channel: string, kind: '自动' | 'Markdown' | '纯文本', note = '') {
  if (!v.valid) throw Error('事实已失效，请重新核实后再导出')
  const markdown = kind === 'Markdown' || (kind === '自动' && channel === 'CSDN')
  const status =
    v.approved && v.confirmed ? '已批准版本 · 发布前请核对渠道及正文' : '内部待审草稿 · 请勿发布'
  const title = v.title.replace(/[\r\n]/g, ' ')
  const paragraphs = v.body
    .replace(/【事实 [^】]+】/g, '')
    .replace(/^【词条 [^】]+】/gm, '@@')
    .split('\n')
  const escape = (s: string) =>
    s
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replace(/[\\`*_{}\[\]()#+.!|~-]/g, '\\$&')
  const content = paragraphs.map((line) => {
    const question = line.startsWith('@@')
    const value = question ? line.slice(2) : line
    if (markdown) return (question ? '## ' : '') + escape(value)
    if (question && channel === '知乎') return '问题 · ' + value
    if (question && channel === '小红书') return '【' + value + '】'
    return value
  })
  const instructions = channelNotes[channel] || note || '请核对登记的自定义渠道、署名和授权范围。'
  const info = [
    status + ' · V' + v.version,
    '目标渠道 · ' + channel,
    instructions,
    '以下为排版预览，正式发稿请与批准版本逐段比对。',
  ]
  return {
    ext: markdown ? 'md' : 'txt',
    body: markdown
      ? info.map((line) => '> ' + escape(line)).join('\n') +
        '\n\n# ' +
        escape(title) +
        '\n\n' +
        content.join('\n\n')
      : info.join('\n') +
        '\n\n' +
        title +
        '\n\n' +
        content.join(/公众号|小红书|知乎/.test(channel) ? '\n\n' : '\n'),
  }
}
