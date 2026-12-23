import { z } from 'zod'
import { required } from '../../shared/project'
import { operations, type Ctx } from '../auth'
import { ensure } from '../db'
import { pageText } from '../adapters/page-text'
import { material } from './research'
export function offlinePage(ctx: Ctx, raw: unknown) {
  operations(ctx)
  const { html, locator, permission } = z
    .object({ html: required(500000), locator: required(900), permission: required(500) })
    .parse(raw)
  const parsed = pageText(html)
  ensure(parsed.content, '没有找到公开正文')
  return material(ctx, {
    kind: 'supply',
    category: '行业资料',
    locator,
    content: parsed.content,
    unit: '离线授权网页',
    dedup: '按脱敏正文归并',
    permission,
    occurred: Date.now(),
  })
}
