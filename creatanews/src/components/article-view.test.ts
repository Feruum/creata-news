import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Article } from '@/lib/models'
import { ArticleView } from './article-view'
import { PublishedNewspaper } from '@/features/newspaper/published-issue'
import type { NewspaperPublication } from '@creata/contracts'

const campus = {
  url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Campus.jpg',
  caption: 'Campus courtyard',
  credit: 'Test photographer',
  rights: 'CC BY 4.0',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Campus.jpg',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
}
const garden = { ...campus, url: 'https://upload.wikimedia.org/wikipedia/commons/a/aa/Garden.jpg', caption: 'Botanical garden' }
const prose = 'The university opened the campus to visitors.'

test('the website draft preview renders automatic cover and body photos with their attribution', () => {
  const emptyText = { ru: '', kk: '', en: '' }
  const article: Article = {
    id: 'campus', slug: 'campus', categoryId: 'campus', region: 'KZ', authorId: 'staff', layer: 'world',
    createdAt: '2026-11-23T00:00:00Z', updatedAt: '2026-11-23T00:00:00Z', status: 'review', revision: 1,
    title: { ...emptyText, en: 'Campus opening' }, lead: emptyText, body: { ...emptyText, en: prose },
    summary: emptyText, actions: emptyText, tags: [], sources: [], reviewNotes: [], photos: [campus, garden],
  }
  const html = renderToStaticMarkup(createElement(ArticleView, { article, locale: 'en', preview: true }))

  expect(html).toContain('src="' + campus.url + '"')
  expect(html).toContain('src="' + garden.url + '"')
  expect(html.indexOf('<figcaption>Campus courtyard')).toBeLessThan(html.indexOf(prose))
  expect(html.indexOf('<figcaption>Botanical garden')).toBeGreaterThan(html.indexOf(prose))
  expect(html).toContain('Test photographer')
  expect(html).toContain('href="' + campus.sourceUrl + '"')
  expect(html).toContain('href="' + campus.licenseUrl + '"')
  expect(html).toContain('referrerPolicy="no-referrer"')
})

test('article rendering hides legacy action and story panels even when saved data is present', () => {
  const text = (en: string) => ({ ru: '', kk: '', en })
  const article: Article = {
    id: 'story', slug: 'story', categoryId: 'campus', region: 'KZ', authorId: 'staff', layer: 'world',
    createdAt: '2026-11-23T00:00:00Z', updatedAt: '2026-11-23T00:00:00Z', status: 'review', revision: 1,
    title: text('Story'), lead: text('Lead'), body: text(prose), summary: text('Summary'), actions: text('Hidden advice'), tags: [], sources: [], reviewNotes: [],
    actionGuide: { audience: text('Hidden audience'), steps: text('Hidden instructions'), sourceUrl: 'https://example.org/guide' },
    storyUpdates: [{ id: 'past', occurredAt: '2026-11-20T00:00:00Z', title: text('Hidden timeline'), body: text('Hidden update'), sourceUrl: 'https://example.org/update' }],
  }
  const html = renderToStaticMarkup(createElement(ArticleView, { article, locale: 'en', preview: true }))
  expect(html).toContain(prose)
  for (const hidden of ['Hidden advice', 'Hidden audience', 'Hidden instructions', 'Hidden timeline', 'article-timeline', 'article-guide', 'article-action']) expect(html).not.toContain(hidden)
})

test('published and staff article views render the editable semantic body without raw imported markup', () => {
  const text = (en: string) => ({ ru: '', kk: '', en })
  const article: Article = {
    id: 'structured', slug: 'structured', categoryId: 'campus', region: 'KZ', authorId: 'staff', layer: 'world',
    createdAt: '2026-11-23T00:00:00Z', updatedAt: '2026-11-23T00:00:00Z', status: 'published', revision: 1,
    title: text('Structured article'), lead: text(''), summary: text(''), actions: text(''),
    body: text('## Section\n\n**Important** and _emphasis_ with [source](<https://example.org/report>).\n\n> A quote\n\n- One\n- Two\n\n3. Three\n4. Four\n\n---\n\n<note>Plain text</note>'),
    tags: [], sources: [], reviewNotes: [],
  }
  const html = renderToStaticMarkup(createElement(ArticleView, { article, locale: 'en', preview: true }))
  expect(html).toContain('id="article-section-1"')
  expect(html).toContain('<strong>Important</strong>')
  expect(html).toContain('<em>emphasis</em>')
  expect(html).toContain('href="https://example.org/report"')
  expect(html).toContain('<blockquote>A quote</blockquote>')
  expect(html).toContain('<ul><li>One</li><li>Two</li></ul>')
  expect(html).toContain('<ol start="3"><li>Three</li><li>Four</li></ol>')
  expect(html).toContain('<hr/>')
  expect(html).toContain('&lt;note&gt;Plain text&lt;/note&gt;')
})


test('a managed newspaper issue renders the saved article block markup in its columns', () => {
  const text = (en: string) => ({ ru: '', kk: '', en })
  const article: Article = {
    id: 'paper-story', slug: 'paper-story', categoryId: 'campus', region: 'KZ', authorId: 'staff', layer: 'world',
    createdAt: '2026-11-23T00:00:00Z', updatedAt: '2026-11-23T00:00:00Z', status: 'published', revision: 1,
    title: text('Newspaper story'), lead: text(''), summary: text(''), actions: text(''),
    body: text('## Section\n\n**Important** [source](<https://example.org/report>)\n\n- One\n- Two\n\n---'),
    tags: [], sources: [], reviewNotes: [],
  }
  const cover = { url: '', caption: '', credit: '', rights: '' }
  const issue: NewspaperPublication = { id: 'paper', slug: 'paper', number: '2', date: '2026-11-23', title: 'Paper', description: '', locale: 'en', cover, revision: 1, publishedRevision: 1, pages: 1, entries: [{ id: 'entry', articleId: article.id, article, photo: cover }], format: 'managed' }
  const html = renderToStaticMarkup(createElement(PublishedNewspaper, { issue, locale: 'en' }))
  expect(html).toContain('<h3>Section</h3>')
  expect(html).toContain('<strong>Important</strong>')
  expect(html).toContain('href="https://example.org/report"')
  expect(html).toContain('<ul><li>One</li><li>Two</li></ul>')
  expect(html).toContain('<hr/>')
})

test('a custom HTML article is rendered as an isolated document in the public reader and newspaper', () => {
  const text = (en: string) => ({ ru: '', kk: '', en })
  const article: Article = {
    id: 'custom', slug: 'custom', categoryId: 'campus', region: 'KZ', authorId: 'staff', layer: 'world',
    createdAt: '2026-11-23T00:00:00Z', updatedAt: '2026-11-23T00:00:00Z', status: 'published', revision: 1,
    title: text('Custom article'), lead: text(''), summary: text(''), actions: text(''),
    body: text('<!--creata-article-html:v1-->\n<style>.cards{display:grid}</style><article class="cards"><h2>Custom layout</h2><p>Story text</p></article>'),
    tags: [], sources: [], reviewNotes: [],
  }
  const cover = { url: '', caption: '', credit: '', rights: '' }
  const issue: NewspaperPublication = { id: 'paper', slug: 'paper', number: '2', date: '2026-11-23', title: 'Paper', description: '', locale: 'en', cover, revision: 1, publishedRevision: 1, pages: 1, entries: [{ id: 'entry', articleId: article.id, article, photo: cover }], format: 'managed' }
  for (const rendered of [
    renderToStaticMarkup(createElement(ArticleView, { article, locale: 'en', preview: true })),
    renderToStaticMarkup(createElement(PublishedNewspaper, { issue, locale: 'en' })),
  ]) {
    expect(rendered).toContain('data-testid="article-html-frame"')
    expect(rendered).toContain('srcDoc=')
    expect(rendered).toContain('.cards{display:grid}')
    expect(rendered).toContain('Custom layout')
    expect(rendered).not.toContain('creata-article-html:v1')
    expect(rendered).not.toContain('allow-scripts')
  }
})

test('a library photo remains between paragraphs in the saved reader and newspaper', () => {
  const text=(en:string)=>({ru:'',kk:'',en})
  const image={assetId:'park-photo',url:'https://media.example.org/park.jpg',caption:'City park',credit:'Photographer',rights:'Permission granted'}
  const article:Article={
    id:'photo-story',slug:'photo-story',categoryId:'campus',region:'KZ',authorId:'staff',layer:'world',
    createdAt:'2026-11-23T00:00:00Z',updatedAt:'2026-11-23T00:00:00Z',status:'published',revision:1,
    title:text('City park'),lead:text(''),summary:text(''),actions:text(''),tags:[],sources:[],reviewNotes:[],
    body:text(`First paragraph.\n<!--creata-inline-photo:v1 ${JSON.stringify(image)}-->\nSecond paragraph.`),
  }
  const cover={url:'',caption:'',credit:'',rights:''}
  const issue:NewspaperPublication={id:'paper',slug:'paper',number:'2',date:'2026-11-23',title:'Paper',description:'',locale:'en',cover,revision:1,publishedRevision:1,pages:1,entries:[{id:'entry',articleId:article.id,article,photo:cover}],format:'managed'}
  for(const html of [renderToStaticMarkup(createElement(ArticleView,{article,locale:'en',preview:true})),renderToStaticMarkup(createElement(PublishedNewspaper,{issue,locale:'en'}))]){
    expect(html).toContain('src="https://media.example.org/park.jpg"')
    expect(html).toContain('alt="City park"')
    expect(html).toContain('Photographer · Permission granted')
    expect(html.indexOf('<figcaption>City park')).toBeGreaterThan(html.indexOf('First paragraph.'))
    expect(html.indexOf('<figcaption>City park')).toBeLessThan(html.indexOf('Second paragraph.'))
    expect(html).not.toContain('creata-inline-photo:v1')
  }
})
