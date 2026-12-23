import { ensure } from './database'
import { asset } from './resources'
let font: Uint8Array | undefined
export async function registerChinese(doc: PDFKit.PDFDocument) {
  font ??= new Uint8Array(await asset('/ReportSC.otf'))
  ensure(font.byteLength > 1024, '报告字体不可用，请重新加载站点')
  doc.font(Buffer.from(font))
}
