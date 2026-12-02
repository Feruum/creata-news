'use client'
import Link from 'next/link'
import { Bookmark, Check, Link as LinkIcon } from 'lucide-react'
import { useEffect,useState,useRef } from 'react'
import type { Article,Locale,Opportunity } from '@/lib/models'
import { copy,localePath } from '@/lib/i18n'
import { useAuth } from './auth-context'
import { completeViewEvent,prepareViewEvent,viewEventKey } from '@/lib/view-events'
export type OpportunityContext='catalog'|'related'|'saved'
export function SaveButton({id,type,locale,className='button button-outline',labels,verificationId,context='catalog'}: {id:string;type:'article'|'opportunity';locale:Locale;className?:string;labels?:{save:string;saved:string};verificationId?:string;context?:OpportunityContext}) {
  const {auth,loading,request}=useAuth(), [saved,setSaved]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),t=copy[locale]
  const pendingEvent=useRef<string|undefined>(undefined)
  useEffect(()=>{pendingEvent.current=undefined},[id,verificationId,auth.user?.id])
  useEffect(()=>{if(!auth.user){setSaved(false);return}let active=true;request<{articles:Article[];opportunities:Opportunity[]}>('/account/saved').then(result=>{if(active)setSaved((type==='article'?result.articles:result.opportunities).some(item=>item.id===id))}).catch(()=>{});return()=>{active=false}},[auth.user,id,type,request])
  async function toggle(){setBusy(true);setMessage('');try{
    const confirmed=type==='opportunity'&&!saved&&Boolean(verificationId)
    if(type==='opportunity'&&!saved&&auth.capabilities?.p0ReleaseMode&&!verificationId)throw Error('Verification unavailable')
    if(confirmed&&!pendingEvent.current)pendingEvent.current=crypto.randomUUID()
    await request(`/account/saved/${type}/${encodeURIComponent(id)}`,{method:saved?'DELETE':'POST',...(confirmed?{body:JSON.stringify({eventId:pendingEvent.current,verificationId,locale,context})}:{})});pendingEvent.current=undefined;setSaved(!saved)
  }catch{setMessage(t.operationFailed)}finally{setBusy(false)}}
  if(!loading&&!auth.user)return <Link href={localePath(locale,`/profile?returnTo=${encodeURIComponent(windowSafePath(locale))}`)} className={className}><Bookmark size={15}/>{labels?.save||t.saveArticle}</Link>
  return <><button className={className} disabled={loading||busy} onClick={toggle} aria-pressed={saved} aria-label={saved?t.removeSaved:t.saveArticle}>{saved?<Check size={15}/>:<Bookmark size={15}/>} {saved?labels?.saved||t.removeSaved:labels?.save||t.saveArticle}</button>{message&&<span className='inline-message error' role='alert'>{message}</span>}</>
}
function windowSafePath(locale:Locale){return typeof window==='undefined'?`/${locale}`:window.location.pathname}
export function ShareButton({locale}: {locale:Locale}) {const[copied,setCopied]=useState(false),[error,setError]=useState(false),t=copy[locale];return <><button className='button button-outline' onClick={async()=>{try{await navigator.clipboard.writeText(window.location.href);setCopied(true);setError(false)}catch{setError(true)}}}>{copied?<Check size={15}/>:<LinkIcon size={15}/>} {copied?t.copied:t.copyLink}</button>{error&&<span className='inline-message error' role='alert'>{t.operationFailed}</span>}</>}
export function ViewEvent({id,revision,locale,targetKind}:{id:string;revision:number;locale:Locale;targetKind:'article'|'graphic'}) {
 const {auth,loading,error,demo}=useAuth(),actor=auth.user?.id||'anonymous'
 useEffect(()=>{
  if(loading||error||demo||!Number.isInteger(revision)||revision<=0)return
  let storage:Storage|null=null;try{storage=window.sessionStorage}catch{}
  function activate(){
   if(document.visibilityState!=='visible')return
   const key=viewEventKey({id,revision,locale,targetKind,actor}),identity=prepareViewEvent(storage,key)
   if(identity.delivered)return
   void fetch('/api/creata/v1/public/events',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify({schemaVersion:2,type:'view',targetId:id,targetKind,targetVersion:String(revision),eventId:identity.eventId,locale,context:'public_detail'})}).then(response=>{if(response.ok)completeViewEvent(storage,key,identity.eventId)}).catch(()=>{})
  }
  activate();document.addEventListener('visibilitychange',activate);return()=>document.removeEventListener('visibilitychange',activate)
 },[id,revision,locale,targetKind,actor,loading,error,demo]);return null
}
export function OpportunityLink({id,url,locale,className='button button-accent',label,verificationId,context='catalog'}: {id:string;url:string;locale:Locale;className?:string;label?:string;verificationId?:string;context?:OpportunityContext}){
 const {auth,loading,request}=useAuth(),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false),event=useRef<string|undefined>(undefined)
 useEffect(()=>{event.current=undefined;setFailed(false)},[id,verificationId,auth.user?.id])
 if(!verificationId&&!auth.capabilities?.p0ReleaseMode)return <a href={url} target='_blank' rel='noopener noreferrer' className={className} onClick={()=>{void fetch('/api/creata/v1/public/events',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify({type:'opportunity_click',targetId:id,eventId:crypto.randomUUID()})}).catch(()=>{})}}>{label||copy[locale].apply}{!label&&' ↗'}</a>
 async function open(){if(!verificationId)return;setBusy(true);setFailed(false);event.current||=crypto.randomUUID();try{const result=await request<{url:string}>(`/public/opportunities/${encodeURIComponent(id)}/outbound`,{method:'POST',body:JSON.stringify({eventId:event.current,verificationId,locale,context})});const target=new URL(result.url);if(!['http:','https:'].includes(target.protocol)||target.username||target.password)throw Error('Invalid destination');window.location.assign(target.href)}catch{setFailed(true)}finally{setBusy(false)}}
 return <><button className={className} type='button' disabled={loading||busy||!verificationId} onClick={open}>{label||copy[locale].apply}{!label&&' ↗'}</button>{failed&&<span role='status'>{copy[locale].operationFailed}</span>}</>
}
