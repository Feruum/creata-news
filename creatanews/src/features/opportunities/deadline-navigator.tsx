'use client'

import {ArrowUpRight,CalendarDays} from 'lucide-react'
import Link from 'next/link'
import {useEffect,useId,useMemo,useState} from 'react'
import {formatDate,localePath,localize} from '@/lib/i18n'
import type {Locale,Opportunity} from '@/lib/models'
import {groupUpcomingDeadlines} from './deadline-groups'
import {opportunityDeadline} from './opportunity-deadline'
import {opportunityType} from './opportunity-copy'
import styles from './deadline-navigator.module.css'

const labels={
 ru:{eyebrow:'Календарь возможностей',heading:'Не пропустите дедлайн',intro:'Выберите дату, чтобы посмотреть, какие заявки закрываются в этот день.',choose:'Выбрать дату',dates:'Дат',items:'Возможностей',local:'Дата закрытия заявок'},
 kk:{eyebrow:'Мүмкіндіктер күнтізбесі',heading:'Өтінім мерзімін өткізіп алмаңыз',intro:'Сол күні қандай өтінімдер жабылатынын көру үшін күнді таңдаңыз.',choose:'Күнді таңдау',dates:'Күн',items:'Мүмкіндік',local:'Өтінімдердің жабылу күні'},
 en:{eyebrow:'Opportunity calendar',heading:'Don’t miss a deadline',intro:'Choose a date to see which applications close that day.',choose:'Choose a date',dates:'Dates',items:'Opportunities',local:'Application closing date'},
}

const dayDate=(key:string)=>`${key}T12:00:00Z`
export function DeadlineNavigator({items,locale,initialNow}:{items:Opportunity[];locale:Locale;initialNow:number}){
 const t=labels[locale],heading=useId(),panel=useId()
 const [now,setNow]=useState(initialNow),[selectedKey,setSelectedKey]=useState<string>()
 const groups=useMemo(()=>groupUpcomingDeadlines(items,now),[items,now])
 const selected=groups.find(group=>group.key===selectedKey)||groups[0]
 const total=groups.reduce((count,group)=>count+group.items.length,0)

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

 if(!selected)return null
 return <section className={styles.calendar} aria-labelledby={heading} data-testid='deadline-navigator' data-single={groups.length===1||undefined}>
  <div className={styles.top}>
   <div><p className={styles.eyebrow}><CalendarDays size={15} aria-hidden='true'/>{t.eyebrow}</p><h2 id={heading}>{t.heading}</h2><p className={styles.intro}>{t.intro}</p></div>
   <div className={styles.stats}><div><strong>{String(groups.length).padStart(2,'0')}</strong><span>{t.dates}</span></div><div><strong>{String(total).padStart(2,'0')}</strong><span>{t.items}</span></div></div>
  </div>
  <div className={styles.dates} role='group' aria-label={t.choose} data-testid='deadline-choices'>
   {groups.map(group=><button key={group.key} type='button' data-date={group.key} aria-pressed={selected.key===group.key} aria-controls={panel} aria-label={`${formatDate(dayDate(group.key),locale,false,true,'UTC')} · ${group.items.length}`} onClick={()=>setSelectedKey(group.key)}>
    <span className={styles.dot} aria-hidden='true'/><span className={styles.month}>{formatDate(dayDate(group.key),locale,true,true,'UTC').replace(/^\d+ /,'')}</span>
    <strong>{Number(group.key.slice(-2))}</strong><small>{group.items.length} <span aria-hidden='true'>·</span> {t.items}</small>
   </button>)}
  </div>
  <div className={styles.details} id={panel} data-testid='deadline-panel' data-date={selected.key}>
   <div className={styles.detailHeading}><span className={styles.eyebrow}>{t.local}</span><h3 aria-live='polite'>{formatDate(dayDate(selected.key),locale,false,true,'UTC')}</h3></div>
   <ul>{selected.items.map(item=><li key={item.id}><Link href={localePath(locale,`/opportunities/${item.id}`)}><span><strong>{localize(item.title,locale)}</strong><span>{opportunityType(item.type,locale)} · {item.organization}</span></span><span className={styles.deadline}>{opportunityDeadline(item,locale)}<ArrowUpRight size={17} aria-hidden='true'/></span></Link></li>)}</ul>
  </div>
 </section>
}
