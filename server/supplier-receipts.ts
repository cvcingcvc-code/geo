import { carriesKey } from './adapters/privacy'
import type { Store } from './db'
type Data = Record<string, unknown>
const object = (value: unknown): Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Data) : {}
const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1000000000
    ? value
    : null
export type Receipt = (response: Response, secret: string, payload?: unknown) => void

export function captureReceipt(
  db: Store,
  call: string,
  origin: '初查' | '检测' | '生成',
  provider: string,
  simulated: boolean,
): Receipt {
  return (response, secret, payload) => {
    const data = object(payload)
    const usage = object(data.usage)
    const refs: unknown[] = [
      response.headers.get('x-request-id'),
      response.headers.get('x-tt-logid'),
      data.request_id,
      data.id,
    ]
    const reference = refs.find(
      (v): v is string =>
        typeof v === 'string' &&
        /^[A-Za-z0-9][A-Za-z0-9_.:-]{5,127}$/.test(v) &&
        !/^(?:sk[-_]|bearer|token|secret|password)/i.test(v) &&
        !carriesKey(v, secret) &&
        (!secret || !v.includes(secret)) &&
        !/^1[3-9]\d{9}$/.test(v),
    )
    db.run(
      `INSERT INTO supplier_receipts(call,provider,origin,simulated,http,reference,inputs,outputs,created)
       VALUES(?,?,?,?,?,?,?,?,?)
       ON CONFLICT(call) DO UPDATE SET reference=coalesce(supplier_receipts.reference,excluded.reference),
       inputs=coalesce(supplier_receipts.inputs,excluded.inputs),outputs=coalesce(supplier_receipts.outputs,excluded.outputs)`,
      call,
      provider,
      origin,
      Number(simulated),
      response.status,
      reference ?? null,
      count(usage.input_tokens ?? usage.prompt_tokens),
      count(usage.output_tokens ?? usage.completion_tokens),
      Date.now(),
    )
  }
}

type Row = {
  call: string
  provider: string
  origin: string
  simulated: number
  http: number
  reference: string | null
  inputs: number | null
  outputs: number | null
  created: number
}
export function receiptList(db: Store, call = '') {
  return call
    ? db.all<Row>('SELECT * FROM supplier_receipts WHERE call=?', call)
    : db.all<Row>('SELECT * FROM supplier_receipts ORDER BY created DESC,call LIMIT 30')
}
