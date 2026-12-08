'use client'
import Link from 'next/link'
import { useCallback,useEffect,useState } from 'react'
import type { Article,Category,Locale,Opportunity } from '@/lib/models'
import { copy,localePath } from '@/lib/i18n'
import { useAuth } from './auth-context'
import { ArticleCard,OpportunityCard } from './cards'
import { SaveButton } from './article-actions'
import { StateMessage } from './state-message'
import { publicArticles } from '@/lib/content'

type SavedItems={articles:Article[];opportunities:Opportunity[];unavailableOpportunities?:{id:string;status:'unavailable'}[]}
const unavailableCopy={ru:'Возможность больше не доступна',kk:'Мүмкіндік енді қолжетімсіз',en:'This opportunity is no longer available'}
const removeArticleCopy={ru:'Убрать',kk:'Өшіру',en:'Remove'}
export function Saved({locale,categories}:{locale:Locale;categories:Category[]}){
 const{auth,loading,error:authError}=useAuth(),t=copy[locale]
 if(loading)return <div className='state-message' role='status'>…</div>
 if(authError)return <StateMessage locale={locale} error/>
 if(!auth.user)return <div className='state-message'><h2>{t.savedEmpty}</h2><p>{t.loginNeeded}</p><Link href={localePath(locale,'/profile')} className='button button-accent'>{t.signIn} ↗</Link></div>
 return <SavedCollection key={auth.user.id} locale={locale} categories={categories}/>
}
function SavedCollection({locale,categories}:{locale:Locale;categories:Category[]}){
 const{request}=useAuth(),[data,setData]=useState<SavedItems|null>(null),[error,setError]=useState(false),t=copy[locale]
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError(false)
  request<SavedItems>('/account/saved',{signal:controller.signal}).then(result=>{if(!controller.signal.aborted)setData(result)}).catch(()=>{if(!controller.signal.aborted)setError(true)})
  return()=>controller.abort()
 },[request])
 const onArticleRemoved=useCallback((id:string)=>setData(previous=>previous?{...previous,articles:previous.articles.filter(item=>item.id!==id)}:previous),[])
 const onOpportunityRemoved=useCallback((id:string)=>setData(previous=>previous?{...previous,opportunities:previous.opportunities.filter(item=>item.id!==id),unavailableOpportunities:previous.unavailableOpportunities?.filter(item=>item.id!==id)}:previous),[])
 if(error)return <StateMessage locale={locale} error/>
 if(!data)return <div className='state-message' role='status'>…</div>
 const articles=publicArticles(data.articles,locale),unavailable=data.unavailableOpportunities||[]
 if(!articles.length&&!data.opportunities.length&&!unavailable.length)return <StateMessage locale={locale} title={t.savedEmpty} text={t.savedEmptyText}/>
 return <div className='listing-section'>
  {articles.length>0&&<section className='editorial-section'><div className='section-heading'><h2>{t.articles}</h2></div><div className='story-grid'>{articles.map(article=><ArticleCard key={article.id} article={article} locale={locale} categories={categories} actions={<SaveButton id={article.id} type='article' locale={locale} context='saved' labels={{save:t.saveArticle,saved:removeArticleCopy[locale]}} onRemoved={onArticleRemoved}/>}/>)}</div></section>}
  {(data.opportunities.length>0||unavailable.length>0)&&<section className='editorial-section'><div className='section-heading'><h2>{t.opportunities}</h2></div><div className='prototype-opportunity-grid'>{data.opportunities.map(item=><OpportunityCard key={item.id} opportunity={item} locale={locale} context='saved' onRemoved={onOpportunityRemoved}/>)}</div>{unavailable.map(item=><div key={item.id} className='state-message' data-testid='unavailable-saved-opportunity'><p>{unavailableCopy[locale]}</p><SaveButton id={item.id} type='opportunity' locale={locale} context='saved' onRemoved={onOpportunityRemoved}/></div>)}</section>}
 </div>
}
