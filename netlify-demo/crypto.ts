import { Buffer } from 'buffer'
import { sha256 } from '@noble/hashes/sha2.js'
import { hmac } from '@noble/hashes/hmac.js'
export const randomBytes = (n: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(n)))
// 浏览器端仅用于检查固定长度的演示附件签名。正式服务始终使用 node:crypto。
export function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  if (a.byteLength !== b.byteLength) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}
export function createHmac(algorithm: string, key: Uint8Array) {
  if (algorithm !== 'sha256') throw new Error('不支持的校验类型')
  return {
    update: (s: string) => ({
      digest: () => Buffer.from(hmac(sha256, key, new TextEncoder().encode(s))).toString('hex'),
    }),
  }
}
// 正式密码逻辑不在演示站点中使用。
export function scrypt(): never {
  throw new Error('演示不接受密码')
}
