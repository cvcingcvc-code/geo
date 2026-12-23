import { z } from 'zod'
import { readable } from '../../shared/monitor'
import { operations, type Ctx } from '../auth'
import { Problem, ensure } from '../db'
import { cellInfo } from './evidence'

// HTTP 边界先检查授权、尺寸及实际解码，再在写事务内重检权限。
export async function checkUpload(ctx: Ctx, raw: unknown) {
  const { action, data } = z.object({ action: z.string(), data: z.unknown() }).parse(raw)
  if (
    action !== '提交检测' ||
    !data ||
    typeof data !== 'object' ||
    !('attachment' in data) ||
    !data.attachment
  )
    return
  operations(ctx)
  const { cell } = z.object({ cell: z.string().max(100) }).parse(data)
  const { rule, r } = cellInfo(ctx, cell)
  if (!readable(rule)) return
  ensure(rule.attachment && r.entry !== 'api' && !r.sealed, '此计划格未开放附件留存')
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(
    z.string().max(2900000).parse(data.attachment),
  )
  ensure(match, '请选择 PNG 或 JPEG 图片')
  const bytes = Buffer.from(match[2], 'base64')
  ensure(bytes.length <= 2097152 && bytes.toString('base64') === match[2], '请上传 2 MB 以内的有效图片')
  const sharp = (await import('sharp')).default
  try {
    const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' })
    const info = await image.metadata()
    ensure(
      info.format === match[1] && (info.pages || 1) === 1 && !info.exif && !info.xmp && !info.iptc,
      '图片含元数据或类型不匹配，请使用已脱敏的单帧图片',
    )
    await image.stats()
  } catch (e) {
    if (e instanceof Problem) throw e
    throw new Problem('图片无法完整解码或超过 1600 万像素')
  }
}
