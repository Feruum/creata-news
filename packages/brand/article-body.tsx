import { Fragment, type ReactNode } from 'react'
import { articleInlineParts, safeMediaImageUrl, type ArticleBodyBlock, type ArticleInlinePart } from '@creata/contracts'

function renderParts(parts: ArticleInlinePart[]): ReactNode[] {
  return parts.map((part, index) => {
    switch (part.kind) {
      case 'text': return part.text
      case 'code': return <code key={index}>{part.text}</code>
      case 'strong': return <strong key={index}>{renderParts(part.children)}</strong>
      case 'emphasis': return <em key={index}>{renderParts(part.children)}</em>
      case 'link': return <a key={index} href={part.href} target='_blank' rel='noopener noreferrer'>{renderParts(part.children)}</a>
      case 'break': return <br key={index}/>
    }
  })
}

function content(text: string) {
  return renderParts(articleInlineParts(text))
}

/** Shared article markup for the reader and saved/live previews. */
export function ArticleBodyBlockView({ block, headingAs = 'h2', headingClassName, idPrefix, resolvePhotoUrl = url => url }: {
  block: ArticleBodyBlock
  headingAs?: 'h2' | 'h3' | 'h4'
  headingClassName?: string
  idPrefix?: string
  resolvePhotoUrl?: (url: string) => string
}) {
  const id = idPrefix !== undefined && block.id ? idPrefix + block.id : undefined
  switch (block.kind) {
    case 'photo': {
      const photo = block.photo
      const src = photo && safeMediaImageUrl(resolvePhotoUrl(photo.url))
      if (!photo || !src) return null
      return <figure className='article-photo article-body-photo'>
        <img src={src} alt={photo.caption} loading='lazy' referrerPolicy='no-referrer'/>
        <figcaption>{[photo.caption, photo.credit, photo.rights].filter(Boolean).join(' · ')}</figcaption>
      </figure>
    }
    case 'heading': {
      const Heading = headingAs
      return <Heading id={id} className={headingClassName}>{content(block.heading ?? '')}</Heading>
    }
    case 'quote':
      return <blockquote id={id}>{block.lines.map((line, index) => <Fragment key={index}>{index > 0 && <br/>}{content(line)}</Fragment>)}</blockquote>
    case 'bullet-list':
      return <ul id={id}>{block.lines.map((line, index) => <li key={index}>{content(line)}</li>)}</ul>
    case 'numbered-list':
      return <ol id={id} start={block.listStart ?? 1}>{block.lines.map((line, index) => <li key={index}>{content(line)}</li>)}</ol>
    case 'divider':
      return <hr id={id}/>
    case 'paragraph':
      return <p id={id}>{content(block.text)}</p>
  }
}
