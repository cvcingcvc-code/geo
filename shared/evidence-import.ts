import { entries, platformNames, platforms, type Entry } from './coverage'
import { errors } from './monitor'

export const evidenceHeaders = [
  '轮次编号',
  '检测入口',
  '问题编号',
  '冻结原问',
  '平台',
  '采样时间（北京时间）',
  '新会话',
  '回答完整',
  '联网检索过程与结果位置',
  '回答正文',
  '回答链接',
  '检索网址',
  '引用网址',
  '异常原因',
]
const flag = (v: string) => {
  if (v === '是' || v === '否') return v === '是'
  throw Error('新会话和回答完整请填写“是”或“否”')
}
function timestamp(value: string) {
  const time = value.trim().replace(' ', 'T')
  const n = Date.parse(time + '+08:00')
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?$/.test(time) ||
    !Number.isFinite(n) ||
    new Date(n + 28800000).toISOString().slice(0, time.length) !== time
  )
    throw Error('请用北京时间文本，精确到秒')
  return n
}
const urls = (v: string) =>
  v
    .split(/[\n；;]/)
    .map((s) => s.trim())
    .filter(Boolean)
export async function parseEvidence(text: string, rid: string, entry: Entry) {
  const { parse } = await import('csv-parse/browser/esm/sync')
  if (entry === 'api') throw Error('官方 API 轮次只接受自动采样')
  if (text.length > 4_000_000) throw Error('单次最多 4 MB，请分批导入')
  const [header, ...all] = parse(text, {
    bom: true,
    skip_empty_lines: true,
    trim: true,
    max_record_size: 60000,
  }) as string[][]
  if (
    !header ||
    header.length !== evidenceHeaders.length ||
    header.some((v, i) => v !== evidenceHeaders[i])
  )
    throw Error('请保留模板表头')
  return all.flatMap(
    (
      [
        id,
        source,
        qid,
        question,
        name,
        time,
        fresh,
        complete,
        network,
        body,
        url,
        search,
        citations,
        issue,
      ],
      i,
    ) => {
      if (![time, fresh, complete, network, body, url, search, citations, issue].some(Boolean)) return []
      try {
        if (id !== rid || source !== entries[entry]) throw Error('轮次或入口不符')
        const platform = platforms.find((p) => platformNames[p] === name)
        if (!platform) throw Error('平台名称与模板不符')
        const error = issue
          ? Object.entries(errors).find(([key, v]) => key === issue || v === issue)?.[0]
          : ''
        if (error === undefined) throw Error('异常原因请填写指定的异常代码')
        if (!error && !body.trim()) throw Error('需要回答正文或异常原因')
        return [
          {
            qid,
            question,
            platform,
            observed: timestamp(time),
            body,
            network,
            url,
            fresh: flag(fresh),
            complete: flag(complete),
            search: urls(search),
            citations: urls(citations),
            error,
          },
        ]
      } catch (e) {
        throw Error('第 ' + (i + 2) + ' 行，' + (e instanceof Error ? e.message : '内容无效'))
      }
    },
  )
}
