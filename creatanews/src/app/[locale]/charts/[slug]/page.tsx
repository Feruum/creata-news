import type {Metadata} from 'next'
import {notFound,permanentRedirect} from 'next/navigation'
import {GraphicStory} from '@/features/charts/story'
import {PublicApiError,serverApi} from '@/lib/api'
import {isLocale,localize} from '@/lib/i18n'
import {StateMessage} from '@/components/state-message'
import {validateDataset} from '@creata/graphics'
import type {Article} from '@creata/contracts'
import {publishedArticleMetadata,translatedArticleLocales,articlePublicPath,newsArticleStructuredData} from '@/lib/public-seo'
import {demoMode} from '@/demo/config'
import {DemoChartReader} from '@/demo/catalogs'
const get=(slug:string)=>serverApi<Article>(`/public/articles/${encodeURIComponent(slug)}`)
export async function generateMetadata({params}:{params:Promise<{locale:string;slug:string}>}):Promise<Metadata>{const{locale,slug}=await params,l=isLocale(locale)?locale:'ru';try{return publishedArticleMetadata(await get(slug),l)}catch{return{robots:{index:false,follow:false}}}}
export default async function Page({params}:{params:Promise<{locale:string;slug:string}>}){const{locale,slug}=await params,l=isLocale(locale)?locale:'ru';if(demoMode)return <DemoChartReader locale={l} slug={slug}/>;let a:Article;try{a=await get(slug)}catch(e){if(e instanceof PublicApiError&&e.status===404)notFound();return <StateMessage locale={l} error/>}if(!translatedArticleLocales(a).includes(l))notFound();if(a.slug!==slug||a.format!=='graphic')permanentRedirect('/'+l+articlePublicPath(a));if(!a.graphic||validateDataset(a.graphic))notFound();return <><script type='application/ld+json' dangerouslySetInnerHTML={{__html:newsArticleStructuredData(a,l)}}/><GraphicStory article={a} locale={l}/></>}
