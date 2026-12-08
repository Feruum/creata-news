import { expect, test } from 'bun:test'
import { parseVisualBody, replaceVisualBodyText, insertVisualHeading, coverFromAsset, coverSelectable, editorialMediaPreviewURL, sourceOffset } from './visual-article-model'
import * as visualModel from './visual-article-model'
import { articleBodyBlocks, type MediaAsset } from '@creata/contracts'

test('visual editing identifies the same markdown headings as the published article while retaining exact text and separators', () => {
  const body = 'First paragraph.\r\n\r\n  ### Heading ###  \r\n\r\nSecond paragraph.\r\n## Another\r\n\r\nLast paragraph.\r\n'
  const blocks = parseVisualBody(body)
  expect(blocks.map(block => block.kind)).toEqual(['prose', 'heading', 'prose', 'heading', 'prose'])
  expect(blocks.filter(block=>block.kind==='heading').map(block=>block.text)).toEqual(articleBodyBlocks(body).flatMap(block=>block.heading?[block.heading]:[]))
  for (const block of blocks) expect(replaceVisualBodyText(body,block,block.text)).toBe(body)
  expect(replaceVisualBodyText(body,blocks[1],'Revised heading')).toBe(body.replace('Heading ###','Revised heading ###'))
  expect(replaceVisualBodyText(body,blocks[2],'Revised paragraph.')).toBe(body.replace('Second paragraph.','Revised paragraph.'))
})

test('a single unheaded body stays an exact freely editable field',()=>{
  const body='\nA long line.\n\nSecond line.\n'
  const [block]=parseVisualBody(body)
  expect(block.text).toBe(body)
  expect(replaceVisualBodyText(body,block,'Replacement\n\nBody')).toBe('Replacement\n\nBody')
})

test('empty space between adjacent headings can receive prose without joining either heading',()=>{
  const body='## First\n## Second'
  const blocks=parseVisualBody(body)
  const middle=blocks.find(block=>block.kind==='prose'&&block.start>0&&block.end<body.length)!
  const changed=replaceVisualBodyText(body,middle,'Text between headings.')
  expect(articleBodyBlocks(changed).map(block=>block.heading||block.text)).toEqual(['First','Text between headings.','Second'])
  const end=blocks.at(-1)!
  expect(replaceVisualBodyText(body,end,'Trailing prose.')).toBe('## First\n## Second\n\nTrailing prose.')
})

test('native textarea caret positions map to the canonical CRLF body and edits preserve its line ending style',()=>{
  const body='One\r\nTwo\r\nThree'
  expect(sourceOffset(body,8)).toBe(10)
  expect(replaceVisualBodyText(body,parseVisualBody(body)[0],'One\nRevised\nThree')).toBe('One\r\nRevised\r\nThree')
})

test('inserting a heading at the current line preserves existing prose',()=>{
  const body='First paragraph.\n\nSecond paragraph.'
  const result=insertVisualHeading(body,body.indexOf('Second'),'Section')
  expect(result.body).toBe('First paragraph.\n\n## Section\n\nSecond paragraph.')
  expect(result.body.slice(result.headingStart,result.headingStart+10)).toBe('## Section')
  expect(insertVisualHeading('Text',4,'Section').body).toBe('Text\n\n## Section')
})

test('choosing a library image keeps copyright and caption metadata without assigning library lifecycle fields',()=>{
  const asset={id:'photo',url:'/media/photo.jpg',mime:'image/jpeg',caption:'Caption',credit:'Photographer',rights:'CC BY 4.0',needsRightsReview:true,revision:2} as MediaAsset
  expect(coverFromAsset(asset)).toEqual({url:'/media/photo.jpg',caption:'Caption',credit:'Photographer',rights:'CC BY 4.0'})
  expect(coverFromAsset({...asset,mime:'video/mp4'})).toBeNull()
  expect(coverFromAsset({...asset,url:'javascript:alert(1)'})).toBeNull()
  expect(coverFromAsset({...asset,url:'data:image/png;base64,aGVsbG8='})?.url).toBe('data:image/png;base64,aGVsbG8=')
  expect(coverSelectable(asset)).toBe(false)
  expect(coverSelectable({...asset,needsRightsReview:false})).toBe(true)
  expect(coverSelectable({...asset,credit:' ',needsRightsReview:false})).toBe(false)
})

test('protected newspaper previews use the public gate without rewriting the stored URL',()=>{
 const alias='/newspaper/issues/01/cover.png'
 expect(editorialMediaPreviewURL(alias,'http://127.0.0.1:3002/')).toBe('http://127.0.0.1:3002'+alias)
 expect(editorialMediaPreviewURL(alias,'')).toBe(alias)
 expect(editorialMediaPreviewURL('https://cdn.example.org/media.png','https://creata.test')).toBe('https://cdn.example.org/media.png')
 expect(editorialMediaPreviewURL('/other/media.png','https://creata.test')).toBe('/other/media.png')
})

test('an inserted library photo separates editable prose without exposing metadata as a text field', () => {
  const photo = { assetId: 'park-photo', url: '/media/park.jpg', caption: 'City park', credit: 'Photographer', rights: 'Permission' }
  const line = `<!--creata-inline-photo:v1 ${JSON.stringify(photo)}-->`
  const body = `First paragraph.\r\n\r\n${line}\r\n\r\nSecond paragraph.`
  const blocks = parseVisualBody(body)
  expect(blocks.map(block => block.kind)).toEqual(['prose', 'photo', 'prose'])
  expect(blocks[1].photo).toEqual(photo)
  expect(blocks[0].text).toBe('First paragraph.')
  expect(blocks[2].text).toBe('Second paragraph.')
  expect(replaceVisualBodyText(body, blocks[0], 'Revised first paragraph.')).toBe(body.replace('First paragraph.', 'Revised first paragraph.'))
  expect(replaceVisualBodyText(body, blocks[2], 'Revised second paragraph.')).toBe(body.replace('Second paragraph.', 'Revised second paragraph.'))
})

test('a photo inserted at a paragraph boundary or from inside a paragraph keeps all original text', () => {
  const photo = { assetId: 'park-photo', url: '/media/park.jpg', caption: 'City park', credit: 'Photographer', rights: 'Permission' }
  const body = 'First paragraph.\r\n\r\nSecond paragraph.'
  const line = `<!--creata-inline-photo:v1 ${JSON.stringify(photo)}-->`
  expect(typeof visualModel.insertVisualPhoto).toBe('function')
  for (const caret of [body.indexOf('Second'), body.indexOf('paragraph')]) {
    const result = visualModel.insertVisualPhoto(body, caret, photo)
    expect(articleBodyBlocks(result.body).map(block => block.kind==='photo' ? block.photo : block.text)).toEqual(['First paragraph.', photo, 'Second paragraph.'])
    const image = parseVisualBody(result.body).find(block=>block.kind==='photo')!
    expect(result.body.slice(image.start,image.end)).toBe(line)
    expect(result.nextProseStart).toBe(image.end)
    expect(result.body.replace(/\r\n/g,'')).not.toContain('\n')
    expect(visualModel.removeVisualPhoto(result.body,image)).toBe(body)
  }
})

test('adding a photo to the end leaves an editable next paragraph and removing it preserves the prose', () => {
  const photo = { assetId: 'park-photo', url: '/media/park.jpg', caption: 'City park', credit: 'Photographer', rights: 'Permission' }
  expect(typeof visualModel.insertVisualPhoto).toBe('function')
  const result=visualModel.insertVisualPhoto('Text',4,photo)
  const blocks=parseVisualBody(result.body)
  expect(blocks.map(block=>block.kind)).toEqual(['prose','photo','prose'])
  expect(blocks[2].start).toBe(result.nextProseStart)
  expect(articleBodyBlocks(replaceVisualBodyText(result.body,blocks[2],'More text.')).map(block=>block.kind==='photo'?'photo':block.text)).toEqual(['Text','photo','More text.'])
  expect(visualModel.removeVisualPhoto(result.body,blocks[1])).toBe('Text')
})
