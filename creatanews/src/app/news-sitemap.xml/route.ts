import {newsSitemapXML} from './xml'
import {articlesForSitemap,siteOrigin} from '@/lib/api'
import {demoMode} from '@/demo/config'
export const dynamic='force-dynamic'
export async function GET(){
 try{return new Response(newsSitemapXML(demoMode?[]:await articlesForSitemap(),siteOrigin()),{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'no-store'}})}
 catch{return new Response('News sitemap temporarily unavailable',{status:503})}
}
