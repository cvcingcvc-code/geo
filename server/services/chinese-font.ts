import { existsSync } from 'node:fs'
import { ensure } from '../db'
export function registerChinese(doc: PDFKit.PDFDocument) {
  const fonts = [
    process.env.PDF_FONT,
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    'C:/Windows/Fonts/msyh.ttc',
    '/System/Library/Fonts/PingFang.ttc',
  ]
  const path = fonts.find((f): f is string => !!f && existsSync(f))
  ensure(path, '未找到中文字体，请设置 PDF_FONT 或使用浏览器打印', 503)
  if (path.endsWith('.ttc'))
    doc.font(
      path,
      process.env.PDF_FONT_FACE ||
        (path.includes('msyh')
          ? 'MicrosoftYaHei'
          : path.includes('PingFang')
            ? 'PingFangSC-Regular'
            : 'NotoSansCJKsc-Regular'),
    )
  else doc.font(path)
}
