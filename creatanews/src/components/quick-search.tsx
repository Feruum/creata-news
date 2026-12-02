'use client'

import {ArrowUpRight,Search,X} from 'lucide-react'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {useCallback,useEffect,useId,useRef,useState} from 'react'
import {copy,localePath,localize} from '@/lib/i18n'
import type {Article,Locale} from '@/lib/models'
import {publicArticles} from '@/lib/content'
import {regionalCopy} from '@/features/news/regional-copy'
import {newspaperCopy} from '@/features/newspaper/catalog'
import {quickSearchResults,type QuickSearchItem} from './quick-search-results'
import styles from './quick-search.module.css'

const labels={
 ru:{name:'Быстрый поиск',placeholder:'Куда хотите перейти?',section:'Раздел',article:'Популярная история',shortcuts:'Быстрые переходы',results:'Совпадения среди быстрых переходов',none:'Нет совпадений в быстрых переходах.',all:'Искать по всему сайту',esc:'Закрыть'},
 kk:{name:'Жылдам іздеу',placeholder:'Қайда өтуді қалайсыз?',section:'Бөлім',article:'Танымал оқиға',shortcuts:'Жылдам өту',results:'Жылдам өтудегі сәйкестіктер',none:'Жылдам өтуде сәйкестік жоқ.',all:'Бүкіл сайттан іздеу',esc:'Жабу'},
 en:{name:'Quick search',placeholder:'Where would you like to go?',section:'Section',article:'Popular story',shortcuts:'Quick links',results:'Matches in quick links',none:'No matching quick links.',all:'Search the entire site',esc:'Close'},
}

export function QuickSearch({locale,articles,showTrigger=true}:{locale:Locale;articles:Article[];showTrigger?:boolean}){
 const router=useRouter(),t=labels[locale],text=copy[locale],id=useId(),titleId=useId(),node=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),overflow=useRef<string|undefined>(undefined),[query,setQuery]=useState('')
 const entries:QuickSearchItem[]=[
  {title:text.latest,href:localePath(locale,'/latest'),detail:t.section},
  {title:regionalCopy[locale].title,href:localePath(locale,'/regions'),detail:regionalCopy[locale].eyebrow},
  {title:text.opportunities,href:localePath(locale,'/opportunities'),detail:t.section},
  {title:newspaperCopy[locale].title,href:localePath(locale,'/gazeta'),detail:t.section},
  {title:text.saved,href:localePath(locale,'/saved'),detail:t.section},
  ...publicArticles(articles,locale).slice(0,6).map(article=>({title:localize(article.title,locale),href:localePath(locale,`/articles/${article.slug}`),detail:t.article})),
 ]
 const results=quickSearchResults(entries,query)
 const restore=useCallback(()=>{if(overflow.current!==undefined){document.body.style.overflow=overflow.current;overflow.current=undefined}},[])
 const close=useCallback(()=>{node.current?.close();restore();setQuery('')},[restore])
 const open=useCallback(()=>{
  if(!node.current||node.current.open||document.querySelector('dialog[open]'))return
  setQuery('')
  node.current.showModal()
  overflow.current=document.body.style.overflow;document.body.style.overflow='hidden'
  input.current?.focus()
 },[])
 useEffect(()=>{
  const keyboard=(event:KeyboardEvent)=>{
   if(!event.repeat&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='k'){
    if(node.current?.open){event.preventDefault();close();return}
    if(document.querySelector('dialog[open]')||event.target instanceof HTMLElement&&event.target.closest('input,textarea,select,[contenteditable=true]'))return
    event.preventDefault();open()
   }
  }
  window.addEventListener('keydown',keyboard);window.addEventListener('popstate',close)
  return()=>{window.removeEventListener('keydown',keyboard);window.removeEventListener('popstate',close);restore()}
 },[open,close,restore])
 return <>
  {showTrigger&&<button type='button' className={styles.trigger} aria-label={t.name} aria-haspopup='dialog' aria-controls={id} aria-keyshortcuts='Control+K Meta+K' onClick={open}><Search size={17} aria-hidden='true'/><kbd>Ctrl K</kbd></button>}
  <dialog ref={node} id={id} className={styles.dialog} aria-labelledby={titleId} onClose={()=>{restore();setQuery('')}} onClick={event=>{if(event.target===event.currentTarget)close()}}>
   <div className={styles.panel}>
    <div className={styles.top}><h2 id={titleId}>{t.name}</h2><button type='button' className={styles.close} aria-label={text.close} onClick={close}><kbd>Esc</kbd><X size={16} aria-hidden='true'/></button></div>
    <form className={styles.form} action={localePath(locale,'/search')} onSubmit={event=>{event.preventDefault();const href=localePath(locale,'/search')+(query.trim()?`?q=${encodeURIComponent(query.trim())}`:'');close();router.push(href)}}>
     <Search size={21} aria-hidden='true'/>
     <label htmlFor={`${id}-query`} className='sr-only'>{text.search}</label>
     <input id={`${id}-query`} ref={input} name='q' autoComplete='off' maxLength={200} value={query} placeholder={t.placeholder} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='ArrowDown'){const first=node.current?.querySelector<HTMLAnchorElement>('[data-quick-search-result]');if(first){event.preventDefault();first.focus()}}}}/>
     <button type='submit' aria-label={t.all}><ArrowUpRight size={21} aria-hidden='true'/></button>
    </form>
    <div className={styles.results}><h3>{query.trim()?t.results:t.shortcuts}</h3>{results.length?<ul>{results.map((item,index)=><li key={item.href}><Link data-quick-search-result href={item.href} onNavigate={close} onKeyDown={event=>{
     if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return
     const links=Array.from(node.current?.querySelectorAll<HTMLAnchorElement>('[data-quick-search-result]')||[])
     const target=links[index+(event.key==='ArrowDown'?1:-1)]
     if(target||event.key==='ArrowUp'&&index===0){event.preventDefault();(target||input.current)?.focus()}
    }}><span><strong>{item.title}</strong><small>{item.detail}</small></span><ArrowUpRight size={16} aria-hidden='true'/></Link></li>)}</ul>:<p role='status'>{t.none}</p>}</div>
    <Link className={styles.all} href={localePath(locale,'/search')+(query.trim()?`?q=${encodeURIComponent(query.trim())}`:'')} onNavigate={close}><Search size={16} aria-hidden='true'/>{t.all}<ArrowUpRight size={15} aria-hidden='true'/></Link>
   </div>
  </dialog>
 </>
}
