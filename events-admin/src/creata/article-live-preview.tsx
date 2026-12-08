import { articleBodyBlocks, articlePhotoLayout, htmlArticleSource, safeExternalUrl, storyDevelopmentVisible, type Article, type Locale } from '@creata/contracts'
import { ArticleBodyBlockView } from '@creata/brand/article-body'
import { ArticleHtmlFrame } from '@creata/brand/article-html-frame'
import { formatDate, tr } from './i18n'
import { ArticlePhotoFigure } from './article-photos'
import {editorialMediaPreviewURL} from './visual-article-model'

export function ArticleLivePreview({ article, language, label, publicWebsite }: {
  article: Article
  language: Locale
  label: string
  publicWebsite: string
}) {
  const text = (key: 'title' | 'lead' | 'summary' | 'body' | 'actions') => article[key]?.[language] || ''
  const summary = text('summary'), actions = storyDevelopmentVisible ? text('actions') : ''
  const html = htmlArticleSource(text('body'))
  const blocks = html === null ? articleBodyBlocks(text('body')) : []
  const { cover, inline } = articlePhotoLayout(article)
  const sources = article.sources?.flatMap(source => {
    const href = safeExternalUrl(source.url)
    return href ? [{ source, href }] : []
  }) ?? []
  const updates = (storyDevelopmentVisible ? article.storyUpdates ?? [] : []).flatMap(update => {
    const title = update.title[language]?.trim()
    const body = update.body[language]?.trim()
    const href = safeExternalUrl(update.sourceUrl)
    const timestamp = Date.parse(update.occurredAt)
    return title && body && href && Number.isFinite(timestamp) ? [{ ...update, title, body, href, timestamp }] : []
  }).sort((left, right) => right.timestamp - left.timestamp)
  const latest = updates[0]
  const audience = article.actionGuide?.audience[language]?.trim()
  const steps = article.actionGuide?.steps[language]?.trim()
  const guideSource = safeExternalUrl(article.actionGuide?.sourceUrl ?? '')
  const guide = storyDevelopmentVisible && audience && steps && guideSource ? { audience, steps, href: guideSource } : null
  const contents: { id: string; label: string }[] = []
  if (summary) contents.push({ id: 'summary', label: tr('articleBrief', language) })
  if (latest) contents.push({ id: 'timeline', label: tr('storyUpdates', language) })
  if (html !== null) contents.push({ id: 'article-text', label: tr('body', language) })
  for (const block of blocks) {
    if (block.id) contents.push({ id: block.id, label: block.label || tr('body', language) })
  }
  if (actions) contents.push({ id: 'actions', label: tr('actions', language) })
  if (guide) contents.push({ id: 'action-guide', label: tr('storyGuide', language) })
  if (sources.length) contents.push({ id: 'sources', label: tr('facts', language) })

  return <section className='article-live-preview' id='article-live-preview' aria-label={label} lang={language}>
    <p className='article-live-preview-label'>{tr('livePreviewLocal', language)}</p>
    <h3>{text('title') || tr('untitled', language)}</h3>
    {text('lead') && <p className='article-live-lead'>{text('lead')}</p>}
    {article.media?.url && inline.length > 0 && <figure className='article-photo'>
      <img src={editorialMediaPreviewURL(article.media.url,publicWebsite)} alt={article.media.caption} referrerPolicy='no-referrer'/>
      <figcaption>{article.media.caption}{article.media.credit && ` · ${article.media.credit}`}</figcaption>
    </figure>}
    {cover && <ArticlePhotoFigure photo={{...cover,url:editorialMediaPreviewURL(cover.url,publicWebsite)}} language={language} priority/>}
    {latest && <p className='article-live-latest'>
      <strong>{tr('storyLatest', language)}</strong>{' · '}
      <time dateTime={latest.occurredAt}>{formatDate(latest.occurredAt, language, true)}</time>
    </p>}
    {contents.length > 1 && <nav aria-label={tr('articleContents', language)}>
      <strong>{tr('articleContents', language)}</strong>
      <ul>{contents.map(item => <li key={item.id}>
        <a href={`#live-${item.id}`} onClick={event => {
          event.preventDefault()
          document.getElementById(`live-${item.id}`)?.scrollIntoView({ block: 'nearest' })
        }}>{item.label}</a>
      </li>)}</ul>
    </nav>}
    {summary && <p id='live-summary' className='article-live-summary'>{summary}</p>}
    {latest && <section id='live-timeline'>
      <h4>{tr('storyUpdates', language)}</h4>
      <ol className='article-live-updates'>{updates.map(update => <li key={update.id}>
        <time dateTime={update.occurredAt}>{formatDate(update.occurredAt, language, true)}</time>
        <h5>{update.title}</h5>
        <p>{update.body}</p>
        <div className='article-live-update-links'>
          <a className='external-link' href={update.href} target='_blank' rel='noopener noreferrer'>{tr('storyUpdateSource', language)}</a>
          {update.articleSlug?.trim() && <a className='external-link' href={`${publicWebsite}/${language}/articles/${encodeURIComponent(update.articleSlug.trim())}`}
            target='_blank' rel='noopener noreferrer'>{tr('storyRelatedArticle', language)}</a>}
        </div>
      </li>)}</ol>
    </section>}
    <div className='article-live-prose' id={html !== null ? 'live-article-text' : undefined}>
      {html !== null ? <ArticleHtmlFrame source={html} title={tr('body', language)} language={language}/> : blocks.length ? blocks.map((block, index) => (
        <ArticleBodyBlockView key={index} block={block} headingAs='h4' idPrefix='live-' resolvePhotoUrl={url=>editorialMediaPreviewURL(url,publicWebsite)}/>
      )) : <p className='muted'>{tr('livePreviewEmpty', language)}</p>}
    </div>
    {inline.map(photo => <ArticlePhotoFigure key={photo.url} photo={{...photo,url:editorialMediaPreviewURL(photo.url,publicWebsite)}} language={language}/>)}
    {actions && <section id='live-actions'><h4>{tr('actions', language)}</h4><p>{actions}</p></section>}
    {guide && <section id='live-action-guide' className='article-live-guide'>
      <h4>{tr('storyGuide', language)}</h4>
      <dl>
        <dt>{tr('storyGuideAudience', language)}</dt><dd>{guide.audience}</dd>
        <dt>{tr('storyGuideSteps', language)}</dt><dd>{guide.steps}</dd>
      </dl>
      <a className='external-link' href={guide.href} target='_blank' rel='noopener noreferrer'>{tr('storyGuideSource', language)}</a>
    </section>}
    {sources.length > 0 && <section id='live-sources'>
      <h4>{tr('facts', language)}</h4>
      <ul className='article-live-sources'>{sources.map(({ source, href }, index) => <li key={`${href}-${index}`}>
        <strong>{source.title || new URL(href).hostname}</strong>
        {source.publishedAt && <time dateTime={source.publishedAt}>{formatDate(source.publishedAt, language)}</time>}
      </li>)}</ul>
    </section>}
  </section>
}
