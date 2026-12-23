import { parse, type DefaultTreeAdapterMap } from 'parse5'
import { ensure, sha } from '../db'
export function pageText(html: string) {
  ensure(Buffer.byteLength(html) <= 1024 * 1024, '单页材料不得超过 1 MB')
  const root = parse(html, { scriptingEnabled: false })
  const ignore = new Set([
    'script',
    'style',
    'noscript',
    'template',
    'iframe',
    'svg',
    'nav',
    'footer',
    'form',
    'object',
    'embed',
    'aside',
    'header',
  ])
  const parts = { title: [] as string[], main: [] as string[], body: [] as string[] }
  type Frame = { node: DefaultTreeAdapterMap['node']; kind: keyof typeof parts | null; depth: number }
  const stack: Frame[] = [{ node: root, kind: null, depth: 0 }]
  let visited = 0
  while (stack.length) {
    const { node, depth, kind } = stack.pop()!
    ensure(++visited < 50000 && depth < 160, '页面过于复杂')
    let next = kind
    if ('tagName' in node) {
      if (
        ignore.has(node.tagName) ||
        node.attrs.some((a) => a.name === 'hidden' || (a.name === 'aria-hidden' && a.value === 'true'))
      )
        continue
      if (node.tagName === 'title') next = 'title'
      else if (node.tagName === 'body') next = 'body'
      else if (
        ['main', 'article'].includes(node.tagName) ||
        node.attrs.some((a) => a.name === 'role' && a.value === 'main')
      )
        next = 'main'
    }
    if ('value' in node && next) parts[next].push(node.value)
    if ('childNodes' in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--)
        stack.push({ node: node.childNodes[i], depth: depth + 1, kind: next })
  }
  const combine = (s: string[]) => s.join(' ').replace(/\s+/g, ' ').trim()
  const title = combine(parts.title).slice(0, 180)
  const content = combine(parts.main.length ? parts.main : parts.body).slice(0, 5600)
  return { title, content, digest: sha(content) }
}
