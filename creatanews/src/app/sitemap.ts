import type { MetadataRoute } from 'next'
import { articlesForSitemap, getAuthors, getCategories, getOpportunities, siteOrigin } from '@/lib/api'
import { locales } from '@/lib/i18n'
import {articlePublicPath,publishedAlternates,translatedArticleLocales,translatedOpportunityLocales} from '@/lib/public-seo'
import {demoMode} from '@/demo/config'
import { getNewspaperArchive } from '@/features/newspaper/public-api'
import { launchSitemap } from '@/features/launches/sitemap'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if(demoMode)return []
  const origin = siteOrigin()
  const [newspaperArchive, categories, authors,articles] = await Promise.all([
    getNewspaperArchive(), getCategories(), getAuthors(),articlesForSitemap(),
  ])
  const result: MetadataRoute.Sitemap = []

  for (const locale of locales) {
    for (const page of ['', '/charts', '/latest', '/regions', '/ecosystem', '/opportunities', '/authors', '/about']) {
      result.push({ url: `${origin}/${locale}${page}`, changeFrequency: page === '' ? 'daily' : 'weekly' })
    }
    for (const category of categories.data) {
      result.push({ url: `${origin}/${locale}/categories/${category.slug || category.id}` })
    }
    for (const author of authors.data) {
      result.push({ url: `${origin}/${locale}/authors/${author.id}` })
    }

    const opportunities=await getOpportunities(locale)
    for (const article of articles) {
      const available=translatedArticleLocales(article)
      if(!available.includes(locale))continue
      const path=articlePublicPath(article)
      result.push({url:`${origin}/${locale}${path}`,lastModified:article.updatedAt,alternates:{languages:publishedAlternates(origin,path,locale,available).languages}})
    }
    for (const opportunity of opportunities.data) {
      const available=translatedOpportunityLocales(opportunity)
      if(!available.includes(locale))continue
      const path=`/opportunities/${encodeURIComponent(opportunity.id)}`
      result.push({url:`${origin}/${locale}${path}`,alternates:{languages:publishedAlternates(origin,path,locale,available).languages}})
    }
  }

  return result.concat(await launchSitemap(origin), locales.flatMap(locale => [
    { url: `${origin}/${locale}/gazeta`, changeFrequency: 'monthly' as const },
    ...newspaperArchive.data.map(issue => ({
      url: `${origin}/${locale}/gazeta/${issue.id}`,
      changeFrequency: 'never' as const,
    })),
  ]))
}
