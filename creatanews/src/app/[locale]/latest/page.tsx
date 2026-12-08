import type { Metadata } from 'next'
import { Latest } from '@/components/latest'
import { copy,isLocale } from '@/lib/i18n'
import { firstSearchParam } from '@/lib/content'

export async function generateMetadata({params}:{params:Promise<{locale:string}>}):Promise<Metadata>{const{locale:raw}=await params;const locale=isLocale(raw)?raw:'ru';return{title:copy[locale].latest,alternates:{canonical:`/${locale}/latest`,languages:{ru:'/ru/latest',kk:'/kk/latest',en:'/en/latest'}}}}
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<{section?:string|string[];category?:string|string[];region?:string|string[]}>}){
 const {locale:raw}=await params,{section,category,region}=await searchParams
 return <Latest locale={isLocale(raw)?raw:'ru'} section={firstSearchParam(section)} category={firstSearchParam(category)} region={firstSearchParam(region)}/>
}
