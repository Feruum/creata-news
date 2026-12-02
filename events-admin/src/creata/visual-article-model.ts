import { articleBodyBlocks, safeExternalUrl, type Media, type MediaAsset } from '@creata/contracts'

export type VisualBodyBlock = {
  kind: 'prose' | 'heading'
  start: number
  end: number
  text: string
  prefix: string
  suffix: string
  afterHeading?: boolean
  beforeHeading?: boolean
}

function prose(body: string, start: number, end: number, afterHeading: boolean, beforeHeading: boolean): VisualBodyBlock {
  const raw = body.slice(start, end)
  const prefix = afterHeading ? raw.match(/^(?:\r?\n)+/)?.[0] ?? '' : ''
  const remainder = raw.slice(prefix.length)
  const suffix = beforeHeading ? remainder.match(/(?:\r?\n)+$/)?.[0] ?? '' : ''
  return { kind: 'prose', start, end, prefix, suffix, text: remainder.slice(0, remainder.length - suffix.length), afterHeading, beforeHeading }
}

/** Preserve the canonical body bytes. Headings use the same parser as the public reader;
 * blank lines and markdown prefix/suffix remain attached to their original ranges. */
export function parseVisualBody(body: string): VisualBodyBlock[] {
  const headings: VisualBodyBlock[] = []
  let offset = 0
  for (const line of body.split(/\r?\n/)) {
    const end = offset + line.length
    const mark = line.match(/^\s*#{1,6}[ \t]+/)?.[0]
    const heading = mark ? articleBodyBlocks(line)[0]?.heading : undefined
    if (mark && (heading !== undefined || line.trimEnd() === mark.trimEnd())) {
      const start = heading === undefined ? line.length : line.indexOf(heading, mark.length)
      headings.push({kind:'heading', start:offset, end, text:heading ?? '', prefix:line.slice(0,start), suffix:line.slice(start+(heading?.length??0))})
    }
    offset = end + (body.slice(end,end+2)==='\r\n'?2:1)
  }
  if (!headings.length) return [prose(body,0,body.length,false,false)]
  const blocks: VisualBodyBlock[] = []
  let previous = 0
  for (const heading of headings) {
    if (heading.start>previous || blocks.length>0) blocks.push(prose(body,previous,heading.start,blocks.length>0,true))
    blocks.push(heading)
    previous=heading.end
  }
  // An empty trailing paragraph control allows typing after a final heading.
  blocks.push(prose(body,previous,body.length,true,false))
  return blocks
}

export function replaceVisualBodyText(body: string, block: VisualBodyBlock, value: string): string {
  if (value===block.text) return body
  let prefix=block.prefix, suffix=block.suffix
  if (block.kind==='heading') {
    value=value.replace(/[\r\n]+/g,' ')
    if (!value) suffix=''
  } else if (value) {
    // A textarea normalizes CRLF to LF. Respect a consistently CRLF source
    // instead of silently changing unrelated line endings on its next edit.
    if (/\r\n/.test(block.text)&&!/(?<!\r)\n/.test(block.text))value=value.replace(/\r\n|\r|\n/g,'\r\n')
    if (block.afterHeading&&!prefix) prefix='\n\n'
    if (block.beforeHeading&&!suffix) suffix='\n\n'
  }
  return body.slice(0,block.start)+prefix+value+suffix+body.slice(block.end)
}

export function sourceOffset(text:string,textareaOffset:number):number {
  let raw=0,visible=0
  while(raw<text.length&&visible<textareaOffset){
    raw+=text.slice(raw,raw+2)==='\r\n'?2:1
    visible++
  }
  return raw
}

export function insertVisualHeading(body: string, caret: number, label: string) {
  caret=Math.max(0,Math.min(caret,body.length))
  const offset=caret===0||caret===body.length?caret:body.lastIndexOf('\n',caret-1)+1
  const before=offset>0&&body[offset-1]!=='\n'?'\n\n':''
  const after=offset<body.length?'\n\n':''
  return {body:body.slice(0,offset)+before+'## '+label+after+body.slice(offset),headingStart:offset+before.length}
}

export function safeCoverUrl(value:string):string|null {
  if(/^\/(?![\\/])[^\u0000-\u001f\\]*$/.test(value)) return value
  if(/^data:image\/(?:jpeg|png|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(value))return value
  return safeExternalUrl(value)
}

/** Protected issue aliases belong to the public web gate, not to Vite/admin.
 * Resolve only for display; retain the original publication-scoped alias in data. */
export function editorialMediaPreviewURL(url:string,publicWebsite:string):string {
  return /^\/newspaper\/issues\/01\/[^\\\u0000-\u001f]+$/.test(url)
    ? publicWebsite.replace(/\/$/,'')+url
    : url
}

export function coverFromAsset(asset: MediaAsset): Media | null {
  const url=safeCoverUrl(asset.url)
  const image=asset.mime?asset.mime.startsWith('image/'):/\.(?:jpe?g|png|webp|gif|svg|avif)(?:[?#]|$)/i.test(asset.url)||asset.url.startsWith('data:image/')
  return url&&image?{url:asset.url,caption:asset.caption??'',credit:asset.credit,rights:asset.rights}:null
}

export function coverSelectable(asset:MediaAsset):boolean {
  return !!coverFromAsset(asset)&&!asset.needsRightsReview&&!!asset.credit?.trim()&&!!asset.rights?.trim()
}
