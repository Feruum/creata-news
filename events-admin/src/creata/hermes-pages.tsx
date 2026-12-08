import { AIReconciliation } from './ai-reconciliation'
import { refreshJobLists } from './job-list-cache'
import { refreshSources } from './source-list-cache'
import {adminDemo,applicationUrls} from './demo'
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/shared/ui/components/table'
import { useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { schemas } from '@creata/contracts'
import { ArrowUpRight, Globe2, Plus, Radio, RefreshCw, Search, Send, Square, Play } from 'lucide-react'
import { useAdmin, useCategories } from './hooks'
import { localized, sourceValidationIssue, type SourceValidationIssue } from './domain'
import { CategoryChecks } from './category-checks'
import { formatDate, type CopyKey } from './i18n'
import { Badge, Button, Empty, ErrorPanel, ExternalLink, Field, Loading, Modal, PageHead } from './ui'
import { AISettingsPage, RulesPage } from './settings-pages'
import { AppearancePage } from './appearance-settings'
import { GraphicsPage } from './graphics-page'
import type { Job, List, Locale, Source, Settings } from './types'
import { JobDiagnostics, PipelineProgress } from './pipeline-progress'
import { aiReadiness, isStoppedJob, jobNeedsAISetupCheck, jobRecoveryMessage, jobRetryDecision } from './job-recovery'
import { SourceDiscovery } from './source-discovery'
import './workflow-recovery.css'

// Serialize source writes until their returned record is in the shared cache.
// Mutation-cache status survives navigation that unmounts a source form/card.
const sourceWriteFilter={mutationKey:['source-write'] as const}

export function HermesPage(){const {section}=useParams({strict:false}) as {section:string};switch(section){case'charts':return <GraphicsPage hermes/>;case'sources':return <SourcesPage/>;case'jobs':return <JobsPage key='jobs'/>;case'runs':return <JobsPage key='runs' runs/>;case'errors':return <JobsPage key='errors' errors/>;case'rules':return <RulesPage/>;case'ai':return <AISettingsPage/>;case'settings':return <AppearancePage/>;default:return <Empty title='404'/>}}
function SourceForm({source,onClose}:{source?:Source;onClose:()=>void}){
 const {api,t,locale,toast}=useAdmin()
 const client=useQueryClient(),cats=useCategories()
 const [value,setValue]=useState<Omit<Source,'id'>>(()=>source?{...source}:{name:'',type:'rss',url:'',locale,topics:[],intervalMinutes:30,active:true,region:'',trust:'unreviewed'})
 const [error,setError]=useState<SourceValidationIssue|null>(null)
 const writePending=useIsMutating(sourceWriteFilter)>0
 const close=()=>{if(!client.isMutating(sourceWriteFilter))onClose()}
 const mutation=useMutation({...sourceWriteFilter,
   mutationFn:()=>api<Source>(source?`/admin/sources/${encodeURIComponent(source.id)}`:'/admin/sources',{method:source?'PATCH':'POST',body:JSON.stringify(value)}),
   onSuccess:async saved=>{await refreshSources(client,saved);toast(t('saved'));onClose()},
 })
 const update=(key:string,next:unknown)=>{
   setValue(v=>({...v,[key]:next}))
   if(error&&(error.field===key||key==='type'&&error.field==='url'))setError(null)
 }
 const invalidProps=(field:SourceValidationIssue['field'])=>({
   name:field, 'aria-invalid':error?.field===field||undefined,
   'aria-describedby':error?.field===field?'source-form-error':undefined,
 })
 const focusIssue=(form:HTMLFormElement,issue:SourceValidationIssue)=>{
   const input=form.elements.namedItem(issue.field)
   if(input instanceof HTMLElement){input.focus();input.scrollIntoView({block:'nearest'})}
 }
 return <Modal fixedActions title={t(source?'edit':'newSource')} onClose={close} closeDisabled={writePending}>
   <form className='modal-form' onInvalidCapture={event=>{
     const form=event.currentTarget,target=event.target
     if(!(target instanceof HTMLInputElement)||form.querySelector('input:invalid')!==target)return
     // The browser retains native constraint validation and focus. Keep a
     // localized, persistent explanation beside the visible submit control.
     const issue=sourceValidationIssue(value)
     if(issue){setError(issue);if(target.name!==issue.field)window.requestAnimationFrame(()=>focusIssue(form,issue))}
   }} onSubmit={event=>{
     event.preventDefault()
     if(client.isMutating(sourceWriteFilter))return
     const issue=sourceValidationIssue(value)
     setError(issue)
     if(issue){focusIssue(event.currentTarget,issue);return}
     mutation.mutate()
   }}>
    <div className='modal-fields form-stack'>
     <Field label={t('name')}><input required {...invalidProps('name')} value={value.name} onChange={e=>update('name',e.target.value)}/></Field>
     <div className='form-grid'>
      <Field label={t('type')}><select value={value.type} onChange={e=>update('type',e.target.value)}>{['rss','website','telegram'].map(v=><option value={v} key={v}>{t(v as CopyKey)}</option>)}</select></Field>
      <Field label={t('language')}><select value={value.locale} onChange={e=>update('locale',e.target.value as Locale)}><option value='ru'>RU</option><option value='kk'>ҚАЗ</option><option value='en'>EN</option></select></Field>
     </div>
     <Field label={t('url')}><input type='url' required {...invalidProps('url')} placeholder={value.type==='telegram'?'https://t.me/creata_news':'https://example.com/feed'} value={value.url} onChange={e=>update('url',e.target.value)}/></Field>
     <div className='form-grid'>
      <Field label={t('region')}><input maxLength={100} value={value.region??''} onChange={e=>update('region',e.target.value)}/></Field>
      <Field label={t('sourceTrust')}><select value={value.trust??'unreviewed'} onChange={e=>setValue(v=>({...v,trust:e.target.value as Source['trust'],active:e.target.value==='restricted'?false:v.active}))}>{(['unreviewed','trusted','restricted'] as const).map(trust=><option key={trust} value={trust}>{t(trust)}</option>)}</select></Field>
     </div>
     <Field label={t('interval')}><input type='number' min='15' max='1440' step='1' required {...invalidProps('intervalMinutes')} value={value.intervalMinutes} onChange={e=>update('intervalMinutes',Number(e.target.value))}/></Field>
     <div className='field'>
      <span>{t('topic')}</span>
      <CategoryChecks label={t('topic')} items={cats.data?.items??[]} selectedIds={value.topics} onToggle={id=>update('topics',value.topics.includes(id)?value.topics.filter(topic=>topic!==id):[...value.topics,id])}/>
     </div>
     <label className='checkbox-label'><input type='checkbox' checked={value.active} disabled={value.trust==='restricted'} onChange={e=>update('active',e.target.checked)}/>{t('active')}</label>
    </div>
    <div className='form-actions'>
     {error&&<p id='source-form-error' className='form-error source-form-validation' role='alert'>{t(error.message)}</p>}
     {mutation.error&&<div className='source-form-validation'><ErrorPanel error={mutation.error}/></div>}
     <Button type='button' variant='secondary' disabled={writePending} onClick={close}>{t('cancel')}</Button>
     <Button disabled={writePending}>{t('save')}</Button>
    </div>
   </form>
 </Modal>
}
function SourcesPage(){
 const {api,t,locale,toast}=useAdmin();const client=useQueryClient();const [editing,setEditing]=useState<Source|null|undefined>(()=>new URLSearchParams(window.location.search).get('new')==='1'&&!client.isMutating(sourceWriteFilter)?null:undefined),[q,setQ]=useState(''),[type,setType]=useState('');const data=useQuery({queryKey:['sources'],queryFn:({signal})=>api<List<Source>>('/admin/sources',{signal}),refetchInterval:20_000})
 const action=useMutation({mutationFn:({id,action}:{id:string;action:'check'|'run'})=>api(`/admin/sources/${encodeURIComponent(id)}/${action}`,{method:'POST'}),onSuccess:()=>{void client.invalidateQueries({queryKey:['sources']});void client.invalidateQueries({queryKey:['jobs']});toast(t('sourceQueued'))}})
 const writePending=useIsMutating(sourceWriteFilter)>0
 const canStart=()=>!client.isMutating(sourceWriteFilter)
 const active=useMutation({...sourceWriteFilter,mutationFn:(s:Source)=>api<Source>(`/admin/sources/${encodeURIComponent(s.id)}`,{method:'PATCH',body:JSON.stringify({active:!s.active})}),onSuccess:async saved=>{await refreshSources(client,saved);toast(t('saved'))}})
 const items=(data.data?.items||[]).filter(s=>(!type||s.type===type)&&`${s.name} ${s.url}`.toLocaleLowerCase().includes(q.toLocaleLowerCase()))
 return <><PageHead title={t('sources')} action={<Button disabled={writePending} onClick={()=>{if(canStart())setEditing(null)}}><Plus size={15}/>{t('newSource')}</Button>}/><SourceDiscovery/><div className='toolbar'><label className='search-field'><Search size={15}/><input value={q} aria-label={t('search')} placeholder={`${t('search')}…`} onChange={e=>setQ(e.target.value)}/></label><select value={type} aria-label={t('type')} onChange={e=>setType(e.target.value)}><option value=''>{t('all')}</option>{['rss','website','telegram'].map(v=><option value={v} key={v}>{t(v as CopyKey)}</option>)}</select></div>{(action.error||active.error)&&<ErrorPanel error={action.error||active.error}/>} {data.isPending?<Loading/>:data.error?<ErrorPanel error={data.error} retry={()=>void data.refetch()}/>:!items.length?<div className='table-panel'><Empty><Button variant='secondary' disabled={writePending} onClick={()=>{if(canStart())setEditing(null)}}><Plus size={14}/>{t('newSource')}</Button></Empty></div>:<div className='source-grid'>{items.map(s=><article className='source-card' key={s.id}><header><span className='source-kind'>{s.type==='telegram'?<Send size={18}/>:s.type==='website'?<Globe2 size={18}/>:<Radio size={18}/>}</span><button className='status-toggle' disabled={writePending||(s.trust==='restricted'&&!s.active)} onClick={()=>{if(canStart())active.mutate(s)}} aria-pressed={s.active}><Badge status={s.active?'active':'inactive'}/></button></header><h3>{s.name}</h3><a className='source-url' href={s.url} target='_blank' rel='noopener noreferrer'>{s.url}</a><div className='source-details'><div>{t('type')}<strong>{t(s.type)}</strong></div><div>{t('interval')}<strong>{s.intervalMinutes} {t('minutes')}</strong></div><div>{t('lastRun')}<strong>{s.lastRunAt?formatDate(s.lastRunAt,locale,true):t('never')}</strong></div><div>{t('nextRun')}<strong>{s.active?formatDate(s.nextRunAt,locale,true):'—'}</strong></div>{s.trust==='restricted'&&<div>{t('sourceTrust')}<strong>{t('restricted')}</strong></div>}</div>{s.lastError&&<p className='source-error'>{s.lastError}</p>}<div className='source-actions'><Button variant='secondary' className='small' disabled={writePending||action.isPending||s.trust==='restricted'} onClick={()=>{if(canStart())action.mutate({id:s.id,action:'run'})}}><Play size={12}/>{t('runSource')}</Button><Button variant='secondary' className='small' disabled={writePending||action.isPending||s.trust==='restricted'} onClick={()=>{if(canStart())action.mutate({id:s.id,action:'check'})}}>{t('checkSource')}</Button><Button variant='ghost' className='small' disabled={writePending} onClick={()=>{if(canStart())setEditing(s)}}>{t('edit')}</Button></div></article>)}</div>}{editing!==undefined&&<SourceForm source={editing||undefined} onClose={()=>setEditing(undefined)}/>}</>
}

function JobsPage({runs=false,errors=false}:{runs?:boolean;errors?:boolean}){
 const {api,t,locale,toast,session}=useAdmin()
 const client=useQueryClient()
 const [selectedId,setSelectedId]=useState<string|null>(null),[status,setStatus]=useState(''),[kind,setKind]=useState('')
 const path=runs?'/admin/runs':'/admin/jobs'
 const canManage=!!session?.user?.roles.includes('admin')
 const data=useQuery({queryKey:['jobs',path],queryFn:({signal})=>api<List<Job>>(path,{signal}),refetchInterval:5000,enabled:canManage})
 const mutation=useMutation({
  mutationFn:({id,action}:{id:string;action:'retry'|'cancel'})=>api<Job>('/admin/jobs/'+encodeURIComponent(id)+'/'+action,{method:'POST'}),
  onSuccess:async job=>{await refreshJobLists(client,job);toast(t('saved'))}
 })
 // Selection belongs to a job ID, not the filtered rows or an old object
 // snapshot. React Query retains its latest data through a refetch error.
 const jobs=data.data?.items??[]
 const selected=jobs.find(j=>j.id===selectedId)
 const needsAISettings=canManage&&!adminDemo&&jobs.some(j=>isStoppedJob(j)&&jobNeedsAISetupCheck(j)&&!j.requiresAIReconciliation)
 const needsDiscoverySettings=canManage&&!adminDemo&&jobs.some(j=>isStoppedJob(j)&&j.kind==='discover_sources')
 const settings=useQuery({queryKey:['settings'],queryFn:({signal})=>api<Settings>('/admin/settings',{signal}),
  enabled:needsAISettings,staleTime:0,refetchInterval:5000,refetchOnWindowFocus:'always'})
 const discovery=useQuery({queryKey:['source-discovery'],queryFn:({signal})=>api<schemas['SourceDiscovery']>('/admin/source-discovery',{signal}),
  enabled:needsDiscoverySettings,staleTime:0,refetchInterval:5000,refetchOnWindowFocus:'always'})
 const currentAI=adminDemo?'ready':aiReadiness(settings.error?undefined:settings.data?.ai)
 const currentDiscovery=adminDemo?'ready':discovery.error||!discovery.data?'unknown':discovery.data.enabled?'ready':'disabled'
 const statusFilters=errors?['failed','not_configured']:['queued','running','succeeded','failed','cancelled','not_configured']
 const kindFilters=runs?['collect','check','discover_sources']:['collect','check','discover_sources','classify','draft','rework','translate']
 const items=jobs.filter(j=>statusFilters.includes(j.status)&&kindFilters.includes(j.kind)&&(!status||j.status===status)&&(!kind||j.kind===kind))
 const hasFilters=!!(status||kind)
 const refresh=()=>{
   void data.refetch()
   if(needsAISettings)void settings.refetch()
   if(needsDiscoverySettings)void discovery.refetch()
 }
 const articleIdOf=(job:Job)=>[
   job.payload.articleId,
   (job.payload.article as {id?:string}|undefined)?.id,
   job.result?.articleId,
   (job.result?.article as {id?:string}|undefined)?.id,
 ].find((value):value is string=>typeof value==='string'&&value.length>0)
 const articleId=selected?articleIdOf(selected):undefined
 const itemName=(j:Job)=>{
  const title=(j.payload.article as {title?: Parameters<typeof localized>[0]}|undefined)?.title
  const translationTitle=(j.payload.fields as {title?:{text?:string}}|undefined)?.title?.text
  return String((j.payload.source as {name?:string}|undefined)?.name||
   (j.payload.story as {title?:string}|undefined)?.title||localized(title,locale)||translationTitle||j.payload.note||articleIdOf(j)||j.id)
 }
 const decision=(job:Job)=>jobRetryDecision(job,currentAI,currentDiscovery,jobs.some(other=>other.id!==job.id&&other.kind==='discover_sources'&&['queued','running'].includes(other.status)))
 const recovery=(job:Job)=>{
   const retry=decision(job)
   let message=jobRecoveryMessage(job,retry)
   if(retry==='ai-unknown'&&settings.isFetching&&!settings.error)message='jobAIStatusChecking'
   if(retry==='discovery-unknown'&&discovery.isFetching&&!discovery.error)message='jobDiscoveryStatusChecking'
   if(!message)return null
   return <div className='job-recovery'>
     <p>{t(message)}</p>
     {canManage&&(retry==='ai-missing'||retry==='budget-exhausted'||message==='jobAIBudgetCheck'||message==='jobProviderFailure')&&<Link to='/ai' className='external-link'>{t('ai')}</Link>}
     {canManage&&retry==='source-changed'&&<Link to='/sources' className='external-link'>{t('sources')}</Link>}
     {retry==='ai-unknown'&&<Button type='button' className='small' variant='secondary' disabled={settings.isFetching} onClick={()=>void settings.refetch()}>{t('jobRefreshAI')}</Button>}
     {retry==='discovery-unknown'&&<Button type='button' className='small' variant='secondary' disabled={discovery.isFetching} onClick={()=>void discovery.refetch()}>{t('refresh')}</Button>}
   </div>
 }
 const actions=(job:Job,details=false)=><div className='row-actions'>
   {canManage&&decision(job)==='allowed'&&<Button type='button' className='small' variant='secondary' disabled={mutation.isPending} onClick={()=>mutation.mutate({id:job.id,action:'retry'})}><RefreshCw size={12}/>{t('retry')}</Button>}
   {canManage&&job.status==='queued'&&<Button type='button' className='small' variant='ghost' disabled={mutation.isPending} onClick={()=>mutation.mutate({id:job.id,action:'cancel'})}><Square size={12}/>{t('cancel')}</Button>}
   {!details&&<button type='button' className='icon-button' aria-label={t('details')} onClick={()=>setSelectedId(job.id)}><ArrowUpRight size={16}/></button>}
 </div>
 if(!canManage)return <p className='callout'>{t('forbidden')}</p>
 return <>
  <PageHead title={t(errors?'errors':runs?'runs':'jobs')} action={<Button type='button' variant='secondary' onClick={refresh}><RefreshCw size={14}/>{t('refresh')}</Button>}/>
  <div className='toolbar'>
   <select value={status} aria-label={t('status')} onChange={e=>setStatus(e.target.value)}><option value=''>{t('allStatuses')}</option>{statusFilters.map(v=><option key={v} value={v}>{t(v as CopyKey)}</option>)}</select>
   <select value={kind} aria-label={t('type')} onChange={e=>setKind(e.target.value)}><option value=''>{t('all')}</option>{kindFilters.map(v=><option key={v} value={v}>{t(v as CopyKey)}</option>)}</select>
  </div>
  {mutation.error&&<ErrorPanel error={mutation.error} retry={()=>{mutation.reset();refresh()}}/>}
  {data.isPending?<Loading/>:data.error?<ErrorPanel error={data.error} retry={()=>void data.refetch()}/>:!items.length?<div className='table-panel'>
   <Empty title={hasFilters?t('noResults'):errors?t('noErrors'):undefined} description={!hasFilters&&errors?t('noErrorsLead'):undefined}>
     {hasFilters&&<Button type='button' variant='secondary' onClick={()=>{setStatus('');setKind('')}}>{t('resetFilters')}</Button>}
   </Empty>
  </div>:<div className='table-panel'>
   <Table stackOnNarrow>
    <TableHeader><TableRow><TableHead>{t('type')}</TableHead><TableHead>{t('status')}</TableHead><TableHead>{t('attempts')}</TableHead><TableHead>{t('updated')}</TableHead><TableHead><span className='sr-only'>{t('details')}</span></TableHead></TableRow></TableHeader>
    <TableBody>{items.map(j=><TableRow key={j.id} data-job-id={j.id}>
     <TableCell mobileRole='identity'><button type='button' className='text-button row-title' onClick={()=>setSelectedId(j.id)}>{t(j.kind)}</button><small>{itemName(j)}</small></TableCell>
     <TableCell mobileRole='status'><Badge status={j.status}/>{recovery(j)}</TableCell>
     <TableCell mobileLabel={t('attempts')}>{j.attempts}<PipelineProgress job={j}/></TableCell>
     <TableCell mobileLabel={t('updated')}>{formatDate(j.updatedAt,locale,true)}</TableCell>
     <TableCell mobileRole='actions'>{actions(j)}</TableCell>
    </TableRow>)}</TableBody>
   </Table>
  </div>}
  {selectedId!==null&&<Modal title={selected?t(selected.kind)+' · '+t('details'):t('details')} onClose={()=>setSelectedId(null)} wide>
   {data.error&&<ErrorPanel error={data.error} retry={()=>void data.refetch()}/>}
   {selected?<>
    <div className='job-detail-meta'>
     <Badge status={selected.status}/>
     <span className='muted'>{t('attempts')}: {selected.attempts}</span>
     <span className='muted'>{formatDate(selected.createdAt,locale,true)}</span>
     {articleId&&<ExternalLink href={applicationUrls.editorial+'/articles/'+encodeURIComponent(articleId)}>{t('openArticle')}</ExternalLink>}
    </div>
    {recovery(selected)}
    {actions(selected,true)}
    {mutation.error&&<ErrorPanel error={mutation.error} retry={()=>{mutation.reset();refresh()}}/>}
    <PipelineProgress job={selected} brief/>
    <JobDiagnostics job={selected}/>
    {selected.requiresAIReconciliation&&<AIReconciliation key={selected.id+':'+selected.aiReservationId} job={selected}/>}
    <details className='job-diagnostics'><summary>{t('input')}</summary>
      <pre className='job-json'>{JSON.stringify(selected.payload,null,2)}</pre>
    </details>
    {selected.result&&<details className='job-diagnostics'><summary>{t('result')}</summary>
      <pre className='job-json'>{JSON.stringify(selected.result,null,2)}</pre>
    </details>}
   </>:data.isPending?<Loading/>:!data.error&&<Empty title={t('noResults')}/>}
  </Modal>}
 </>
}
