import type { Article,Category,Locale } from '@/lib/models'
import { localize } from '@/lib/i18n'
import { articleReadingMinutes } from '@/lib/content'
import {validateDataset} from '@creata/graphics'
import {homeStoryArtwork} from './home-story-images'
// Shared presentation data for the editorial lead, latest list and story rail.
export function adaptArticleForHome(article:Article,locale:Locale,categories:Category[]){
  const artwork=homeStoryArtwork(article)
  return {id:article.id,slug:article.slug,title:localize(article.title,locale),lead:localize(article.lead,locale),imageUrl:artwork.url,imageAlt:localize(article.title,locale),imageCredit:artwork.credit,categoryId:article.categoryId,categoryName:localize(categories.find(category=>category.id===article.categoryId)?.name,locale),authorId:article.authorId,authorName:article.author?.name||'',publishedAt:article.publishedAt,readMinutes:articleReadingMinutes(article,locale),sourceCount:article.sources.length,layer:article.layer,region:article.region,format:article.format,canReadChart:article.format==='graphic'&&!!article.graphic&&!validateDataset(article.graphic)}
}
export type HomeStory=ReturnType<typeof adaptArticleForHome>
