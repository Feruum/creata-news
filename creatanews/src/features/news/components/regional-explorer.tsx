'use client'

import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useMemo } from 'react'
import { StateMessage } from '@/components/state-message'
import { useDemoArticles } from '@/demo/use-pipeline'
import { publicArticles } from '@/lib/content'
import { localePath } from '@/lib/i18n'
import type { Article, Category, Locale } from '@/lib/models'
import { adaptArticleForHome } from '../home-adapter'
import { regionalCopy } from '../regional-copy'
import { NewsGlobe } from './news-globe'
import styles from './news-globe.module.css'

type Props = {
  locale: Locale
  articles: Article[]
  categories: Category[]
  error: boolean
  initialRegion?: string
}

export function RegionalExplorer({locale, articles, categories, error, initialRegion}: Props) {
  const loaded = useDemoArticles(articles)
  const stories = useMemo(() => publicArticles(loaded, locale)
    .sort((a,b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''))
    .map(article => adaptArticleForHome(article, locale, categories)), [loaded, locale, categories])
  const text = regionalCopy[locale]

  return <div className={styles.page} data-testid='regions-explorer'>
    <header className={styles.pageHeader}>
      <div>
        <p>{text.eyebrow}</p>
        <h1>{text.title}</h1>
      </div>
      <Link href={localePath(locale)}><ArrowLeft size={16} aria-hidden='true'/>{text.back}</Link>
    </header>
    {error || stories.length === 0
      ? <StateMessage locale={locale} error={error}/>
      : <NewsGlobe stories={stories} locale={locale} initialRegion={initialRegion}/>}
  </div>
}
