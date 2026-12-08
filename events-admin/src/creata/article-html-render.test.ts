import { expect, test } from 'bun:test'
import { articlePlainText, encodeHtmlArticleBody, htmlArticleSource, htmlArticleWithinLimit, prepareHtmlArticle } from '@creata/contracts'

test('custom HTML is explicitly marked, leaving existing text untouched', () => {
  const ordinary = '<note>Literal text</note>\n## Section'
  expect(htmlArticleSource(ordinary)).toBeNull()
  expect(articlePlainText(ordinary)).toBe(ordinary)
  const source = '<article><h2>Example</h2><p>News content.</p></article>'
  expect(htmlArticleSource(encodeHtmlArticleBody(source))).toBe(source)
  expect(articlePlainText(encodeHtmlArticleBody(source))).toBe('Example News content.')
})

test('standalone markup and local CSS are retained in an isolated, standards-mode document', () => {
  const result = prepareHtmlArticle('<html class="theme"><head><title>Story</title><style>.cards{display:grid;grid-template-columns:1fr 1fr}</style></head><body class="page"><section class="cards"><div style="padding:12px">First</div><div>Second</div></section><p><a href="https://example.org/">Source</a></p><img src="https://example.org/photo.jpg" alt="Illustration"></body></html>', 'en')
  expect(result.srcDoc.startsWith('<!doctype html><html class="theme" lang="en">')).toBe(true)
  expect(result.srcDoc).toContain('<body class="page">')
  expect(result.srcDoc).toContain('.cards{display:grid;grid-template-columns:1fr 1fr}')
  expect(result.srcDoc).toContain('<div style="padding:12px">First</div>')
  expect(result.srcDoc).toContain('href="https://example.org/" target="_blank" rel="noopener noreferrer"')
  expect(result.srcDoc).toContain('src="https://example.org/photo.jpg" referrerpolicy="no-referrer"')
  expect(result.srcDoc.indexOf('Content-Security-Policy')).toBeLessThan(result.srcDoc.indexOf('.cards'))
  expect(result.title).toBe('Story')
  expect(result.text).toBe('First Second Source')
})

test('only static document content is rendered; document metadata, scripts and interactive embeds are omitted', () => {
  const result = prepareHtmlArticle('<head><base href="https://example.org/"><link rel="stylesheet" href="https://example.org/site.css"><meta name="description" content="Original description"></head><body><script type="application/json">{"sample":"metadata"}</script><iframe title="Embedded widget" src="https://example.org/widget"></iframe><form><label>Search<input name="q"></label></form><article><p>Visible news</p></article></body>')
  const frame = result.srcDoc
  for (const omitted of ['<base', '<link', 'Original description', '<script', 'Embedded widget', '<iframe', '<form', '<input']) expect(frame).not.toContain(omitted)
  expect(frame).toContain("script-src 'none'")
  expect(frame).toContain("form-action 'none'")
  expect(frame).toContain("frame-src 'none'")
  expect(result.text).toBe('Visible news')
  expect(result.hasContent).toBe(true)
  expect(prepareHtmlArticle('<style>p{color:blue}</style>').hasContent).toBe(false)
})

test('legacy and unknown static wrappers retain readable children and responsive image candidates', () => {
  const result = prepareHtmlArticle('<center><font color="blue">Heading</font></center><custom-layout><p>Body <strong>with</strong> text.</p></custom-layout><picture><source media="(min-width: 600px)" srcset="https://example.org/wide.jpg"><img src="https://example.org/narrow.jpg" srcset="https://example.org/narrow.jpg 1x, https://example.org/large.jpg 2x" alt="Photo"></picture>')
  expect(result.srcDoc).toContain('<center><font color="blue">Heading</font></center>')
  expect(result.srcDoc).toContain('<p>Body <strong>with</strong> text.</p>')
  expect(result.srcDoc).toContain('<source media="(min-width: 600px)" srcset="https://example.org/wide.jpg">')
  expect(result.srcDoc).toContain('srcset="https://example.org/narrow.jpg 1x, https://example.org/large.jpg 2x"')
  expect(result.text).toBe('Heading Body with text.')
})

test('source lengths are bounded in UTF-8 before parsing, and invalid documents do not display raw code', () => {
  const tooLong = '<p>' + 'я'.repeat(100_000) + '</p>'
  expect(htmlArticleWithinLimit(tooLong)).toBe(false)
  expect(() => prepareHtmlArticle(tooLong)).toThrow()
  expect(() => prepareHtmlArticle('<section>'.repeat(200)+'Text'+'</section>'.repeat(200))).toThrow()
  expect(articlePlainText(encodeHtmlArticleBody(tooLong))).toBe('')
})
