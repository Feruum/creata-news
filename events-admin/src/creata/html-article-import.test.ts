import { expect, test } from 'bun:test'
import { parseHtmlArticle } from './html-article-import'
import { classifyBatchFile, documentIssue, readBatchDocument, validateBatchItem, type DraftItem } from './bulk-intake-model'

const marker = '<!--creata-article-html:v1-->\n'
const html = `<!doctype html><html><head><title>Site title</title><style>.cards { display: grid; gap: 12px; }</style></head><body class="layout"><main><article><h1>Новости &amp; идеи</h1><div class="cards"><p style="color: blue">First <strong>important</strong> detail.</p><p>Second</p></div><img src="https://example.org/photo.png" alt="Photo"></article></main></body></html>`

test('HTML import suggests a readable title and stores the original markup and styles', () => {
  expect(parseHtmlArticle(html, 'Fallback')).toEqual({ title: 'Новости & идеи', body: marker + html })
})

test('HTML fragments and malformed ordinary markup keep their source; empty documents are rejected', async () => {
  const fragment = '<p>Text &amp; more<p>Second'
  expect(await readBatchDocument(new File([fragment], 'article.HTM', { type: 'text/html' }))).toEqual({ title: 'article', body: marker + fragment })
  expect(classifyBatchFile(new File(['<p>News</p>'], 'article.HTML'))).toBe('document')
  expect(documentIssue(parseHtmlArticle('<html><body> </body></html>', 'Empty').body)).toBe('emptyDocument')
  expect(documentIssue(parseHtmlArticle('<img src="https://example.org/photo.png" alt="News photo">', 'Image').body)).toBeUndefined()
  expect(classifyBatchFile(new File([new Uint8Array(2*1024*1024+1)], 'large.html'))).toBe('fileTooLarge')
})

test('HTML parsing bounds document tree complexity before walking it', () => {
  expect(() => parseHtmlArticle('<div>'.repeat(200)+'Text'+'</div>'.repeat(200), 'Deep')).toThrow()
})

test('HTML import decodes declared Windows-1251 and BOM-marked UTF-16 without changing the markup', async () => {
  const cyrillic = Uint8Array.from([0xcf,0xf0,0xe8,0xe2,0xe5,0xf2])
  const cp1251 = new File([new TextEncoder().encode('<meta charset="windows-1251"><p>'), cyrillic, new TextEncoder().encode('</p>')], 'old.html')
  expect((await readBatchDocument(cp1251)).body).toBe(marker + '<meta charset="windows-1251"><p>Привет</p>')
  const utf16 = new File([Buffer.from('\uFEFF<p>Привет</p>', 'utf16le')], 'utf16.html')
  expect((await readBatchDocument(utf16)).body).toBe(marker + '<p>Привет</p>')
  await expect(readBatchDocument(new File([cyrillic], 'undeclared.html'))).rejects.toThrow()
})

test('edited staged HTML must still contain visible content and respect UTF-8 limits', () => {
  const draft: DraftItem = { id:'html', kind:'draft', state:'pending', label:'page.html', title:'Page', body:marker+'<style>p { color: red; }</style>', locale:'en', categoryId:'ai', layer:'world', sourceUrl:'' }
  expect(validateBatchItem(draft, new Set(['ai']))).toBe('missingBody')
  expect(documentIssue(marker + '<p>' + 'я'.repeat(95_000) + '</p>')).toBe('textTooLong')
})
