import type {Article} from '@/lib/models'
import {articlePublicPath,translatedArticleLocales} from '@/lib/public-seo'
const xml=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]!))
function entries(articles:Article[],origin:string,at:number){
 return articles.filter(article=>article.publishedAt&&new Date(article.publishedAt).valueOf()>=at-48*3600000&&new Date(article.publishedAt).valueOf()<=at)
 .sort((a,b)=>new Date(b.publishedAt!).valueOf()-new Date(a.publishedAt!).valueOf()||a.id.localeCompare(b.id))
 .flatMap(article=>translatedArticleLocales(article).map(locale=>'<url><loc>'+xml(origin+'/'+locale+articlePublicPath(article))+'</loc><news:news><news:publication><news:name>Creata News</news:name><news:language>'+locale+'</news:language></news:publication><news:publication_date>'+xml(article.publishedAt!)+'</news:publication_date><news:title>'+xml(article.title[locale]||'')+'</news:title></news:news></url>')).slice(0,1000)
}
export function newsSitemapXML(articles:Article[],origin:string,at=Date.now()){
 return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">'+entries(articles,origin,at).join('')+'</urlset>'
}
