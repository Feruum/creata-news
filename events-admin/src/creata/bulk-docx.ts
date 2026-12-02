/**
 * Read only the main WordprocessingML document. ZIP entries, relationships,
 * macros, embedded images and external references are never executed or loaded.
 */
const MAX_ARCHIVE = 2 * 1024 * 1024
const MAX_XML = 2 * 1024 * 1024
const text = new TextDecoder('utf-8', { fatal: true })
const invalid = () => new Error('Unsupported or invalid DOCX')
export async function extractDocxXml(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer)
  if (bytes.length > MAX_ARCHIVE || bytes.length < 22) throw invalid()
  const v = new DataView(buffer)
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (v.getUint32(i, true) === 0x06054b50 && i + 22 + v.getUint16(i + 20, true) === bytes.length) { end = i; break }
  }
  if (end < 0 || v.getUint16(end + 4, true) || v.getUint16(end + 6, true)) throw invalid()
  const count = v.getUint16(end + 10, true), size = v.getUint32(end + 12, true), start = v.getUint32(end + 16, true)
  if (!count || count > 2048 || start + size > end || v.getUint16(end + 8, true) !== count) throw invalid()
  let offset = start
  for (let index = 0; index < count; index++) {
    if (offset + 46 > start + size || v.getUint32(offset, true) !== 0x02014b50) throw invalid()
    const flags = v.getUint16(offset + 8, true), method = v.getUint16(offset + 10, true)
    const compressed = v.getUint32(offset + 20, true), plain = v.getUint32(offset + 24, true)
    const nameSize = v.getUint16(offset + 28, true), extra = v.getUint16(offset + 30, true), comment = v.getUint16(offset + 32, true)
    const local = v.getUint32(offset + 42, true), next = offset + 46 + nameSize + extra + comment
    if (next > start + size) throw invalid()
    const name = text.decode(bytes.subarray(offset + 46, offset + 46 + nameSize))
    offset = next
    if (name !== 'word/document.xml') continue
    if (plain > MAX_XML || compressed > MAX_ARCHIVE || (flags & 1) || ![0, 8].includes(method) || local + 30 > start || v.getUint32(local, true) !== 0x04034b50) throw invalid()
    const data = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    if (data + compressed > start) throw invalid()
    const input = bytes.slice(data, data + compressed)
    if (method === 0) {
      if (input.length !== plain) throw invalid()
      return text.decode(input)
    }
    if (typeof DecompressionStream === 'undefined') throw invalid()
    const reader = new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
    const chunks: Uint8Array[] = []
    let length = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        length += value.length
        if (length > MAX_XML || length > plain) { await reader.cancel(); throw invalid() }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    if (length !== plain) throw invalid()
    const output = new Uint8Array(length)
    let position = 0
    for (const chunk of chunks) { output.set(chunk, position); position += chunk.length }
    return text.decode(output)
  }
  throw invalid()
}

export async function readDocxText(file: File): Promise<string> {
  const xml = await extractDocxXml(await file.arrayBuffer())
  // No DTD/entities; parse only the XML text nodes of the main document.
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw invalid()
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw invalid()
  const namespaces = ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main']
  const namespace = namespaces.find(ns=>doc.documentElement.namespaceURI === ns)
  if (!namespace || doc.documentElement.localName !== 'document') throw invalid()
  const paragraphs = [...doc.getElementsByTagNameNS(namespace, 'p')]
  return paragraphs.map(paragraph => {
    const out: string[] = []
    for (const element of paragraph.getElementsByTagNameNS(namespace, '*')) {
      if (element.localName === 't') out.push(element.textContent || '')
      if (element.localName === 'tab') out.push('\t')
      if (element.localName === 'br' || element.localName === 'cr') out.push('\n')
    }
    return out.join('')
  }).join('\n\n')
}
