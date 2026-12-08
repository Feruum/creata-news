'use client'
import Link from 'next/link'
import { Bookmark, Check, Link as LinkIcon } from 'lucide-react'
import { useEffect,useState,useRef } from 'react'
import type { createApi } from '@creata/contracts'
import type { Article,Locale,Opportunity } from '@/lib/models'
import { copy,localePath } from '@/lib/i18n'
import { useAuth } from './auth-context'
import { completeViewEvent,prepareViewEvent,viewEventKey } from '@/lib/view-events'
export type OpportunityContext='catalog'|'related'|'saved'
type SaveButtonProps={id:string;type:'article'|'opportunity';locale:Locale;className?:string;labels?:{save:string;saved:string};verificationId?:string;context?:OpportunityContext;
  /** The owning Saved collection already knows this item is saved. Report only a confirmed DELETE. */
  onRemoved?:(id:string)=>void}
export function SaveButton({className='button button-outline',...props}:SaveButtonProps) {
  const {auth,loading,error,request}=useAuth(),t=copy[props.locale]
  if(loading||error)return <button type='button' className={className} disabled aria-label={t.saveArticle}><Bookmark size={15}/>{props.labels?.save||t.saveArticle}</button>
  if(!auth.user)return <Link href={localePath(props.locale,`/profile?returnTo=${encodeURIComponent(windowSafePath(props.locale))}`)} className={className}><Bookmark size={15}/>{props.labels?.save||t.saveArticle}</Link>
  // A new account, saved target or verification receipt must not inherit a
  // previous GET response, optimistic state, or a pending event identity.
  const key=JSON.stringify([auth.user.id,props.id,props.type,props.verificationId,props.locale,props.context,Boolean(props.onRemoved),Boolean(auth.capabilities?.p0ReleaseMode)])
  return <AccountSaveButton key={key} {...props} className={className} request={request} p0ReleaseMode={Boolean(auth.capabilities?.p0ReleaseMode)}/>
}
function AccountSaveButton({id,type,locale,className,labels,verificationId,context='catalog',onRemoved,request,p0ReleaseMode}:SaveButtonProps&{request:ReturnType<typeof createApi>;p0ReleaseMode:boolean}) {
  const owned=Boolean(onRemoved),t=copy[locale]
  const [saved,setSaved]=useState<boolean|null>(owned?true:null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[loadFailed,setLoadFailed]=useState(false),[attempt,setAttempt]=useState(0)
  const pendingEvent=useRef<string|undefined>(undefined),mutation=useRef<AbortController|null>(null)
  useEffect(()=>()=>mutation.current?.abort(),[])
  useEffect(()=>{
    if(owned)return
    const controller=new AbortController()
    setSaved(null);setLoadFailed(false)
    request<{articles:Article[];opportunities:Opportunity[];unavailableOpportunities?:{id:string}[]}>('/account/saved',{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted)setSaved((type==='article'?result.articles:[...result.opportunities,...result.unavailableOpportunities??[]]).some(item=>item.id===id))
    }).catch(()=>{if(!controller.signal.aborted)setLoadFailed(true)})
    return()=>controller.abort()
  },[owned,id,type,request,attempt])
  async function toggle(){
    if(saved===null||mutation.current)return
    const controller=new AbortController();mutation.current=controller
    setBusy(true);setMessage('')
    try{
      const confirmed=type==='opportunity'&&!saved&&Boolean(verificationId)
      if(type==='opportunity'&&!saved&&p0ReleaseMode&&!verificationId)throw Error('Verification unavailable')
      if(confirmed&&!pendingEvent.current)pendingEvent.current=crypto.randomUUID()
      await request(`/account/saved/${type}/${encodeURIComponent(id)}`,{method:saved?'DELETE':'POST',signal:controller.signal,...(confirmed?{body:JSON.stringify({eventId:pendingEvent.current,verificationId,locale,context})}:{})})
      if(controller.signal.aborted)return
      pendingEvent.current=undefined
      if(saved&&onRemoved)onRemoved(id)
      else setSaved(!saved)
    }catch{if(!controller.signal.aborted)setMessage(t.operationFailed)}
    finally{if(mutation.current===controller)mutation.current=null;if(!controller.signal.aborted)setBusy(false)}
  }
  const retry=()=>{setLoadFailed(false);setAttempt(value=>value+1)}
  return <><button type='button' className={className} disabled={busy||saved===null&&!loadFailed} onClick={loadFailed?retry:toggle} aria-pressed={saved??undefined} aria-label={loadFailed?t.retry:saved?t.removeSaved:t.saveArticle}>{saved?<Check size={15}/>:<Bookmark size={15}/>} {loadFailed?t.retry:saved?labels?.saved||t.removeSaved:labels?.save||t.saveArticle}</button>{(loadFailed||message)&&<span className='inline-message error basis-full' role='alert'>{message||t.operationFailed}</span>}</>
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
