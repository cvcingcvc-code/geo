export { offlinePage } from '../server/services/offline-page'
// 此构建不包含供应商客户端、联网适配器和任何外发凭据。
export { pageText } from '../server/adapters/page-text'
const disabled = (): never => {
  throw new Error('独立演示版没有外发权限')
}
export const inspectWeb = disabled,
  send = disabled,
  askModel = disabled,
  modelInput = disabled,
  applySuggestion = disabled
export const providers = Object.freeze({}),
  providerFingerprint = disabled,
  configured = () => false
export const assistSchema = { extend: disabled }
