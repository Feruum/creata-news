import type { Metadata } from 'next'
import { getArticleCards, getCategories } from '@/lib/api'
import { isLocale, localePath, locales } from '@/lib/i18n'
import { RegionalExplorer } from '@/features/news/components/regional-explorer'
import { regionalCopy } from '@/features/news/regional-copy'

type PageProps = {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ region?: string | string[] }>
}

export async function generateMetadata({params}: Pick<PageProps, 'params'>): Promise<Metadata> {
  const {locale: raw} = await params
  const locale = isLocale(raw) ? raw : 'ru'
  return {
    title: regionalCopy[locale].title,
    alternates: {
      canonical: localePath(locale, '/regions'),
      languages: Object.fromEntries(locales.map(language => [language, localePath(language, '/regions')])),
    },
  }
}

export default async function Page({params, searchParams}: PageProps) {
  const {locale: raw} = await params
  const locale = isLocale(raw) ? raw : 'ru'
  const [{region}, articles, categories] = await Promise.all([
    searchParams, getArticleCards(locale), getCategories(),
  ])
  return <RegionalExplorer
    locale={locale}
    articles={articles.data}
    categories={categories.data}
    error={articles.error}
    initialRegion={typeof region === 'string' ? region : undefined}
  />
}
