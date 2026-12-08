import {getOpportunities} from '@/lib/api'
import {isLocale} from '@/lib/i18n'
import {OpportunityCatalog} from '@/features/opportunities/catalog-view'
import {DemoOpportunities} from '@/demo/catalogs'
import {demoMode} from '@/demo/config'
import {firstSearchParam} from '@/lib/content'
export default async function Page({params,searchParams}:{params:Promise<{locale:string}>;searchParams:Promise<{type?:string|string[];country?:string|string[];q?:string|string[]}>}){
 const {locale:raw}=await params,locale=isLocale(raw)?raw:'ru',query=await searchParams
 const filters={type:firstSearchParam(query.type),country:firstSearchParam(query.country),q:firstSearchParam(query.q)}
 if(demoMode)return <DemoOpportunities locale={locale} filters={filters}/>
 const result=await getOpportunities(locale)
 return <OpportunityCatalog locale={locale} filters={filters} data={result.data} error={result.error}/>
}
