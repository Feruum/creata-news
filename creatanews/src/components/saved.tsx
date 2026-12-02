'use client'
import Link from 'next/link'
import { useEffect,useState } from 'react'
import type { Article,Category,Locale,Opportunity } from '@/lib/models'
import { copy,localePath } from '@/lib/i18n'
import { useAuth } from './auth-context'
import { ArticleCard,OpportunityCard } from './cards'
import { StateMessage } from './state-message'
import { publicArticles } from '@/lib/content'

type SavedItems={articles:Article[];opportunities:Opportunity[];unavailableOpportunities?:{id:string;status:'unavailable'}[]}
const unavailableCopy={ru:'Возможность больше не доступна',kk:'Мүмкіндік енді қолжетімсіз',en:'This opportunity is no longer available'}
export function Saved({locale,categories}:{locale:Locale;categories:Category[]}){
 const{auth,loading,error:authError,request}=useAuth(),[data,setData]=useState<SavedItems|null>(null),[error,setError]=useState(false),[removing,setRemoving]=useState<string|null>(null),[removeError,setRemoveError]=useState(false),t=copy[locale]
 useEffect(()=>{setData(null);setError(false);if(!auth.user)return;let active=true;request<SavedItems>('/account/saved').then(result=>{if(active)setData(result)}).catch(()=>{if(active)setError(true)});return()=>{active=false}},[auth.user,request])
 async function remove(id:string){setRemoving(id);setRemoveError(false);try{await request(`/account/saved/opportunity/${encodeURIComponent(id)}`,{method:'DELETE'});setData(previous=>previous?{...previous,unavailableOpportunities:previous.unavailableOpportunities?.filter(item=>item.id!==id)}:previous)}catch{setRemoveError(true)}finally{setRemoving(null)}}
 if(loading)return <div className='state-message' role='status'>…</div>
 if(authError||error)return <StateMessage locale={locale} error/>
 if(!auth.user)return <div className='state-message'><h2>{t.savedEmpty}</h2><p>{t.loginNeeded}</p><Link href={localePath(locale,'/profile')} className='button button-accent'>{t.signIn} ↗</Link></div>
 if(!data)return <div className='state-message' role='status'>…</div>
 const articles=publicArticles(data.articles,locale),unavailable=data.unavailableOpportunities||[]
 if(!articles.length&&!data.opportunities.length&&!unavailable.length)return <StateMessage locale={locale} title={t.savedEmpty} text={t.savedEmptyText}/>
 return <div className='listing-section'>
  {articles.length>0&&<section className='editorial-section'><div className='section-heading'><h2>{t.articles}</h2></div><div className='story-grid'>{articles.map(article=><ArticleCard key={article.id} article={article} locale={locale} categories={categories}/>)}</div></section>}
  {(data.opportunities.length>0||unavailable.length>0)&&<section className='editorial-section'><div className='section-heading'><h2>{t.opportunities}</h2></div><div className='prototype-opportunity-grid'>{data.opportunities.map(item=><OpportunityCard key={item.id} opportunity={item} locale={locale} context='saved'/>)}</div>{unavailable.map(item=><div key={item.id} className='state-message' data-testid='unavailable-saved-opportunity'><p>{unavailableCopy[locale]}</p><button className='button button-outline' type='button' disabled={removing!==null} onClick={()=>void remove(item.id)}>{t.removeSaved}</button></div>)}{removeError&&<p role='status'>{t.operationFailed}</p>}</section>}
 </div>
}
