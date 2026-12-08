import type {Metadata} from 'next'
import type {Article,Locale,Opportunity} from './models'
import {locales} from './i18n'
import {siteOrigin} from './api'
import {demoMode} from '@/demo/config'
import {articlePlainText} from '@creata/contracts'

export function translatedArticleLocales(article:Pick<Article,'status'|'title'|'body'|'lead'|'format'|'graphic'>):Locale[]{
 if(article.status!=='published')return []
 return locales.filter(lang=>Boolean(article.title?.[lang]?.trim()&&(article.format==='graphic'?(article.body?.[lang]?.trim()||article.lead?.[lang]?.trim())&&article.graphic?.methodology?.[lang]?.trim():article.body?.[lang]?.trim())))
}
export function translatedOpportunityLocales(item:Pick<Opportunity,'status'|'title'|'description'|'deadline'|'verifiedAt'|'verificationId'>,at=Date.now()):Locale[]{
 if(item.status!=='approved'||!(new Date(item.deadline).valueOf()>at)||!item.verificationId||!item.verifiedAt||!(new Date(item.verifiedAt).valueOf()+7*86400000>at))return []
 return locales.filter(lang=>Boolean(item.title?.[lang]?.trim()&&item.description?.[lang]?.trim()))
}
export function publishedAlternates(origin:string,path:string,requestedLocale:Locale,availableLocales:Locale[]){
 const url=(lang:Locale)=>origin+'/'+lang+path
 return {canonical:url(requestedLocale),languages:Object.fromEntries(availableLocales.map(lang=>[lang,url(lang)]))}
}
export function articlePublicPath(article:Pick<Article,'format'|'slug'>){return `/${article.format==='graphic'?'charts':'articles'}/${encodeURIComponent(article.slug)}`}
function socialImage(article:Article,origin:string){
 try{if(article.media?.url){const url=new URL(article.media.url,origin);if(url.protocol==='http:'||url.protocol==='https:')return url.toString()}}catch{/* old invalid media record */}
 return origin+'/opengraph-image'
}
export function publishedArticleMetadata(article:Article,locale:Locale):Metadata{
 const available=translatedArticleLocales(article),origin=siteOrigin(),path=articlePublicPath(article),title=article.title[locale],description=article.lead?.[locale]||articlePlainText(article.body?.[locale]||'').slice(0,200)
 if(demoMode||!available.includes(locale))return {robots:{index:false,follow:false}}
 return {title,description,alternates:publishedAlternates(origin,path,locale,available),openGraph:{type:'article',title,description,publishedTime:article.publishedAt,url:origin+'/'+locale+path,images:[socialImage(article,origin)]}}
}
export function newsArticleStructuredData(article:Article,locale:Locale){
 const origin=siteOrigin(),url=origin+'/'+locale+articlePublicPath(article)
 return JSON.stringify({'@context':'https://schema.org','@type':'NewsArticle',headline:article.title[locale],description:article.lead?.[locale]||undefined,datePublished:article.publishedAt,dateModified:article.updatedAt,mainEntityOfPage:url,url,...(article.author?.name?{author:{'@type':'Person',name:article.author.name}}:{}),publisher:{'@type':'Organization',name:'Creata News',url:origin},image:socialImage(article,origin)}).replace(/</g,'\\u003c')
}
