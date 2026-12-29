import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { ensure, Problem } from './db'

// 访客手机号和跟进正文只存密文，查重使用独立派生的带密钥摘要。
export function leadKey(value = process.env.GEO_LEAD_KEY) {
  ensure(value && /^[0-9a-f]{64}$/i.test(value), '未配置有效的咨询保护密钥，暂不接收联系方式', 503)
  return Buffer.from(value, 'hex')
}
const previousKey = () =>
  process.env.GEO_LEAD_PREVIOUS_KEY ? leadKey(process.env.GEO_LEAD_PREVIOUS_KEY) : null
const derive = (raw: Buffer, label: string) =>
  createHmac('sha256', raw)
    .update('geo.sales.v1/' + label)
    .digest()
export const keyTag = (raw: Buffer) => derive(raw, 'version').subarray(0, 12).toString('hex')
export function seal(value: string, scope: string) {
  const raw = leadKey()
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', derive(raw, 'payload'), nonce)
  cipher.setAAD(Buffer.from(scope))
  const payload = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return keyTag(raw) + '.' + Buffer.concat([nonce, cipher.getAuthTag(), payload]).toString('base64url')
}
export function open(value: string, scope: string) {
  const [tag, packed] = value.split('.')
  const raw = [leadKey(), previousKey()].find((candidate) => candidate && keyTag(candidate) === tag)
  ensure(raw, '无法读取受保护记录，请管理员核对密钥版本', 503)
  try {
    const buf = Buffer.from(packed, 'base64url')
    const decipher = createDecipheriv('aes-256-gcm', derive(raw, 'payload'), buf.subarray(0, 12))
    decipher.setAAD(Buffer.from(scope))
    decipher.setAuthTag(buf.subarray(12, 28))
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8')
  } catch {
    throw new Problem('受保护记录校验失败，请联系管理员', 503)
  }
}
export const match = (phone: string, company: string) =>
  createHmac('sha256', derive(leadKey(), 'lookup'))
    .update(JSON.stringify([phone, company.normalize('NFKC').toLowerCase().replace(/\s/g, '')]))
    .digest('hex')
