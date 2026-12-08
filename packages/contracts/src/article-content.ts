import type { schemas } from './generated'
import { Lexer, type Token } from 'marked'

export function safeExternalUrl(value: string): string | null {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.toString() : null
  } catch {
    return null
  }
}

/** URLs supported by the newsroom media library, including local demo uploads. */
export function safeMediaImageUrl(value: string): string | null {
  if (/^\/(?![\\/])[^\u0000-\u001f\u007f\\]*$/.test(value)) return value
  if (/^data:image\/(?:jpeg|png|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(value)) return value
  return safeExternalUrl(value)
}

export const INLINE_ARTICLE_PHOTO_PREFIX = '<!--creata-inline-photo:v1 '
export type InlineArticlePhoto = Pick<schemas['Media'], 'url' | 'caption' | 'credit' | 'rights'> & { assetId: string }

/** An editorially assigned image is one reserved, standalone body line. Ordinary
 * Markdown/HTML images keep their existing behaviour; only the picker emits it. */
export function inlineArticlePhotoLine(photo: InlineArticlePhoto): string {
  return INLINE_ARTICLE_PHOTO_PREFIX + JSON.stringify(photo) + '-->'
}

export function parseInlineArticlePhoto(line: string): InlineArticlePhoto | null {
  if (!line.startsWith(INLINE_ARTICLE_PHOTO_PREFIX) || !line.endsWith('-->')) return null
  try {
    const photo = JSON.parse(line.slice(INLINE_ARTICLE_PHOTO_PREFIX.length, -3)) as InlineArticlePhoto
    if (!photo || typeof photo !== 'object' || Object.keys(photo).length !== 5 ||
        typeof photo.assetId !== 'string' || !photo.assetId.trim() || typeof photo.url !== 'string' || !safeMediaImageUrl(photo.url) ||
        typeof photo.caption !== 'string' || typeof photo.credit !== 'string' || !photo.credit.trim() ||
        typeof photo.rights !== 'string' || !photo.rights.trim()) return null
    return photo
  } catch { return null }
}

export function safeArticlePhotoUrl(value: string): string | null {
  const href = safeExternalUrl(value)
  if (!href) return null
  const { protocol, hostname, port, pathname, search, hash } = new URL(href)
  return protocol === 'https:' && ['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(hostname) &&
    !port && !search && !hash &&
    pathname.startsWith('/wikipedia/commons/') ? href : null
}

export function articlePhotoLayout({ media, photos }: Pick<schemas['Article'], 'media' | 'photos'>) {
  const usable = (photos ?? []).filter(photo => safeArticlePhotoUrl(photo.url))
  return media?.url ? { cover: undefined, inline: usable } : { cover: usable[0], inline: usable.slice(1) }
}

export type ArticleBlockKind = 'paragraph' | 'heading' | 'quote' | 'bullet-list' | 'numbered-list' | 'divider' | 'photo'

export type ArticleInlinePart =
  | { kind: 'text' | 'code'; text: string }
  | { kind: 'strong' | 'emphasis'; children: ArticleInlinePart[] }
  | { kind: 'link'; href: string; children: ArticleInlinePart[] }
  | { kind: 'break' }

function inlineTokens(tokens: Token[], depth = 0): ArticleInlinePart[] {
  return tokens.flatMap<ArticleInlinePart>(token => {
    if (depth >= 32) return [{ kind: 'text', text: token.raw }]
    if (token.type === 'strong' || token.type === 'em' || token.type === 'link' || token.type === 'image') {
      const children = inlineTokens(token.tokens ?? [], depth + 1)
      if (token.type === 'image') return children
      if (token.type === 'link') {
        const href = safeExternalUrl(token.href)
        return href ? [{ kind: 'link', href, children }] : children
      }
      return [{ kind: token.type === 'strong' ? 'strong' : 'emphasis', children }]
    }
    if (token.type === 'br') return [{ kind: 'break' }]
    if (token.type === 'codespan') return [{ kind: 'code', text: token.text }]
    if (token.type === 'text' || token.type === 'escape') return [{ kind: 'text', text: token.text }]
    // In particular, HTML tokens are text. No imported markup or image URL
    // becomes an executable element in the reader or the editor.
    return [{ kind: 'text', text: token.raw }]
  })
}

export function articleInlineParts(text: string): ArticleInlinePart[] {
  if (!/[\\*_`\[<]/.test(text)) return [{ kind: 'text', text }]
  try {
    return inlineTokens(Lexer.lexInline(text, { gfm: false }))
  } catch {
    return [{ kind: 'text', text }]
  }
}

export function articleInlinePlainText(text: string): string {
  const content = (parts: ArticleInlinePart[]): string => parts.map(part => {
    if ('text' in part) return part.text
    return part.kind === 'break' ? '\n' : content(part.children)
  }).join('')
  return content(articleInlineParts(text))
}

export function parseArticleLine(raw: string): { kind: ArticleBlockKind; text: string; listStart?: number } {
  const text = raw.trim()
  const heading = text.match(/^#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?$/)?.[1]
  if (heading !== undefined) return { kind: 'heading', text: heading }
  if (text === '---') return { kind: 'divider', text: '' }
  const quote = text.match(/^>[ \t]+(.+)$/)
  if (quote) return { kind: 'quote', text: quote[1] }
  const bullet = text.match(/^[-*+][ \t]+(.+)$/)
  if (bullet) return { kind: 'bullet-list', text: bullet[1] }
  const numbered = text.match(/^(-?\d{1,9})[.)][ \t]+(.+)$/)
  if (numbered) return { kind: 'numbered-list', text: numbered[2], listStart: Number(numbered[1]) }
  return { kind: 'paragraph', text: raw }
}

export type ArticleBodyBlock = {
  kind: ArticleBlockKind
  text: string
  lines: string[]
  heading?: string
  label?: string
  id?: string
  listStart?: number
  photo?: InlineArticlePhoto
}

export function articleBodyBlocks(body: string): ArticleBodyBlock[] {
  const blocks: ArticleBodyBlock[] = []
  let ordinal = 0
  let previous: ArticleBodyBlock | undefined
  for (const text of body.split(/\r?\n/)) {
    if (!text.trim()) { previous = undefined; continue }
    const photo = parseInlineArticlePhoto(text)
    // Image insertion must not renumber the article's existing heading IDs.
    if (photo) { blocks.push({ kind: 'photo', text: '', lines: [], photo }); previous = undefined; continue }
    ordinal++
    const line = parseArticleLine(text)
    const continuesList = line.kind !== 'numbered-list' || line.listStart === (previous?.listStart ?? 1) + (previous?.lines.length ?? 0)
    if (previous?.kind === line.kind && continuesList && ['quote', 'bullet-list', 'numbered-list'].includes(line.kind)) {
      previous.lines.push(line.text)
      previous.text += '\n' + text
      continue
    }
    const heading = line.kind === 'heading' ? line.text : undefined
    // Older articles put a short title or question at the beginning of a paragraph.
    const prefix = line.kind === 'paragraph' ? text.trimStart().match(/^([\p{Lu}\p{Lt}][^.!?:]{0,63})([:?])(?=\s|$)/u) : undefined
    const title = prefix?.[1].trim()
    const label = heading ? articleInlinePlainText(heading) : title && title.split(/\s+/).length <= 8
      ? title + (prefix?.[2] === '?' ? '?' : '') : undefined
    const id = label ? `article-section-${ordinal}` : ordinal === 1 ? 'article-text' : undefined
    const block: ArticleBodyBlock = { kind: line.kind, text, lines: line.kind === 'divider' ? [] : [line.text], heading, label, id, listStart: line.listStart }
    blocks.push(block)
    previous = block
  }
  return blocks
}
