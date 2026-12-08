import { expect, test } from 'bun:test'
import { articleBodyBlocks } from '../src/article-content'
import { articlePlainText } from '../src/article-html'

const photo = { assetId: 'park-photo', url: 'https://media.example.org/park.jpg', caption: 'City park', credit: 'Photographer', rights: 'Photographer permission' }
const line = `<!--creata-inline-photo:v1 ${JSON.stringify(photo)}-->`

test('a reserved photo line produces a figure between the original paragraphs', () => {
  const blocks = articleBodyBlocks(`First paragraph.\r\n\r\n${line}\r\n\r\nSecond paragraph.`)
  expect(blocks.map(block => block.kind)).toEqual(['paragraph', 'photo', 'paragraph'])
  expect(blocks[1].photo).toEqual(photo)
  expect(blocks[1].id).toBeUndefined()
  expect(blocks[1].label).toBeUndefined()
  expect(blocks[2].text).toBe('Second paragraph.')
})

test('prose extraction excludes photo metadata and leaves the original ordinary text intact', () => {
  expect(articlePlainText(`First paragraph.\n${line}\nSecond paragraph.`)).toBe('First paragraph.\nSecond paragraph.')
  expect(articlePlainText('## Heading\n\nOrdinary text.')).toBe('## Heading\n\nOrdinary text.')
})

test('plain Markdown images and incomplete photo records do not become a figure', () => {
  for (const text of [
    '![City park](https://media.example.org/park.jpg)',
    `<!--creata-inline-photo:v1 ${JSON.stringify({ ...photo, credit: '' })}-->`,
    `<!--creata-inline-photo:v1 ${JSON.stringify({ ...photo, rights: ' ' })}-->`,
    `<!--creata-inline-photo:v1 ${JSON.stringify({ ...photo, assetId: '' })}-->`,
    `<!--creata-inline-photo:v1 ${JSON.stringify({ ...photo, url: 'file:///tmp/park.jpg' })}-->`,
  ]) expect(articleBodyBlocks(text)[0].kind).toBe('paragraph')
})
