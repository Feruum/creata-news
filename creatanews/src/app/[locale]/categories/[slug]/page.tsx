import { notFound,redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { ArticleListing } from '@/components/listing'
import { getCategories } from '@/lib/api'
import { copy,isLocale,localePath,localize } from '@/lib/i18n'
export async function generateMetadata({params}:{params:Promise<{locale:string;slug:string}>}):Promise<Metadata>{const{locale:raw,slug}=await params;const locale=isLocale(raw)?raw:'ru',categories=await getCategories();const category=categories.data.find(item=>item.slug===slug||item.id===slug);return{title:category?localize(category.name,locale):copy[locale].topics}}
export default async function Page({params,searchParams}:{params:Promise<{locale:string;slug:string}>;searchParams:Promise<{category?:string|string[];region?:string|string[]}>}){
 const{locale:raw,slug}=await params
 const locale=isLocale(raw)?raw:'ru',categories=await getCategories()
 const category=categories.data.find(item=>item.slug===slug||item.id===slug)
 if(!category&&!categories.error)notFound()
 const{category:requested,region:rawRegion}=await searchParams
 const region=typeof rawRegion==='string'&&rawRegion?rawRegion:undefined
 // A topic is the identity of this collection, not an extra filter on the
 // old category. Form selections must change the route and its heading.
 if(typeof requested==='string'&&!categories.error){
  const query=new URLSearchParams()
  if(region)query.set('region',region)
  const suffix=query.size?'?'+query.toString():''
  if(!requested)redirect(localePath(locale,'/latest')+suffix)
  const selected=categories.data.find(item=>item.id===requested||item.slug===requested)
  if(selected)redirect(localePath(locale,'/categories/'+encodeURIComponent(selected.slug||selected.id))+suffix)
 }
 return <ArticleListing locale={locale} title={category?localize(category.name,locale):copy[locale].topics} categoryId={category?.id} region={region}/>
}
