import Link from 'next/link'
import {ArrowLeft} from 'lucide-react'
import type {Locale,NewspaperPublication} from '@creata/contracts'
import {localePath} from '@/lib/i18n'
import {newspaperCopy,newspaperDate} from './catalog'
import {IssuePhotography} from './issue-photography'
import {OriginalPdfLink} from './original-pdf-link'
import './newspaper.css'
import './issue-01.css'
export function OriginalNewspaperView({issue,locale,pdfMetadataUrl}:{issue:NewspaperPublication;locale:Locale;pdfMetadataUrl?:string}){
  const t = newspaperCopy[locale]
  return <section className="gazeta-reader" aria-label={`${t.issue} №${issue.number}`}>
    <nav className="gazeta-reader-toolbar" aria-label={t.title}>
      <Link href={localePath(locale, '/gazeta')}><ArrowLeft size={16} aria-hidden="true"/>{t.back}</Link>
      <span>{newspaperDate(issue.date, locale)} · {issue.pages} {t.pages} · {t.language}</span>
      {issue.pdf&&<OriginalPdfLink key={issue.publishedRevision+':'+issue.pdf} href={issue.pdf} metadataUrl={pdfMetadataUrl} locale={locale}/>}
    </nav>
    <IssuePhotography><div dangerouslySetInnerHTML={{ __html: issue.html||'' }}/></IssuePhotography>
  </section>
}
