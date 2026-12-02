import type {Article} from '@/lib/models'
import sources from '../../../content/home-story-image-sources.json'

// Homepage presentation only. Preserve published photos and the original media
// in article pages, collections, search and CMS records.
// Credits and original asset URLs: content/home-story-image-sources.json.
const storyImages=new Map(sources.assets.map(asset=>[asset.slug,{url:asset.file,credit:asset.credit}]))

export function homeStoryArtwork(article:Article):{url:string|undefined;credit:string|undefined}{
 const original=article.media?.url
 const mapPlaceholder=!!original&&/\/maps\/[^/?]+\.svg(?:\?|$)/i.test(original)
 const published={url:original,credit:original?article.media?.credit:undefined}
 if(original&&!mapPlaceholder)return published
 return storyImages.get(article.slug)??published
}
export function homeStoryImage(article:Article):string|undefined{return homeStoryArtwork(article).url}
