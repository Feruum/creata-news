import { parse, serializeOuter, type DefaultTreeAdapterTypes } from 'parse5'
import { parseInlineArticlePhoto, safeExternalUrl } from './article-content'

type Node = DefaultTreeAdapterTypes.Node
type ChildNode = DefaultTreeAdapterTypes.ChildNode
type Element = DefaultTreeAdapterTypes.Element

export const HTML_ARTICLE_MARKER = '<!--creata-article-html:v1-->\n'
export const MAX_HTML_ARTICLE_BYTES = 200_000

/** HTML is opt-in per language, without changing the localized body contract. */
export function htmlArticleSource(body: string): string | null {
  return body.startsWith(HTML_ARTICLE_MARKER) ? body.slice(HTML_ARTICLE_MARKER.length) : null
}

export function encodeHtmlArticleBody(source: string): string {
  return HTML_ARTICLE_MARKER + source.replace(/^\uFEFF/, '')
}

export function htmlArticleWithinLimit(source: string): boolean {
  return new TextEncoder().encode(encodeHtmlArticleBody(source)).length <= MAX_HTML_ARTICLE_BYTES
}

const namespace = 'http://www.w3.org/1999/xhtml'
const staticTags = new Set(
  'a abbr address article aside b bdi bdo big blockquote br caption center cite code col colgroup dd del details dfn div dl dt em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hgroup hr i img ins kbd li main mark nav ol p picture pre q rp rt ruby s samp section small source span strike strong style sub summary sup table tbody td th thead tfoot time tr tt u ul var wbr'.split(' '),
)
// Discard active elements, their fallback content, and special document/parser
// elements altogether. Unrecognized static wrappers are unwrapped below.
const discardedTags = new Set(
  'applet audio base body button canvas datalist embed form frame frameset head html iframe input keygen link meta noembed noframes noscript object optgroup option plaintext script select template textarea title track video xmp'.split(' '),
)
const textBoundaries = new Set(
  'address article aside blockquote br caption center dd details div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr li main nav ol p pre section summary table tbody td th thead tfoot tr ul'.split(' '),
)
const globalAttrs = new Set(['id', 'class', 'style', 'lang', 'dir', 'title', 'role', 'hidden', 'align'])
const tagAttrs: Record<string, string[]> = {
  img: ['alt', 'width', 'height', 'srcset', 'sizes'],
  source: ['srcset', 'sizes', 'media', 'type'],
  font: ['color', 'face', 'size'],
  ol: ['start', 'reversed', 'type'], li: ['value'],
  td: ['colspan', 'rowspan', 'headers'], th: ['colspan', 'rowspan', 'scope', 'headers'],
  col: ['span'], colgroup: ['span'], details: ['open'], time: ['datetime'],
}
const isElement = (node: Node): node is Element => 'tagName' in node
const attr = (element: Element, name: string) => element.attrs.find(item => item.name === name)?.value
const childElement = (node: DefaultTreeAdapterTypes.ParentNode, name: string) =>
  node.childNodes.find((child): child is Element => isElement(child) && child.tagName === name)

function boundTree(root: Node) {
  const stack = [{ node: root, depth: 0 }]
  let count = 0
  while (stack.length) {
    const { node, depth } = stack.pop()!
    if (++count > 50_000 || depth > 128) throw Error('HTML document is too complex')
    if ('childNodes' in node) for (const child of node.childNodes) stack.push({ node: child, depth: depth + 1 })
    if ('content' in node) stack.push({ node: node.content, depth: depth + 1 })
  }
}

function imageUrl(value: string): string | null {
  if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(value)) return value
  const url = safeExternalUrl(value)
  return url?.startsWith('https:') ? url : null
}

function cleanAttributes(element: Element) {
  const href = attr(element, 'href')
  const src = attr(element, 'src')
  const allowed = Object.hasOwn(tagAttrs, element.tagName) ? tagAttrs[element.tagName] : []
  element.attrs = element.attrs.filter(({ name, namespace: ns }) => !ns &&
    (globalAttrs.has(name) || name.startsWith('aria-') || name.startsWith('data-') || allowed.includes(name)))
  if (element.tagName === 'a' && href) {
    const url = safeExternalUrl(href)
    if (url) element.attrs.push({ name: 'href', value: url }, { name: 'target', value: '_blank' }, { name: 'rel', value: 'noopener noreferrer' })
    else if (href.startsWith('#')) element.attrs.push({ name: 'href', value: 'about:srcdoc' + href })
  }
  if (element.tagName === 'img') {
    const url = src ? imageUrl(src) : null
    if (url) element.attrs.push({ name: 'src', value: url })
    // srcset is an image-only attribute; the document CSP constrains all
    // candidate requests, including those in picture/source elements.
    element.attrs.push({ name: 'referrerpolicy', value: 'no-referrer' })
  }
}

function clean(element: Element) {
  cleanAttributes(element)
  const children: ChildNode[] = []
  for (const node of element.childNodes) {
    if (node.nodeName === '#text') { children.push(node); continue }
    if (!isElement(node) || node.namespaceURI !== namespace || discardedTags.has(node.tagName)) continue
    if (node.tagName === 'source' && element.tagName !== 'picture') continue
    clean(node)
    if (staticTags.has(node.tagName)) children.push(node)
    else children.push(...node.childNodes)
  }
  for (const child of children) child.parentNode = element
  element.childNodes = children
}

function visibleText(node: ChildNode): string {
  if (node.nodeName === '#text' && 'value' in node) return node.value
  if (!isElement(node) || node.tagName === 'style' || attr(node, 'hidden') !== undefined) return ''
  const content = node.childNodes.map(visibleText).join('')
  return textBoundaries.has(node.tagName) ? ' ' + content + ' ' : content
}

function firstHeading(root: Element, tags: Set<string>): string {
  if (attr(root, 'hidden') !== undefined) return ''
  if (tags.has(root.tagName)) {
    const text = visibleText(root).replace(/\s+/g, ' ').trim()
    if (text) return text
  }
  for (const child of root.childNodes) {
    if (!isElement(child)) continue
    const found = firstHeading(child, tags)
    if (found) return found
  }
  return ''
}

// Keep the author's CSS in a separate document, with a restrictive resource
// policy before any imported styles. The shared frame never enables scripts.
const safeHead = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data: https:; font-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"><style>html{color-scheme:light}body{margin:0;display:flow-root;font:16px/1.65 system-ui,sans-serif;color:#171717;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style></head><body></body></html>`

export type PreparedHtmlArticle = { srcDoc: string; title: string; text: string; hasContent: boolean }

/** Parse inertly; preserve static layout and inline CSS, never active elements,
 * arbitrary document metadata or externally loaded scripts/stylesheets. */
export function prepareHtmlArticle(source: string, language?: string): PreparedHtmlArticle {
  if (!htmlArticleWithinLimit(source) || source.includes('\u0000')) throw Error('Invalid or oversized HTML')
  const parsed = parse(source, { scriptingEnabled: false })
  boundTree(parsed)
  const root = childElement(parsed, 'html')
  const head = root && childElement(root, 'head')
  const body = root && childElement(root, 'body')
  if (!root || !head || !body) throw Error('Invalid HTML document')
  const documentTitle = childElement(head, 'title')
  const titleText = documentTitle ? visibleText(documentTitle).replace(/\s+/g, ' ').trim() : ''
  const styles = head.childNodes.filter((node): node is Element => isElement(node) && node.namespaceURI === namespace && node.tagName === 'style')
  for (const style of styles) clean(style)
  const fixedHead = childElement(childElement(parse(safeHead), 'html')!, 'head')!
  head.attrs = []
  head.childNodes = [...fixedHead.childNodes, ...styles]
  cleanAttributes(root)
  if (language && !attr(root, 'lang')) root.attrs.push({ name: 'lang', value: language })
  clean(body)
  root.childNodes = [head, body]
  const text = visibleText(body).replace(/\s+/g, ' ').trim()
  const title = firstHeading(body, new Set(['h1'])) || titleText || firstHeading(body, new Set(['h2', 'h3', 'h4', 'h5', 'h6']))
  const hasContent = !!text || body.childNodes.some(node => isElement(node) && node.tagName !== 'style' && attr(node, 'hidden') === undefined)
  return { srcDoc: '<!doctype html>' + serializeOuter(root), title, text, hasContent }
}

export function articlePlainText(body: string): string {
  const source = htmlArticleSource(body)
  if (source === null) return body.split('\n').filter(line => !parseInlineArticlePhoto(line.replace(/\r$/, ''))).join('\n')
  try { return prepareHtmlArticle(source).text } catch { return '' }
}
