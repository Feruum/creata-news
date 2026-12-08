'use client'
import {opportunityDeadline} from './opportunity-deadline'
// Actual OppCard from creata-news-v2/source-v2/src/home.jsx. Its image, type
// badge, organisation, audience, deadline, countdown and two-action markup are
// retained. API props replace CN/localStorage; saves persist in the account.
import Link from 'next/link'
import {useEffect,useState} from 'react'
import {useAuth} from '@/components/auth-context'
import { motion,useReducedMotion } from 'motion/react'
import type { Locale,Opportunity } from '@/lib/models'
import { copy,localePath,localize } from '@/lib/i18n'
import { safeExternalUrl } from '@/lib/content'
import { regionLabel } from '@/lib/topics'
import { OpportunityLink,SaveButton,type OpportunityContext } from '@/components/article-actions'
import { Countdown } from './countdown'
import { opportunityCardCopy,opportunityType } from './opportunity-copy'
import styles from './opportunity-theme.module.css'
export function OpportunityCard({opportunity:o,locale:lang,index:i=0,context='catalog',onRemoved}:{opportunity:Opportunity;locale:Locale;index?:number;context?:OpportunityContext;onRemoved?:(id:string)=>void}){
  const t=copy[lang],labels=opportunityCardCopy[lang],reduced=useReducedMotion(),url=safeExternalUrl(o.url)
  const {auth}=useAuth(),[checkedAt,setCheckedAt]=useState(()=>Date.now())
  const cutoff=Math.min(new Date(o.deadline).valueOf(),o.verifiedAt?new Date(o.verifiedAt).valueOf()+7*86400000:Infinity)
  useEffect(()=>{const tick=()=>setCheckedAt(Date.now());tick();const delay=Math.max(0,Math.min(cutoff-Date.now()+1,2147483647));const timer=window.setTimeout(tick,delay);document.addEventListener('visibilitychange',tick);return()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',tick)}},[cutoff])
  const expired=!Number.isFinite(cutoff)||cutoff<=checkedAt||Boolean(auth.capabilities?.p0ReleaseMode&&!o.verificationId),audience=localize(o.forWhom,lang)
  return <div className='prototype-opportunity-scope' data-opportunity-id={o.id}>
    <motion.article initial={{opacity:0,y:20}} whileInView={{opacity:1,y:0}} viewport={{once:true}} transition={{delay:reduced?0:i*.06}}
      className={`${styles.card} group flex flex-col overflow-hidden rounded-xl`}>
      {o.photo&&<div className='relative aspect-[16/9] overflow-hidden'><img src={o.photo} alt={localize(o.title,lang)} loading='lazy' className='h-full w-full object-cover transition duration-700 group-hover:scale-105'/>
        <span className={`${styles.photoTag} absolute left-3 top-3 rounded-full px-2.5 py-1 font-mono text-[12px]`}>{opportunityType(o.type,lang)}</span></div>}
      <div className='flex flex-1 flex-col p-4'>
        <p className={`${styles.kicker} font-mono text-[12px]`}>{o.organization}{o.country&&` · ${regionLabel(o.country,lang)}`}</p>
        <h3 className='h-title mt-1.5 text-[18px]'><Link href={localePath(lang,`/opportunities/${o.id}`)}>{localize(o.title,lang)}</Link></h3>
        {audience&&<p className={`${styles.muted} mt-1.5 text-[14px]`}>{labels.forWhom}: {audience}</p>}
        <div className='mt-auto pt-4'>
          <p className={`${styles.muted} mb-1.5 font-mono text-[12px]`}>{t.deadline}: <time dateTime={o.deadline}>{opportunityDeadline(o,lang)}</time></p>
          <Countdown iso={o.deadline} locale={lang}/>
          <div className='mt-4 flex flex-wrap gap-2'>
            {expired?<span className='prototype-expired'>{t.expired}</span>:url&&<OpportunityLink id={o.id} url={url} locale={lang} verificationId={o.verificationId} context={context} label={labels.apply} className={`${styles.primary} btn flex-1 text-[13px]`}/>}
            {(!expired||onRemoved)&&<SaveButton id={o.id} type='opportunity' locale={lang} verificationId={o.verificationId} context={context} labels={{save:labels.save,saved:onRemoved?t.removeSaved:labels.saved}} className={`${styles.secondary} btn text-[13px]`} onRemoved={onRemoved}/>}
          </div>
        </div>
      </div>
    </motion.article>
  </div>
}
