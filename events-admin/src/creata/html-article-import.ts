import { parse, type DefaultTreeAdapterTypes } from 'parse5'
import { encodeHtmlArticleBody, htmlArticleWithinLimit, prepareHtmlArticle } from '@creata/contracts'

type Node = DefaultTreeAdapterTypes.Node
type Element = DefaultTreeAdapterTypes.Element
const isElement = (node: Node): node is Element => 'tagName' in node
const attribute = (element: Element, name: string) => element.attrs.find(attr => attr.name === name)?.value

function declaredCharset(bytes: Uint8Array) {
  // HTML encoding declarations use ASCII attribute names. A single-byte
  // provisional decode lets the parser identify real meta tags without
  // interpreting text, comments or scripts as declarations.
  const prefix = new TextDecoder('windows-1252').decode(bytes.subarray(0, 4096))
  const document = parse(prefix, { scriptingEnabled: false })
  const root = document.childNodes.find((node): node is Element => isElement(node) && node.tagName === 'html')
  const head = root?.childNodes.find((node): node is Element => isElement(node) && node.tagName === 'head')
  for (const node of head?.childNodes ?? []) {
    if (!isElement(node) || node.tagName !== 'meta') continue
    const charset = attribute(node, 'charset')?.trim()
    if (charset) return charset
    if (attribute(node, 'http-equiv')?.trim().toLowerCase() === 'content-type') {
      const content = attribute(node, 'content') ?? ''
      const declared = content.match(/\bcharset\s*=\s*["']?([^\s;"']+)/i)?.[1]
      if (declared) return declared
    }
  }
}

/** Respect BOMs and declared legacy encodings; undeclared files must be UTF-8
 * rather than silently substituting replacement characters. */
export function decodeHtmlDocument(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let detected: string | undefined
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0)) detected = 'utf-16le'
  else if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 0x3c)) detected = 'utf-16be'
  else if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) detected = 'utf-8'
  const decoder = new TextDecoder(detected ?? declaredCharset(bytes) ?? 'utf-8', { fatal: true })
  if (!detected && decoder.encoding.startsWith('utf-16')) throw Error('HTML UTF-16 encoding requires matching file bytes')
  const result = decoder.decode(bytes)
  if (result.includes('\u0000')) throw Error('HTML document has invalid text encoding')
  return result
}

/** Keep the file's source instead of converting it to ordinary article prose. */
export function parseHtmlArticle(source: string, fallbackTitle: string) {
  const body = encodeHtmlArticleBody(source)
  if (!htmlArticleWithinLimit(source)) return { title: [...fallbackTitle].slice(0, 180).join(''), body }
  const prepared = prepareHtmlArticle(source)
  return { title: [...(prepared.title || fallbackTitle)].slice(0, 180).join(''), body: prepared.hasContent ? body : '' }
}
