'use client'

import {CalendarDays} from 'lucide-react'
import {useEffect,useId,useMemo,useState} from 'react'
import {copy,formatDate} from '@/lib/i18n'
import type {Locale,Opportunity} from '@/lib/models'
import {groupUpcomingDeadlines} from './deadline-groups'
import {OpportunityCard} from './opportunity-card'
import styles from './deadline-navigator.module.css'

const labels={
 ru:{heading:'Календарь возможностей',choose:'Выбрать дату'},
 kk:{heading:'Мүмкіндіктер күнтізбесі',choose:'Күнді таңдау'},
 en:{heading:'Opportunity calendar',choose:'Choose a date'},
}

const dayDate=(key:string)=>`${key}T12:00:00Z`
export function DeadlineNavigator({items,locale,initialNow}:{items:Opportunity[];locale:Locale;initialNow:number}){
 const t=labels[locale],heading=useId(),panel=useId()
 const [now,setNow]=useState(initialNow),[selectedKey,setSelectedKey]=useState<string>()
 const groups=useMemo(()=>groupUpcomingDeadlines(items,now),[items,now])
 const selected=groups.find(group=>group.key===selectedKey)
 const visibleItems=selected?.items??items

 useEffect(()=>{
  let timer:number
  const tick=()=>{
   window.clearTimeout(timer)
   const current=Date.now();setNow(current)
   const cutoffs=items.flatMap(item=>[Date.parse(item.deadline),item.verifiedAt?Date.parse(item.verifiedAt)+7*86400000:Infinity])
     .filter(value=>Number.isFinite(value)&&value>current)
   timer=window.setTimeout(tick,Math.min(60000,...cutoffs.map(value=>value-current+1)))
  }
  tick()
  document.addEventListener('visibilitychange',tick)
  return()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',tick)}
 },[items])

 const allLabel=copy[locale].allOpportunities
 const grid=<div className='prototype-opportunity-grid' id={panel} data-testid='deadline-panel' data-date={selected?.key??'all'}>
  {visibleItems.map(item=><OpportunityCard key={item.id} opportunity={item} locale={locale}/>)}
 </div>

 if(!groups.length)return grid
 return <section className={styles.calendar} aria-labelledby={heading} data-testid='deadline-navigator'>
  <div className={`${styles.toolbar} prototype-opportunity-scope`}>
   <h2 id={heading} className={`${styles.heading} h-title`}><CalendarDays size={20} aria-hidden='true'/>{t.heading}</h2>
   <div className={styles.dates} role='group' aria-label={t.choose} data-testid='deadline-choices'>
    <button type='button' className={`${styles.date} btn`} data-date='all' aria-pressed={!selected} aria-controls={panel} onClick={()=>setSelectedKey(undefined)}>
     {allLabel}<small>{items.length}</small>
    </button>
    {groups.map(group=><button key={group.key} type='button' className={`${styles.date} btn`} data-date={group.key} aria-pressed={selected?.key===group.key} aria-controls={panel} aria-label={`${formatDate(dayDate(group.key),locale,false,true,'UTC')} · ${group.items.length}`} onClick={()=>setSelectedKey(group.key)}>
     <time dateTime={group.key}>{formatDate(dayDate(group.key),locale,true,true,'UTC')}</time><small>{group.items.length}</small>
    </button>)}
   </div>
  </div>
  <p className='sr-only' role='status'>{selected?formatDate(dayDate(selected.key),locale,false,true,'UTC'):allLabel} · {visibleItems.length}</p>
  {grid}
 </section>
}
