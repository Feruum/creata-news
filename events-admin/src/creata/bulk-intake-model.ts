import { htmlArticleSource, prepareHtmlArticle, type Article, type Locale, type Media } from '@creata/contracts'
import { emptyText, validateSource } from './domain'
import { readDocxText } from './bulk-docx'
import { decodeHtmlDocument, parseHtmlArticle } from './html-article-import'

export const MAX_BATCH_ITEMS = 20
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024
export const MAX_BATCH_FILE_BYTES = 40 * 1024 * 1024
export const MAX_BODY_BYTES = 180_000

export type BatchIssue = 'invalidUrl' | 'missingTitle' | 'missingBody' | 'missingCategory' | 'missingRights' | 'coverNotReady' | 'textTooLong' | 'unsupportedFile' | 'fileTooLarge' | 'emptyDocument' | 'unreadableDocument' | 'tooManyItems' | 'totalFileSize'
type State = 'pending' | 'running' | 'failed' | 'done'
type BaseItem = { id: string; state: State; issue?: BatchIssue; error?: unknown }
export type LinkItem = BaseItem & { kind: 'link'; url: string; locale: Locale }
export type DraftItem = BaseItem & {
  kind: 'draft'; label: string; title: string; body: string; locale: Locale; categoryId: string
  layer: Article['layer']; sourceUrl: string; coverId?: string; articleId?: string; attempted?: boolean; fileBytes?: number
}
export type PhotoItem = BaseItem & { kind: 'photo'; file: File; credit: string; rights: string; caption: string; media?: Media }
export type BatchItem = LinkItem | DraftItem | PhotoItem

function validUrl(value: string) {
  return !validateSource({ name: 'editorial', type: 'website', url: value.trim(), intervalMinutes: 1440 })
}
export function canonicalBatchUrl(value: string) {
  const url = new URL(value)
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_') || key === 'fbclid' || key === 'gclid') url.searchParams.delete(key)
  }
  url.searchParams.sort()
  return url.href
}
export function parseBatchLinks(text: string) {
  const urls: string[] = [], invalid: string[] = []
  const seen = new Set<string>()
  for (const input of text.trim().split(/\s+/).filter(Boolean)) {
    if (!validUrl(input)) { invalid.push(input); continue }
    const url = canonicalBatchUrl(input)
    if (!seen.has(url)) { seen.add(url); urls.push(url) }
  }
  return { urls, invalid }
}
const byteLength = (value: string) => new TextEncoder().encode(value).length
export function preparedText(value: string, fallback = '') {
  const body = value.replace(/^\uFEFF/, '')
  const heading = body.split(/\r?\n/).find(line => line.trim())?.trim().replace(/^#{1,6}\s+/, '') ?? ''
  return { title: [...(heading || fallback)].slice(0, 180).join(''), body }
}
const photoMime: Record<string, string> = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif' }
const extension = (name: string) => name.split('.').pop()?.toLowerCase() || ''
export function classifyBatchFile(file: File, photoLimit = MAX_PHOTO_BYTES): 'document' | 'photo' | 'unsupportedFile' | 'fileTooLarge' {
  const ext = extension(file.name)
  if (['txt', 'md', 'docx', 'html', 'htm'].includes(ext)) return file.size > MAX_DOCUMENT_BYTES ? 'fileTooLarge' : 'document'
  if (Object.values(photoMime).includes(file.type) || (!file.type && photoMime[ext])) return file.size > photoLimit ? 'fileTooLarge' : 'photo'
  return 'unsupportedFile'
}
export function normalizePhoto(file: File): File {
  return file.type ? file : new File([file], file.name, { type: photoMime[extension(file.name)], lastModified: file.lastModified })
}
export function isHtmlDocument(name: string) {
  return ['html', 'htm'].includes(extension(name))
}
export async function readBatchDocument(file: File) {
  if (classifyBatchFile(file) !== 'document') throw Error('Unsupported or oversized document')
  const fallback = file.name.replace(/\.[^.]+$/, '')
  if (isHtmlDocument(file.name)) return parseHtmlArticle(decodeHtmlDocument(await file.arrayBuffer()), fallback)
  const body = extension(file.name) === 'docx' ? await readDocxText(file) : await file.text()
  return preparedText(body, fallback)
}
export function documentIssue(body: string): BatchIssue | undefined {
  if (!body.trim()) return 'emptyDocument'
  if (byteLength(body) > MAX_BODY_BYTES) return 'textTooLong'
  const source = htmlArticleSource(body)
  if (source !== null) {
    try { if (!prepareHtmlArticle(source).hasContent) return 'emptyDocument' }
    catch { return 'unreadableDocument' }
  }
}
export type IntakeNotice = { name: string; issue: BatchIssue | 'duplicate' }

/** Stage both input modes together for direct submission, or one mode for review. */
export function stageIntakeInputs(items: BatchItem[], links: string, text: string, defaults: {
  locale: Locale; categoryId: string; layer: Article['layer']; textLabel: string
}, createId: () => string) {
  const next = [...items]
  const parsed = parseBatchLinks(links)
  const remaining = [...parsed.invalid]
  const notices: IntakeNotice[] = parsed.invalid.map(name => ({name, issue:'invalidUrl'}))
  for (const url of parsed.urls) {
    if (next.some(item => item.kind==='link' && item.url===url && item.locale===defaults.locale)) {
      notices.push({name:url,issue:'duplicate'}); continue
    }
    if (next.length>=MAX_BATCH_ITEMS) {
      notices.push({name:url,issue:'tooManyItems'});remaining.push(url);continue
    }
    next.push({kind:'link',id:createId(),locale:defaults.locale,url,state:'pending'})
  }
  let remainingText=text
  if (text.trim()) {
    const issue=documentIssue(text)??(next.length>=MAX_BATCH_ITEMS?'tooManyItems':undefined)
    if (issue) notices.push({name:defaults.textLabel,issue})
    else {
      next.push({kind:'draft',id:createId(),state:'pending',label:defaults.textLabel,...preparedText(text),locale:defaults.locale,categoryId:defaults.categoryId,layer:defaults.layer,sourceUrl:''})
      remainingText=''
    }
  }
  return {items:next,links:remaining.join('\n'),text:remainingText,notices}
}

export function validateBatchItem(item: BatchItem, categoryIds: ReadonlySet<string>): BatchIssue | undefined {
  if (item.kind === 'link') return validUrl(item.url) ? undefined : 'invalidUrl'
  if (item.kind === 'photo') return item.credit.trim() && item.rights.trim() ? undefined : 'missingRights'
  if (!item.title.trim()) return 'missingTitle'
  const issue = documentIssue(item.body)
  if (issue) return issue === 'emptyDocument' ? 'missingBody' : issue
  if (byteLength(item.title) > MAX_BODY_BYTES) return 'textTooLong'
  if (!categoryIds.has(item.categoryId)) return 'missingCategory'
  if (item.sourceUrl.trim() && !validUrl(item.sourceUrl)) return 'invalidUrl'
}
export function draftPayload(item: DraftItem, cover?: Media) {
  const source = item.sourceUrl.trim()
  return {
    clientRequestId: item.id,
    title: { ...emptyText(), [item.locale]: item.title },
    body: { ...emptyText(), [item.locale]: item.body },
    lead: emptyText(), summary: emptyText(), actions: emptyText(),
    categoryId: item.categoryId, layer: item.layer, tags: [],
    sources: source ? [{ url: source, title: new URL(source).hostname }] : [],
    ...(cover ? { media: {url:cover.url,credit:cover.credit,rights:cover.rights,caption:cover.caption} } : {}),
  }
}

type BatchTransport = {
  collect: (item: LinkItem) => Promise<unknown>
  upload: (item: PhotoItem) => Promise<Media>
  create: (payload: ReturnType<typeof draftPayload>) => Promise<Pick<Article,'id'>>
}

/** Each staged item settles independently; only the chosen cover is a prerequisite. */
export async function executeBatch(
  input: BatchItem[], transport: BatchTransport, categoryIds: ReadonlySet<string>,
  onChange: (items: BatchItem[]) => void = () => {}, onlyId?: string,
): Promise<BatchItem[]> {
  let items = [...input]
  const write = (item: BatchItem) => {
    items = items.map(previous => previous.id === item.id ? item : previous)
    onChange(items)
  }
  const selected = new Set(onlyId ? [onlyId] : items.map(item => item.id))
  if (onlyId) {
    const item = items.find(row => row.id === onlyId)
    if (item?.kind === 'draft' && item.coverId) selected.add(item.coverId)
  }
  // Uploads must complete before a dependent draft. Links never depend on photos.
  const order = [...items.filter(item => item.kind === 'photo'), ...items.filter(item => item.kind !== 'photo')]
  for (const next of order) {
    if (!selected.has(next.id) || next.state === 'done' || next.state === 'running') continue
    const item = items.find(row => row.id === next.id)!
    const issue = validateBatchItem(item, categoryIds)
    if (issue) { write({ ...item, state: 'failed', issue, error: undefined }); continue }
    const cover = item.kind === 'draft' && item.coverId ? items.find((row): row is PhotoItem => row.kind === 'photo' && row.id === item.coverId) : undefined
    if (item.kind === 'draft' && item.coverId && !cover?.media) {
      write({ ...item, state: 'failed', issue: 'coverNotReady', error: undefined })
      continue
    }
    const attempt = item.kind === 'draft' ? {...item, attempted:true} : item
    write({ ...attempt, state: 'running', issue: undefined, error: undefined })
    try {
      if (item.kind === 'link') {
        await transport.collect(item)
        write({ ...item, state: 'done', issue: undefined, error: undefined })
      } else if (item.kind === 'photo') {
        const media = await transport.upload(item)
        write({ ...item, state: 'done', media, issue: undefined, error: undefined })
      } else {
        const result = await transport.create(draftPayload(item, cover?.media))
        write({ ...item, attempted:true, state: 'done', articleId: result.id, issue: undefined, error: undefined })
      }
    } catch (error) {
      write({ ...attempt, state: 'failed', error, issue: undefined })
    }
  }
  return items
}
