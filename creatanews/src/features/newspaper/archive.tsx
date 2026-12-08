import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import type { Locale } from '@/lib/models'
import { localePath } from '@/lib/i18n'
import { newspaperCopy, newspaperDate, type NewspaperIssue } from './catalog'
import { NewspaperCoverFallback } from './cover-fallback'
import { copy } from '@/lib/i18n'
import './newspaper.css'

function IssueTitle({issue}:{issue:NewspaperIssue}) {
  const title = issue.title?.trim() || 'Creata News'
  const number = issue.number.trim()
  // Preserve editorial titles that already include the number, without
  // treating №01 as a match inside longer or compound issue identifiers.
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const existing = new RegExp(`№\\s*${escaped}(?![\\p{L}\\p{N}_-]|[./][\\p{L}\\p{N}])`, 'u').exec(title)
  return existing
    ? <>{title.slice(0,existing.index)}<span>{existing[0]}</span>{title.slice(existing.index + existing[0].length)}</>
    : <>{title} <span>№{number}</span></>
}

export function NewspaperArchive({ locale, issues, error = false }: { locale: Locale; issues: NewspaperIssue[]; error?: boolean }) {
  const t = newspaperCopy[locale]
  return <section className="gazeta-archive" aria-labelledby="gazeta-title">
    <header className="gazeta-archive-heading">
      <p>{t.archive}</p>
      <h1 id="gazeta-title">{t.title}<span aria-hidden="true">.</span></h1>
      <p className="gazeta-intro">{t.intro}</p>
    </header>
    {error && <p className="gazeta-load-error" role="alert">{copy[locale].partialResults}. {copy[locale].errorText}</p>}
    <div className="gazeta-issues">
      {issues.map(issue => <article className="gazeta-edition" key={issue.id}>
        <Link className="gazeta-cover" href={localePath(locale, `/gazeta/${issue.id}`)} aria-label={`${t.read} №${issue.number}`}>
          {issue.cover?.trim()
            ? <img src={issue.cover.trim()} alt={`Creata News №${issue.number}`} width={1120} height={1752} loading="eager"/>
            : <NewspaperCoverFallback number={issue.number} archive/>}
        </Link>
        <div className="gazeta-edition-copy">
          <p className="gazeta-edition-meta"><time dateTime={issue.date}>{newspaperDate(issue.date, locale)}</time><span>{issue.pages} {t.pages}</span></p>
          <h2><Link href={localePath(locale, `/gazeta/${issue.id}`)}><IssueTitle issue={issue}/></Link></h2>
          <p className="gazeta-headline" lang={issue.language}>{issue.headline}</p>
          <p className="gazeta-edition-language">{issue.language === 'ru' ? t.language : issue.language === 'kk' ? 'Қазақша' : 'English'}</p>
          <Link className="button button-accent" href={localePath(locale, `/gazeta/${issue.id}`)}>{t.read}<ArrowUpRight size={17} aria-hidden="true"/></Link>
        </div>
      </article>)}
    </div>
  </section>
}
