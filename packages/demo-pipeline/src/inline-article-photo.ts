import { HTML_ARTICLE_MARKER, INLINE_ARTICLE_PHOTO_PREFIX, parseInlineArticlePhoto, type Article, type MediaAsset } from '@creata/contracts'
import { fail, type Context } from './model'

function photoLines(article:Pick<Article,'body'>) {
 return Object.values(article.body??{}).flatMap(body=>typeof body==='string'&&!body.startsWith(HTML_ARTICLE_MARKER)&&body.includes(INLINE_ARTICLE_PHOTO_PREFIX)
  ?body.split(/\r?\n/).filter(line=>line.startsWith(INLINE_ARTICLE_PHOTO_PREFIX)):[])
}

export function articleReferencesInlinePhoto(article:Article,asset:MediaAsset) {
 return photoLines(article).some(line=>parseInlineArticlePhoto(line)?.assetId===asset.id)
}

export function validateInlineArticlePhotos(c:Context,article:Article,previousBody?:Article['body']) {
 const prior=new Set(previousBody?photoLines({body:previousBody}):[])
 for(const line of photoLines(article)){
  const photo=parseInlineArticlePhoto(line)
  const asset=photo&&c.state.media.find(item=>item.id===photo.assetId)
  if(!photo||!asset||asset.needsRightsReview||asset.url!==photo.url||
    (!prior.has(line)&&((asset.caption??'')!==photo.caption||asset.credit!==photo.credit||asset.rights!==photo.rights))||
    !(asset.mime?asset.mime.startsWith('image/'):/\.(?:jpe?g|png|webp|gif|svg|avif)(?:[?#]|$)/i.test(asset.url)||asset.url.startsWith('data:image/')))
   fail(400,'Выберите фотографию с проверенными правами из медиатеки')
 }
}
