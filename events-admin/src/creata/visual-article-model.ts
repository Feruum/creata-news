import { articleBodyBlocks, inlineArticlePhotoLine, parseInlineArticlePhoto, safeMediaImageUrl, type InlineArticlePhoto, type Media, type MediaAsset } from '@creata/contracts'

export type VisualBodyBlock = {
  kind: 'prose' | 'heading' | 'photo'
  start: number
  end: number
  text: string
  prefix: string
  suffix: string
  afterStandalone?: boolean
  beforeStandalone?: boolean
  photo?: InlineArticlePhoto
}

function prose(body: string, start: number, end: number, afterStandalone: boolean, beforeStandalone: boolean): VisualBodyBlock {
  const raw = body.slice(start, end)
  const prefix = afterStandalone ? raw.match(/^(?:\r?\n)+/)?.[0] ?? '' : ''
  const remainder = raw.slice(prefix.length)
  const suffix = beforeStandalone ? remainder.match(/(?:\r?\n)+$/)?.[0] ?? '' : ''
  return { kind: 'prose', start, end, prefix, suffix, text: remainder.slice(0, remainder.length - suffix.length), afterStandalone, beforeStandalone }
}

/** Preserve the canonical body bytes. Headings and photos use the public reader's parser;
 * blank lines and markdown prefix/suffix remain attached to their original ranges. */
export function parseVisualBody(body: string): VisualBodyBlock[] {
  const standalone: VisualBodyBlock[] = []
  let offset = 0
  for (const line of body.split(/\r?\n/)) {
    const end = offset + line.length
    const photo = parseInlineArticlePhoto(line)
    const mark = line.match(/^\s*#{1,6}[ \t]+/)?.[0]
    const heading = mark ? articleBodyBlocks(line)[0]?.heading : undefined
    if (photo) standalone.push({ kind: 'photo', start: offset, end, text: '', prefix: '', suffix: '', photo })
    else if (mark && (heading !== undefined || line.trimEnd() === mark.trimEnd())) {
      const start = heading === undefined ? line.length : line.indexOf(heading, mark.length)
      standalone.push({kind:'heading', start:offset, end, text:heading ?? '', prefix:line.slice(0,start), suffix:line.slice(start+(heading?.length??0))})
    }
    offset = end + (body.slice(end,end+2)==='\r\n'?2:1)
  }
  if (!standalone.length) return [prose(body,0,body.length,false,false)]
  const blocks: VisualBodyBlock[] = []
  let previous = 0
  for (const block of standalone) {
    if (block.start>previous || blocks.length>0) blocks.push(prose(body,previous,block.start,blocks.length>0,true))
    blocks.push(block)
    previous=block.end
  }
  // An empty trailing paragraph control allows typing after a final heading/photo.
  blocks.push(prose(body,previous,body.length,true,false))
  return blocks
}

export function replaceVisualBodyText(body: string, block: VisualBodyBlock, value: string): string {
  if (block.kind==='photo'||value===block.text) return body
  let prefix=block.prefix, suffix=block.suffix
  if (block.kind==='heading') {
    value=value.replace(/[\r\n]+/g,' ')
    if (!value) suffix=''
  } else if (value) {
    // A textarea normalizes CRLF to LF. Respect a consistently CRLF source
    // instead of silently changing unrelated line endings on its next edit.
    const eol = bodyLineEnding(body)
    if (eol==='\r\n') value=value.replace(/\r\n|\r|\n/g,eol)
    if (block.afterStandalone&&!prefix) prefix=eol+eol
    if (block.beforeStandalone&&!suffix) suffix=eol+eol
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

function bodyLineEnding(body:string) {
  return /\r\n/.test(body)&&!/(?<!\r)\n/.test(body)?'\r\n':'\n'
}

/** At the start of a paragraph insert before it; within a paragraph insert
 * after it. Never split or replace a word, or rewrite other paragraphs. */
export function insertVisualPhoto(body:string,caret:number,photo:InlineArticlePhoto) {
  caret=Math.max(0,Math.min(caret,body.length))
  const eol=bodyLineEnding(body)
  const start=caret===0?0:body.lastIndexOf('\n',caret-1)+1
  let offset=caret
  if(body.slice(start,caret).trim()) offset=body.indexOf('\n',caret)===-1?body.length:body.indexOf('\n',caret)
  if(offset>0&&body.slice(offset-1,offset+1)==='\r\n') offset--
  const before=offset>0&&body[offset-1]!=='\n'?eol:''
  const after=offset<body.length&&!/^\r?\n/.test(body.slice(offset))?eol:''
  const line=inlineArticlePhotoLine(photo)
  const nextProseStart=offset+before.length+line.length
  return {body:body.slice(0,offset)+before+line+after+body.slice(offset),nextProseStart}
}

/** Remove the figure, retaining prose and the longer of its adjacent breaks. */
export function removeVisualPhoto(body:string,block:VisualBodyBlock):string {
  if(block.kind!=='photo')return body
  let before=body.slice(0,block.start),after=body.slice(block.end)
  const left=before.match(/(?:\r?\n)+$/)?.[0]??'',right=after.match(/^(?:\r?\n)+/)?.[0]??''
  before=before.slice(0,before.length-left.length)
  after=after.slice(right.length)
  return before+(before&&after?(left.length>=right.length?left:right):'')+after
}

export function safeCoverUrl(value:string):string|null {
  return safeMediaImageUrl(value)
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
