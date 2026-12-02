import type {Metadata} from 'next'
import {publishedAlternates,translatedOpportunityLocales} from '@/lib/public-seo'
import {siteOrigin} from '@/lib/api'
import { notFound } from 'next/navigation'
import { serverApi,PublicApiError } from '@/lib/api'
import { copy,formatDate,isLocale,localize } from '@/lib/i18n'
import type { Opportunity } from '@/lib/models'
import { StateMessage } from '@/components/state-message'
import { regionLabel } from '@/lib/topics'
import { OpportunityCard } from '@/features/opportunities/opportunity-card'
import { opportunityType } from '@/features/opportunities/opportunity-copy'
import {OpportunityDetail} from '@/features/opportunities/detail-view'
import {demoMode} from '@/demo/config'
import {DemoOpportunityReader} from '@/demo/catalogs'
export async function generateMetadata({params}:{params:Promise<{locale:string;id:string}>}):Promise<Metadata>{
 const {locale,id}=await params
 if(!isLocale(locale)||demoMode)return {robots:{index:false,follow:false}}
 try{
  const item=await serverApi<Opportunity>(`/public/opportunities/${encodeURIComponent(id)}`)
  const available=translatedOpportunityLocales(item)
  if(!available.includes(locale))return {robots:{index:false,follow:false}}
  return {title:item.title[locale],description:item.description[locale],alternates:publishedAlternates(siteOrigin(),`/opportunities/${encodeURIComponent(id)}`,locale,available)}
 }catch{return {robots:{index:false,follow:false}}}
}
export default async function Page({params}:{params:Promise<{locale:string;id:string}>}){
  const{locale:raw,id}=await params,locale=isLocale(raw)?raw:'ru',t=copy[locale]
  if(demoMode)return <DemoOpportunityReader locale={locale} id={id}/>
  let item:Opportunity
  try{item=await serverApi<Opportunity>(`/public/opportunities/${encodeURIComponent(id)}`)}
  catch(error){if(error instanceof PublicApiError&&error.status===404)notFound();return <StateMessage locale={locale} error/>}
  if(item.status!=='approved')notFound()
  return <OpportunityDetail locale={locale} item={item}/>
}
