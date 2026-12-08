import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ExternalLink } from './ui'

function renderLink(href: string) {
  return renderToStaticMarkup(createElement(ExternalLink, { href, children: 'Open item' }))
}

test.each([
  '/editorial/articles/demo-article-101',
  '/ru/gazeta/preview/demo-newspaper-102',
  '/ru/about?preview=1',
  'https://example.org/article',
  'http://localhost:6868/articles/123',
])('opens intended app and HTTP(S) destinations safely: %s', href => {
  const markup = renderLink(href)
  expect(markup).toContain(`href="${href}"`)
  expect(markup).toContain('target="_blank"')
  expect(markup).toContain('rel="noopener noreferrer"')
})

test.each([
  '',
  'not-a-url',
  '../articles/123',
  '?preview=1',
  '#article',
  '//example.org/article',
  '/\\example.org/article',
  '/\t/example.org/article',
  '/\r\n/example.org/article',
  'javascript:alert(1)',
  'data:text/html,hello',
  'file:///tmp/article.html',
])('keeps an unintended destination as plain text: %s', href => {
  expect(renderLink(href)).toBe('<span>Open item</span>')
})
