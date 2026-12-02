import { expect, test } from 'bun:test'
import { classifyBatchFile, draftPayload, executeBatch, parseBatchLinks, preparedText, stageIntakeInputs, type BatchItem, type DraftItem, type PhotoItem } from './bulk-intake-model'
import { extractDocxXml } from './bulk-docx'

test('pasted links are canonically deduplicated without silently dropping invalid input', () => {
  const result = parseBatchLinks('https://example.org/a?utm_source=x\nhttps://example.org/a#part\nhttp://example.org/b javascript:alert(1)\nhttps://user:pass@example.org')
  expect(result.urls).toEqual(['https://example.org/a', 'http://example.org/b'])
  expect(result.invalid).toEqual(['javascript:alert(1)', 'https://user:pass@example.org'])
})
test('prepared text retains its full body and only populates the selected language', () => {
  const input = '## Editorial title\n\nFirst paragraph.\nSecond paragraph.'
  const parsed = preparedText(input)
  expect(parsed).toEqual({ title: 'Editorial title', body: input })
  const payload = draftPayload({
    kind: 'draft', id: 'f7f23fa1-37fa-4284-9a2f-9864c1ccbaff', state: 'pending', ...parsed,
    locale: 'en', layer: 'world', categoryId: 'ai', sourceUrl: 'https://example.org/report', label: 'copy.md',
  })
  expect(payload.clientRequestId).toBe('f7f23fa1-37fa-4284-9a2f-9864c1ccbaff')
  expect(payload.title).toEqual({ ru: '', kk: '', en: 'Editorial title' })
  expect(payload.body.en).toBe(input)
  expect(payload.sources).toEqual([{ url:'https://example.org/report', title:'example.org' }])
})
test('file validation bounds both document and photo inputs', () => {
  expect(classifyBatchFile(new File(['text'], 'input.MD', {type:'text/plain'}))).toBe('document')
  expect(classifyBatchFile(new File([''], 'input.docx'))).toBe('document')
  expect(classifyBatchFile(new File([''], 'cover.jpg', {type:'image/jpeg'}))).toBe('photo')
  expect(classifyBatchFile(new File([''], 'photo.svg', {type:'image/svg+xml'}))).toBe('unsupportedFile')
  expect(classifyBatchFile(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'large.txt'))).toBe('fileTooLarge')
})
test('batch retries failed prerequisites and preserves successful results and draft request IDs', async () => {
  const image = { url:'/media/cover.jpg',credit:'Photographer',rights:'Original',caption:'Cover' }
  const photo:PhotoItem={kind:'photo',id:'photo',state:'pending',file:new File(['image'],'cover.jpg',{type:'image/jpeg'}),credit:'Photographer',rights:'Original',caption:'Cover'}
  const draft:DraftItem={kind:'draft',id:'11111111-2222-4333-8444-555555555555',state:'pending',label:'copy.txt',title:'Story',body:'Body',locale:'en',layer:'world',categoryId:'ai',sourceUrl:'',coverId:photo.id}
  const batch:BatchItem[]=[draft,{kind:'link',id:'link',state:'pending',url:'https://example.org/source',locale:'en'},photo]
  let failUpload=true
  const calls:string[]=[]
  const transport={
    collect: async()=>{calls.push('collect')},
    upload: async()=>{calls.push('upload');if(failUpload)throw Error('upload failed');return image},
    create: async(payload:ReturnType<typeof draftPayload>)=>{calls.push('draft');expect(payload.clientRequestId).toBe(draft.id);expect(payload.media).toEqual(image);return {id:'article-1'}},
  }
  const first=await executeBatch(batch,transport,new Set(['ai']))
  expect(calls).toEqual(['upload','collect'])
  expect(first.find(i=>i.id==='link')?.state).toBe('done')
  expect(first.find(i=>i.id===draft.id)?.state).toBe('failed')
  failUpload=false
  const second=await executeBatch(first,transport,new Set(['ai']))
  expect(calls).toEqual(['upload','collect','upload','draft'])
  expect(second.find(i=>i.id===draft.id)).toMatchObject({state:'done',articleId:'article-1'})
  await executeBatch(second,transport,new Set(['ai']))
  expect(calls).toEqual(['upload','collect','upload','draft'])
})
test('a failed create retries with its uploaded cover rather than uploading twice',async()=>{
  const photo:PhotoItem={kind:'photo',id:'photo',state:'pending',file:new File(['img'],'cover.png',{type:'image/png'}),credit:'Credit',rights:'Permission',caption:''}
  const draft:DraftItem={kind:'draft',id:'draft',state:'pending',label:'Text',title:'Article',body:'Original text',locale:'kk',layer:'eco',categoryId:'science',sourceUrl:'',coverId:'photo'}
  const media={url:'/media/test.png',credit:'Credit',rights:'Permission',caption:''}
  let uploads=0,attempts=0
  const transport={collect:async()=>{},upload:async()=>{uploads++;return media},create:async(payload:ReturnType<typeof draftPayload>)=>{expect(payload.clientRequestId).toBe(draft.id);expect(payload.media).toEqual(media);if(++attempts===1)throw Error('network');return {id:'saved'}}}
  const first=await executeBatch([photo,draft],transport,new Set(['science']))
  expect(first.find(i=>i.id===draft.id)).toMatchObject({state:'failed',attempted:true})
  const second=await executeBatch(first,transport,new Set(['science']))
  expect(uploads).toBe(1)
  expect(attempts).toBe(2)
  expect(second.find(i=>i.id===draft.id)).toMatchObject({state:'done',articleId:'saved'})
})
test('invalid drafts remain editable and are never submitted',async()=>{
  const draft:DraftItem={kind:'draft',id:'draft',state:'pending',label:'Text',title:'Article',body:'Original text',locale:'en',layer:'world',categoryId:'forbidden',sourceUrl:''}
  let attempts=0
  const transport={collect:async()=>{},upload:async()=>({url:'',credit:'',rights:'',caption:''}),create:async()=>{attempts++;return {id:'saved'}}}
  const result=await executeBatch([draft],transport,new Set(['ai']))
  expect(attempts).toBe(0)
  expect(result[0]).toMatchObject({state:'failed',issue:'missingCategory'})
  expect((result[0] as DraftItem).attempted).toBeUndefined()
})
test('DOCX safely extracts only the bounded main document XML',async()=>{
  const path=new TextEncoder().encode('word/document.xml')
  const content=new TextEncoder().encode('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Text</w:t></w:r></w:p></w:document>')
  const localSize=30+path.length+content.length,centralSize=46+path.length
  const zip=new Uint8Array(localSize+centralSize+22)
  const v=new DataView(zip.buffer)
  v.setUint32(0,0x04034b50,true);v.setUint32(18,content.length,true);v.setUint32(22,content.length,true);v.setUint16(26,path.length,true);zip.set(path,30);zip.set(content,30+path.length)
  v.setUint32(localSize,0x02014b50,true);v.setUint32(localSize+20,content.length,true);v.setUint32(localSize+24,content.length,true);v.setUint16(localSize+28,path.length,true);zip.set(path,localSize+46)
  const end=localSize+centralSize
  v.setUint32(end,0x06054b50,true);v.setUint16(end+8,1,true);v.setUint16(end+10,1,true);v.setUint32(end+12,centralSize,true);v.setUint32(end+16,localSize,true)
  expect(await extractDocxXml(zip.buffer)).toContain('<w:t>Text</w:t>')
  v.setUint32(localSize+24,4 * 1024 * 1024,true)
  await expect(extractDocxXml(zip.buffer)).rejects.toThrow()
})


test('one submit stages both pasted input types while retaining invalid or unaccepted input', () => {
  const options = {locale:'ru' as const, categoryId:'ai', layer:'world' as const, textLabel:'Готовый текст'}
  let next = 0
  const result = stageIntakeInputs([], 'https://example.org/a\nnot-a-link', 'Заголовок\nТекст', options, () => `item-${++next}`)
  expect(result.items.map(item => item.kind)).toEqual(['link','draft'])
  expect(result.items[1]).toMatchObject({title:'Заголовок',body:'Заголовок\nТекст',categoryId:'ai',locale:'ru'})
  expect(result.links).toBe('not-a-link')
  expect(result.text).toBe('')
  expect(result.notices).toEqual([{name:'not-a-link',issue:'invalidUrl'}])
  const repeated = stageIntakeInputs(result.items, 'https://example.org/a', '', options, () => `item-${++next}`)
  expect(repeated.items).toHaveLength(2)
  expect(repeated.notices[0]?.issue).toBe('duplicate')
})
