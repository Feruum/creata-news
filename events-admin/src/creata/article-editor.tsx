import { CategorySelectOptions } from './category-checks'
import { ReleaseKindField } from './release-kind-field'
import { PublicationPostizOptions, PostizDeliveries } from './postiz'
import type { schemas } from '@creata/contracts'
import {adminDemo, applicationUrls} from './demo'
import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useParams, useSearch } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, articlePhotoLayout, storyDevelopmentVisible } from '@creata/contracts'
import { ArrowLeft, ChevronDown, Clock3, ExternalLink as ExternalIcon, Save } from 'lucide-react'
import { useAdmin, useCategories, useStaff } from './hooks'
import { articleFields, canApproveArticle, canPublishArticle, csv, emptyText, localized } from './domain'
import { Badge, Button, ErrorPanel, ExternalLink, Field, Loading, LocaleTabs, Modal, PageHead, SavedIndicator } from './ui'
import { formatDate, type CopyKey } from './i18n'
import type { Article, ArticleAction, Author, Job, List, Locale, Media, Revision } from './types'
import { ArticleResearch } from './pipeline-progress'
import { VisualArticleFields } from './visual-article-fields'
import { ArticleSources } from './article-sources'
import { ArticleReviewNotes } from './article-review-notes'
import { ArticleLivePreview } from './article-live-preview'
import { ArticleCoverPreview, ArticlePhotosPanel } from './article-photos'
import { ArticleStoryFields } from './article-story-fields'
import { ArticleFollowUp } from './article-follow-up'
import { articleFollowUpKey, storyFollowUpsKey } from './story-follow-up'
import { revisionFields, revisionLines, type RevisionField, type RevisionLine } from './revision-comparison'
import { articleTranslationDelay, articleWorkspaceActions, automaticTranslationSource, currentDraftJob, isTranslationRevision, missingArticleTranslations, saveForReview, serverRevisionChanged, type EditableArticle } from './article-workflow'
import { articleAutosaveDelay, canAutosaveDraft, mergeAutosaveArticle } from './article-autosave'
import './article-workspace.css'
import './workflow-recovery.css'

const editorTabs = [
 { id: 'sources', label: 'facts', mobileOnly: true },
 { id: 'text', label: 'body' },
 { id: 'story', label: 'storyDevelopment' },
 { id: 'media', label: 'media', mobileOnly: true },
] as const satisfies ReadonlyArray<{ id: string; label: CopyKey; mobileOnly?: boolean }>
type EditorTab = typeof editorTabs[number]['id']
const widePreviewQuery = '(min-width: 1251px)'

export function ArticleEditor(){
 const {articleId}=useParams({strict:false}) as {articleId:string}
 const search = useSearch({ strict: false }) as { tab?: string }
 return <ArticleWorkspace articleId={articleId} initialTab={search.tab}/>
}

export function ArticleWorkspace({articleId,backTo='/articles',backSearch,embedded=false,initialTab}: {
 articleId:string;backTo?:string;backSearch?:Record<string,string>;embedded?:boolean;initialTab?:string
}){
 const {api,locale}=useAdmin()
 const [lang,setLang]=useState<Locale>(locale)
 const [tab,setTab]=useState<EditorTab>(storyDevelopmentVisible && initialTab === 'story' ? 'story' : 'text')
 const [wide,setWide]=useState(()=>typeof window!=='undefined' && window.matchMedia(widePreviewQuery).matches)
 const [widePreview,setWidePreview]=useState(true)
 const [narrowPreview,setNarrowPreview]=useState(false)
 useEffect(()=>{
   const media=window.matchMedia(widePreviewQuery)
   const change=()=>{setWide(media.matches);if(media.matches)setNarrowPreview(false)}
   media.addEventListener('change',change)
   return()=>media.removeEventListener('change',change)
 },[])
 const split=wide
 const livePreview=split?widePreview:narrowPreview
 const query=useQuery({queryKey:['article',articleId],queryFn:()=>api<EditableArticle>(`/admin/articles/${encodeURIComponent(articleId)}`)})
 if(query.isPending)return <Loading/>;if(!query.data)return <ErrorPanel error={query.error} retry={()=>void query.refetch()}/>
 return <div className='article-workspace' data-embedded={embedded}><ArticleEditorForm key={query.data.id} incoming={query.data} reload={async()=> (await query.refetch({throwOnError:true})).data!}
   lang={lang} setLang={setLang} tab={tab} setTab={setTab} livePreview={livePreview} wide={split} backTo={backTo} backSearch={backSearch} embedded={embedded}
   togglePreview={()=>split?setWidePreview(value=>!value):setNarrowPreview(value=>!value)}/></div>
}

function RevisionCompare({ article, onClose }: { article: Article; onClose: () => void }) {
 const { api, t, locale } = useAdmin()
 const data = useQuery({ queryKey: ['revisions', article.id], queryFn: () => api<List<Revision>>(`/admin/articles/${encodeURIComponent(article.id)}/revisions`) })
 const [version, setVersion] = useState<number>()
 const [lang, setLang] = useState<Locale>(locale)
 const [field, setField] = useState<RevisionField>('body')
 const revisions = data.data?.items ?? []
 const previous = revisions.find(r => r.revision === version) ?? revisions.find(r => r.revision < article.revision) ?? revisions[0]
 const left = previous ? revisionLines(previous, field, lang, locale) : []
 const right = revisionLines(article, field, lang, locale)

 function paragraphs(lines: RevisionLine[], other: RevisionLine[]) {
   const key = (line: RevisionLine) => `${line.updateId ?? ''}\n${line.text}`
   const otherLines = new Set(other.map(key))
   return lines.map((line, index) => <div className={line.text && !otherLines.has(key(line)) ? 'diff-line' : undefined} key={index}>
     {line.href ? <a href={line.href} target='_blank' rel='noopener noreferrer'>{line.text}</a> : line.text || '\u00a0'}
   </div>)
 }

 return <Modal title={t('compare')} onClose={onClose} wide>
   {data.isPending ? <Loading/> : data.error ? <ErrorPanel error={data.error}/> : <>
     <div className='revision-controls'>
       <LocaleTabs value={lang} onChange={setLang}/>
       <select aria-label={t('previous')} value={previous?.revision ?? ''} onChange={event => setVersion(Number(event.target.value))}>
         {revisions.map(r => <option value={r.revision} key={r.revision}>{t('revision')} {r.revision} · {formatDate(r.createdAt, locale, true)}</option>)}
       </select>
       <select aria-label={t('comparisonSection')} value={field} onChange={event => setField(event.target.value as RevisionField)}>
         {Object.entries(revisionFields).filter(([value])=>storyDevelopmentVisible||!['actions','actionGuide','storyUpdates'].includes(value)).map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
       </select>
     </div>
     {previous ? <div className='revision-grid'>
       {[{ version: previous, lines: left, other: right, label: t('previous') }, { version: article, lines: right, other: left, label: t('current') }].map(side => <section key={side.label}>
         <div className='revision-label'>{side.label} · {side.version.revision}</div>
         <h3 className='comparison-title'>{localized(side.version.title, lang)}</h3>
         <div className='revision-content'>{side.lines.length ? paragraphs(side.lines, side.other) : '—'}</div>
       </section>)}
     </div> : <p className='callout'>{t('emptyTitle')}</p>}
   </>}
 </Modal>
}

function ArticleEditorForm({incoming,reload,lang,setLang,tab,setTab,livePreview,wide,togglePreview,backTo,backSearch,embedded}:{
 incoming:EditableArticle;reload:()=>Promise<EditableArticle>;lang:Locale;setLang:(locale:Locale)=>void;tab:EditorTab;setTab:(tab:EditorTab)=>void;livePreview:boolean;wide:boolean;togglePreview:()=>void;backTo:string;backSearch?:Record<string,string>;embedded:boolean
}){
 const [postizTargets, setPostizTargets] = useState<schemas['PostizTarget'][] | undefined>([])
 const {api,t,locale,session,toast}=useAdmin();const client=useQueryClient();const categories=useCategories();const authors=useQuery({queryKey:['authors'],queryFn:()=>api<List<Author>>('/admin/authors')})
 const staff=useStaff()
 const [initial,setInitial]=useState(incoming)
 const [article,setArticle]=useState<EditableArticle>(()=>structuredClone(initial))
 const [history,setHistory]=useState(false),[action,setAction]=useState<ArticleAction|null>(null),[note,setNote]=useState(''),[schedule,setSchedule]=useState('')
 const [moreActions,setMoreActions]=useState(false)
 const [manualTakeover,setManualTakeover]=useState(false),[confirmTakeover,setConfirmTakeover]=useState(false)
 const [submitError,setSubmitError]=useState<unknown>(null)
 const [reloadError,setReloadError]=useState<unknown>(null),[reloading,setReloading]=useState(false)
 const [media,setMedia]=useState<Media>(article.media||{url:'',caption:'',credit:'',rights:''})
 const mediaPanel=useRef<HTMLElement>(null)
 const editorMain=useRef<HTMLElement>(null)
 const { cover } = articlePhotoLayout({ media, photos: article.photos })
 const draftFingerprint=JSON.stringify(articleFields(article))
 const dirty=draftFingerprint!==JSON.stringify(articleFields(initial))
 const navigation=useBlocker({shouldBlockFn:()=>dirty,enableBeforeUnload:dirty,disabled:!dirty,withResolver:true})
 const serverChanged=serverRevisionChanged(initial,incoming)
 const user=session!.user!
 const checkingDraft=initial.status==='writing'||initial.status==='rework'||!!initial.activeAIJobId
 const jobs=useQuery({queryKey:['article-research',initial.id],queryFn:()=>api<List<Job>>(`/admin/articles/${encodeURIComponent(initial.id)}/research`),enabled:checkingDraft,refetchInterval:initial.activeAIJobId?3000:false})
 const currentJob=currentDraftJob(initial,jobs.data?.items??[])
 const translationJob=currentJob?.kind==='translate'?currentJob:undefined
 const processingUnknown=checkingDraft&&(!jobs.data||!!jobs.error||currentJob?.status==='succeeded'||(!currentJob&&(jobs.isFetching||!!initial.activeAIJobId)))
 const aiBusy=processingUnknown||currentJob?.status==='queued'||currentJob?.status==='running'
 const translationWork=!!translationJob&&aiBusy
 const processing=aiBusy&&!translationJob
 const [releaseKind,setReleaseKind]=useState('')
 const releaseChoice=Boolean(session?.capabilities?.p0ReleaseMode)&&(action==='unpublish'||((action==='publish'||action==='schedule')&&!!initial.publishedRevision&&initial.publishedRevision!==initial.revision))
 const workflow=articleWorkspaceActions(user,initial,dirty,processing,manualTakeover,Boolean(session?.capabilities?.p0ReleaseMode))
 const missingTranslations=missingArticleTranslations(article)
 const applySaved=(saved:EditableArticle)=>{
   setInitial(saved);setArticle(structuredClone(saved));setMedia(saved.media||{url:'',caption:'',credit:'',rights:''});setManualTakeover(false);setConfirmTakeover(false)
 }
 const mergeSaved=(saved:EditableArticle,sent:EditableArticle)=>{
   setInitial(saved);setArticle(latest=>mergeAutosaveArticle(latest,sent,saved))
   const emptyMedia={url:'',caption:'',credit:'',rights:''}
   setMedia(latest=>JSON.stringify(latest)===JSON.stringify(sent.media??emptyMedia)?saved.media??emptyMedia:latest)
 }
 const writeLock=useRef(false)
 const autosave=useMutation({mutationFn:async(sent:EditableArticle)=>{
   await client.cancelQueries({queryKey:['article',sent.id]})
   return api<EditableArticle>(`/admin/articles/${encodeURIComponent(sent.id)}`,{method:'PATCH',body:JSON.stringify({...articleFields(sent),expectedRevision:sent.revision,autosave:true})})
 },onSuccess:(saved,sent)=>{
   mergeSaved(saved,sent)
   // A fetch may already have observed another edit after this response was
   // committed. Don't replace that newer revision with the request result.
   client.setQueryData<EditableArticle>(['article',saved.id],current=>current&&current.revision>=saved.revision?current:saved)
   void client.invalidateQueries({queryKey:['article',saved.id]});void client.invalidateQueries({queryKey:['articles']});void client.invalidateQueries({queryKey:['revisions',saved.id]})
 },onSettled:()=>{writeLock.current=false}})
 const syncSaved=(saved:EditableArticle)=>{
   void client.invalidateQueries({queryKey:['article-research',saved.id]})
   applySaved(saved);client.setQueryData(['article',saved.id],saved)
   void client.invalidateQueries({queryKey:['article',saved.id]});void client.invalidateQueries({queryKey:['postiz-deliveries',saved.id]});void client.invalidateQueries({queryKey:['articles']});void client.invalidateQueries({queryKey:['analytics']});void client.invalidateQueries({queryKey:['revisions',saved.id]});void client.invalidateQueries({queryKey:articleFollowUpKey(saved.id)});void client.invalidateQueries({queryKey:storyFollowUpsKey})
   setAction(null);setNote('');setSubmitError(null);setMoreActions(false);autosave.reset()
 }
 const onSuccess=(saved:EditableArticle)=>{syncSaved(saved);toast(t('saved'))}
 const save=useMutation({mutationFn:async(submit:boolean)=>{
   await client.cancelQueries({queryKey:['article',article.id]})
   const patch=()=>api<EditableArticle>(`/admin/articles/${encodeURIComponent(article.id)}`,{method:'PATCH',body:JSON.stringify({...articleFields(article),expectedRevision:initial.revision})})
   return submit?saveForReview(patch,expectedRevision=>api<EditableArticle>(`/admin/articles/${encodeURIComponent(article.id)}/actions`,{method:'POST',body:JSON.stringify({action:'submit',expectedRevision})})):{article:await patch()}
 },onSuccess:result=>{onSuccess(result.article);if('submitError' in result)setSubmitError(result.submitError)},onSettled:()=>{writeLock.current=false}})
 const act=useMutation({mutationFn:async()=>{
   await client.cancelQueries({queryKey:['article',article.id]})
   return api<EditableArticle>(`/admin/articles/${encodeURIComponent(article.id)}/actions`,{method:'POST',body:JSON.stringify({action,recallKind:releaseChoice&&action==='unpublish'?releaseKind:undefined,correctionKind:releaseChoice&&action!=='unpublish'?releaseKind:undefined,expectedRevision:initial.revision,postizTargets:(action==='publish'||action==='schedule')?postizTargets:undefined,note:note.trim()||undefined,scheduledAt:action==='schedule'&&schedule?new Date(schedule).toISOString():undefined})})
 },onSuccess,onSettled:()=>{writeLock.current=false}})
 const translation=useMutation({mutationFn:async({source,baseArticle}:{source:Locale;baseArticle:EditableArticle})=>{
   await client.cancelQueries({queryKey:['article',baseArticle.id]})
   return api<EditableArticle>(`/admin/articles/${encodeURIComponent(baseArticle.id)}/translate`,{method:'POST',body:JSON.stringify({expectedRevision:baseArticle.revision,sourceLocale:source})})
 },retry:(count,error)=>count<1&&(!(error instanceof ApiError)||error.status>=500),onSuccess:(saved,{baseArticle})=>{
   // A stopped job can be retried with its original ID. Do not use the
   // previous terminal status while refetching the newly queued job.
   client.setQueryData<List<Job>>(['article-research',saved.id],previous=>previous&&({...previous,items:previous.items.filter(job=>job.id!==saved.activeAIJobId)}))
   mergeSaved(saved,baseArticle)
   client.setQueryData<EditableArticle>(['article',saved.id],current=>current&&current.revision>saved.revision?current:saved)
   void client.invalidateQueries({queryKey:['article-research',saved.id]});void client.invalidateQueries({queryKey:['article',saved.id]})
 },onError:(_error,{baseArticle})=>{
   void client.invalidateQueries({queryKey:['article',baseArticle.id]});void client.invalidateQueries({queryKey:['article-research',baseArticle.id]})
 },onSettled:()=>{writeLock.current=false}})
 const upload=useMutation({mutationFn:async(file:File)=>{const form=new FormData();form.set('file',file);form.set('credit',media.credit);form.set('rights',media.rights);form.set('caption',media.caption);return api<Media>('/admin/media',{method:'POST',body:form})},onSuccess:data=>{const value={...media,...data};setMedia(value);setArticle(prev=>({...prev,media:value}));toast(t('saved'))}})
 const update=(key:string,value:unknown)=>setArticle(prev=>({...prev,[key]:value}));const updateText=(key:'title'|'lead'|'body'|'summary'|'actions',value:string)=>setArticle(prev=>({...prev,[key]:{...(prev[key]||emptyText()),[lang]:value}}))
 const hardPending=save.isPending||act.isPending||upload.isPending||translation.isPending||reloading
 const pending=hardPending||autosave.isPending
 const failure=save.error||act.error||submitError||reloadError||autosave.error
 const conflict=failure instanceof ApiError&&failure.status===409
 const blocked=pending||serverChanged||conflict||aiBusy
 const saveBlocked=pending||serverChanged||conflict||(processing&&!manualTakeover)
 const canEdit=workflow.canEdit
 const editDisabled=!canEdit||hardPending||(processing&&!manualTakeover)
 const storyTab=storyDevelopmentVisible&&tab==='story'
 const updates=article.storyUpdates ?? []
 const updateDateMissing=storyDevelopmentVisible&&updates.some(update=>!update.occurredAt)
 const autosaveEligible=canAutosaveDraft(initial,canEdit,processing,manualTakeover)
 const translationAvailable=!adminDemo&&canAutosaveDraft(initial,canEdit,false,false)
 const translationSource=automaticTranslationSource(initial,lang)
 const translating=translation.isPending||translationWork
 const translationNotice:CopyKey|undefined=translationJob?.requiresAIReconciliation?'articleTranslationReconciliation':translationJob?.status==='not_configured'?'articleTranslationNotConfigured':translationJob?.status==='failed'||translationJob?.status==='cancelled'||translation.isError&&translation.variables?.baseArticle.revision===initial.revision?'articleTranslationFailed':undefined
 const visibleTranslationNotice=translating?undefined:translationNotice
 const missingManualTranslations=canEdit&&!translationAvailable&&missingTranslations.length>0
 const canAutoTranslate=translationAvailable&&autosaveEligible&&!!translationSource&&!dirty&&!pending&&!serverChanged&&!conflict&&!aiBusy&&!action&&navigation.status!=='blocked'&&!updateDateMissing&&!translationJob
 const attemptedTranslations=useRef(new Set<number>())
 useEffect(()=>{
   if(!canAutoTranslate||!translationSource||attemptedTranslations.current.has(initial.revision))return
   const timer=window.setTimeout(()=>{
     if(writeLock.current)return
     attemptedTranslations.current.add(initial.revision);writeLock.current=true
     translation.mutate({source:translationSource,baseArticle:initial})
   },articleTranslationDelay)
   return()=>window.clearTimeout(timer)
 },[canAutoTranslate,translationSource,initial.revision])
 const canStartAutosave=autosaveEligible&&dirty&&!pending&&!serverChanged&&!conflict&&!action&&navigation.status!=='blocked'&&!updateDateMissing
 const startAutosave=()=>{
   if(!canStartAutosave||writeLock.current)return
   writeLock.current=true
   autosave.mutate({...structuredClone(article),revision:initial.revision})
 }
 // Don't retry a failed write in a loop. A newly edited snapshot or an explicit
 // retry can attempt the latest revision after a non-conflict error.
 useEffect(()=>{
   if(autosave.isError&&!conflict&&autosave.variables&&JSON.stringify(articleFields(autosave.variables))!==draftFingerprint)autosave.reset()
 },[draftFingerprint,autosave.isError,conflict])
 useEffect(()=>{
   if(!canStartAutosave||autosave.isError)return
   const timer=window.setTimeout(startAutosave,articleAutosaveDelay)
   return()=>window.clearTimeout(timer)
 },[canStartAutosave,autosave.isError,draftFingerprint,initial.revision])
 const autosaveState=conflict||serverChanged?'conflict':autosave.isPending?'saving':autosave.isError?'error':!autosaveEligible?'disabled':dirty?'waiting':'saved'
 const splitPreview=wide&&livePreview
 const primary=workflow.primary
 const actionLabel=(value:ArticleAction)=>t(value==='rework'?'requestRework':value)
 const translationRequired=(value:ArticleAction)=>missingTranslations.length>0&&['approve','publish','schedule'].includes(value)
 const publicationMissing=workflow.secondary.some(translationRequired)||(
   missingTranslations.length>0&&canEdit&&canApproveArticle(user,initial,Boolean(session?.capabilities?.p0ReleaseMode))&&
   (dirty||processing||primary==='approve'||primary==='publish')
 )
 const showMissingTranslations=publicationMissing||missingManualTranslations||!!visibleTranslationNotice&&missingTranslations.length>0
 const readinessId='article-publication-readiness'
 const jumpToTranslation=(item:typeof missingTranslations[number])=>{
   setTab('text');setLang(item.language)
   window.requestAnimationFrame(()=>{
     const root=editorMain.current
     const target=Array.from(root?.querySelectorAll<HTMLElement>('textarea, input')??[]).find(control=>control.getAttribute('aria-label')===t(item.fields[0])&&!control.matches(':disabled'))
       ??root?.querySelector<HTMLElement>('.locale-tabs [aria-pressed="true"]')
     target?.focus()
     target?.scrollIntoView({block:'nearest'})
   })
 }
 const beginAction=(value:ArticleAction)=>{
   if(blocked||dirty||translationRequired(value))return
   act.reset();save.reset();translation.reset();setSubmitError(null);setAction(value);setReleaseKind('');setNote('');setSchedule('');setPostizTargets(initial.status==='scheduled'?undefined:[]);setMoreActions(false)
 }
 const saveChanges=(submit:boolean)=>{
   if(saveBlocked||!canEdit||!dirty||updateDateMissing||writeLock.current)return
   writeLock.current=true
   act.reset();autosave.reset();translation.reset();setSubmitError(null);save.mutate(submit);setMoreActions(false)
 }
 const reloadSaved=async()=>{
   setReloading(true);setReloadError(null)
   try{const saved=await reload();applySaved(saved);save.reset();act.reset();autosave.reset();translation.reset();setSubmitError(null);setAction(null)}
   catch(error){setReloadError(error)}
   finally{setReloading(false)}
 }
 // A known translation can merge into local typing. Other concurrent staff
 // edits still require explicit conflict resolution.
 const translatedRevision=!!translationJob&&isTranslationRevision(initial,incoming,translationJob)
 useEffect(()=>{
   if(!serverChanged||pending||action)return
   if(translatedRevision){
     mergeSaved(incoming,initial);autosave.reset();save.reset();setSubmitError(null);setReloadError(null)
   }else if(!dirty&&!conflict)applySaved(incoming)
 },[serverChanged,incoming,dirty,pending,action,conflict,translatedRevision])
 const refreshedJobs=useRef(new Set<string>())
 useEffect(()=>{
   if(currentJob?.status!=='succeeded'||refreshedJobs.current.has(currentJob.id))return
   refreshedJobs.current.add(currentJob.id)
   void reload().catch(setReloadError)
 },[currentJob?.id,currentJob?.status,reload])
 const guidance:CopyKey|undefined=conflict||serverChanged?'conflict':processing&&manualTakeover?'articleManualEditing':processingUnknown&&!translationJob?'articleProcessingCheck':processing?'articleProcessing':dirty?(primary==='saveAndSubmit'?'articleUnsaved':'articleSaveBeforeApproval'):translating?undefined:primary==='submit'?'articleReadyForReview':primary==='approve'?(translationRequired('approve')?undefined:'articleReadyForApproval'):primary==='publish'?(translationRequired('publish')?undefined:'articleAwaitingPublication'):initial.status==='published'?'articleCurrentPublished':initial.status==='review'||initial.status==='approved'||initial.status==='scheduled'?'articleAwaitingReview':'articleReadOnly'
 const autosaveNeedsAttention=autosaveState==='error'||autosaveState==='conflict'
 const showSavedIndicator=!embedded&&save.isSuccess&&!dirty&&submitError==null
 const showStatus=publicationMissing||!!guidance||autosaveNeedsAttention||updateDateMissing||showSavedIndicator
 const showCompactStatus=publicationMissing||autosaveNeedsAttention||updateDateMissing||guidance==='conflict'||guidance==='articleManualEditing'||guidance==='articleProcessing'||guidance==='articleProcessingCheck'
 const backLabel=t(embedded?'articleWorkspaceBackToday':'back')
 const backLink=<Link to={backTo} search={backSearch} className='back-link' aria-label={backLabel} title={backLabel}><ArrowLeft size={15}/><span>{backLabel}</span></Link>
 const compactTabs={ru:{sources:'Источники',text:'Текст',media:'Медиа и настройки',story:t('storyDevelopment')},kk:{sources:'Дереккөздер',text:'Мәтін',media:'Медиа және баптаулар',story:t('storyDevelopment')},en:{sources:'Sources',text:'Copy',media:'Media & settings',story:t('storyDevelopment')}}[locale]
 const revisionLabel=`${t('revision')} ${initial.revision} · ${formatDate(initial.updatedAt,locale,true)}`
 const readiness=(showMissingTranslations||visibleTranslationNotice)&&<section id={readinessId} className='article-readiness' aria-label={t('publicationReadiness')}>
   {showMissingTranslations&&<><p>{t('completeTranslations')}</p>
    <ul>{missingTranslations.map(item=>{
      const languageLabel=item.language==='kk'?'ҚАЗ':item.language.toUpperCase()
      const missingFields=item.fields.map(field=>t(field)).join(', ')
      return <li key={item.language}>
        <Button type='button' variant='ghost' className='small' aria-label={`${languageLabel} · ${missingFields}`} onClick={()=>jumpToTranslation(item)}>{languageLabel}</Button>
        <span>{missingFields}</span>
      </li>
    })}</ul></>}
   {visibleTranslationNotice&&<div className='article-translation-recovery'>
     <small className='article-translation-notice' role='status'>{t(visibleTranslationNotice)} {t('articleTranslationManual')}</small>
     {user.roles.includes('admin')
       ? <ExternalLink href={applicationUrls.hermes+(visibleTranslationNotice==='articleTranslationNotConfigured'?'/ai':'/jobs')}>{t(visibleTranslationNotice==='articleTranslationNotConfigured'?'ai':'jobs')}</ExternalLink>
       : <small>{t('articleTranslationAskAdmin')}</small>}
   </div>}
 </section>
 const headerActions=<><Badge status={initial.status}/><Button variant='secondary' className='article-version-action' aria-label={t('revisions')} title={t('revisions')} onClick={()=>setHistory(true)}><Clock3 size={15}/><span>{t('revisions')}</span></Button><a className='button secondary article-version-action' aria-label={t('savedStaffPreview')} title={t('savedStaffPreview')} target='_blank' rel='noopener noreferrer' href={`${applicationUrls.web}/${lang}/preview/${encodeURIComponent(article.id)}`}><ExternalIcon size={14}/><span>{t('savedStaffPreview')}</span></a></>
 return <>{embedded?<header className='article-workspace-compact-head'>{backLink}<small className='muted'>{revisionLabel}</small><div className='page-actions'>{headerActions}</div></header>:<>{backLink}<PageHead title={localized(initial.title,locale)||t('untitled')} description={revisionLabel} action={headerActions}/></>}
 {submitError!=null&&<p role='status' className='callout section-spacing'>{t('articleSavedSubmitFailed')}</p>}
 {failure!=null&&<ErrorPanel error={failure}/>} {(conflict||(serverChanged&&(dirty||action)))&&<div className='callout section-spacing'><p>{t('conflict')}</p><Button className='small' variant='secondary' disabled={pending} onClick={()=>void reloadSaved()}>{t('reload')}</Button></div>}
 <div className='editor-tabs segment'>{editorTabs.filter(item=>storyDevelopmentVisible||item.id!=='story').map(item=><button key={item.id} type='button' data-mobile-only={'mobileOnly' in item}
   className={tab===item.id?'active':''} aria-label={t(item.label)} aria-pressed={tab===item.id} onClick={()=>setTab(item.id)}>{embedded?compactTabs[item.id]:t(item.label)}</button>)}</div>
 {tab!=='text'&&readiness}
 <div className='editor-grid' data-live-preview={splitPreview}>
 <aside className='editor-side' data-visible={tab==='sources'}>
   <ArticleSources sources={article.sources ?? []} disabled={editDisabled} onChange={sources=>update('sources',sources)}/>
   <ArticleReviewNotes notes={article.reviewNotes} locale={locale} ecosystem={article.layer==='eco'}/>
   <ArticleResearch articleId={article.id} opportunityIds={article.opportunityIds} researchBrief={article.researchBrief}/>
 </aside>
 <section ref={editorMain} className='panel editor-main' data-visible={tab==='text'||storyTab}>
   <header className='article-editor-toolbar'>
     <h2>{t(storyTab?'storyDevelopment':'body')}</h2>
     <LocaleTabs value={lang} onChange={setLang}/>
     <Button type='button' variant='secondary' className='small' aria-expanded={livePreview}
       aria-controls={livePreview?'article-live-preview':undefined} onClick={togglePreview}>{t('livePreview')}</Button>
   </header>
   {tab==='text'&&readiness}
   <div className={splitPreview?'article-editor-split':undefined}>
     {storyTab ? <div className='form-stack'>
       {canPublishArticle(user, initial) && <ArticleFollowUp article={initial} disabled={pending}/>}
       <ArticleStoryFields guide={article.actionGuide} updates={updates} language={lang} disabled={editDisabled}
         onGuideChange={guide=>update('actionGuide',guide)} onUpdatesChange={items=>update('storyUpdates',items)}/>
     </div>
     : <VisualArticleFields article={article} language={lang} disabled={editDisabled} onTextChange={updateText}
       onMediaChange={value=>{setMedia(value);update('media',value)}} onMediaFocus={()=>{
         if(embedded||window.matchMedia('(max-width:1000px)').matches)setTab('media')
         window.requestAnimationFrame(()=>mediaPanel.current?.scrollIntoView({block:'start'}))
       }}/>}
     {splitPreview&&<ArticleLivePreview article={article} language={lang} label={t('livePreview')} publicWebsite={applicationUrls.web}/>}
   </div>
 </section>
 <aside ref={mediaPanel} className='editor-side editor-media' data-visible={tab==='media'}><section className='panel'><h2>{t('media')}</h2><ArticleCoverPreview media={media} photo={cover} language={locale}/><div className='form-stack'><Field label={t('credit')}><input disabled={editDisabled} value={media.credit} onChange={e=>{const next={...media,credit:e.target.value};setMedia(next);if(media.url)update('media',next)}}/></Field><Field label={t('rights')} hint={t('rightsHint')}><input disabled={editDisabled} value={media.rights} onChange={e=>{const next={...media,rights:e.target.value};setMedia(next);if(media.url)update('media',next)}}/></Field><Field label={t('caption')}><input disabled={editDisabled} value={media.caption} onChange={e=>{const next={...media,caption:e.target.value};setMedia(next);if(media.url)update('media',next)}}/></Field><Field label={t('upload')} hint={t('uploadHint')}><input className='upload-input' type='file' accept='image/jpeg,image/png,image/webp,image/gif' disabled={editDisabled||!media.credit.trim()||!media.rights.trim()||upload.isPending} onChange={e=>{const file=e.target.files?.[0];if(file)upload.mutate(file)}}/></Field>{upload.error&&<ErrorPanel error={upload.error}/>}</div></section>
 <ArticlePhotosPanel photos={article.photos ?? []} cover={cover} language={locale}
   disabled={editDisabled} onChange={photos=>update('photos',photos)}/>
 <section className='panel'><h2>{t('settings')}</h2><div className='form-stack'><Field label={t('layer')}><select disabled={editDisabled} value={article.layer} onChange={e=>update('layer',e.target.value)}><option value='world'>{t('world')}</option><option value='eco'>{t('eco')}</option></select></Field><Field label={t('topic')}><select disabled={editDisabled} value={article.categoryId} onChange={e=>update('categoryId',e.target.value)}><option value=''>{t('select')}</option><CategorySelectOptions items={categories.data?.items??[]}/></select></Field><Field label={t('author')}><select disabled={editDisabled} value={article.authorId} onChange={e=>update('authorId',e.target.value)}><option value=''>{t('select')}</option>{authors.data?.items.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field><Field label={t('editor')}><select disabled={editDisabled} value={(article as Article&{editorId?:string}).editorId||''} onChange={e=>update('editorId',e.target.value)}><option value=''>{t('select')}</option>{staff.data?.items.filter(u=>u.roles.includes('chief_editor')||(u.roles.includes('editor')&&u.verticals.includes(article.categoryId))).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></Field><Field label={t('region')}><input disabled={editDisabled} value={article.region} onChange={e=>update('region',e.target.value)}/></Field><Field label={t('tags')}><input disabled={editDisabled} value={article.tags?.join(', ')||''} onChange={e=>update('tags',csv(e.target.value))}/></Field><Field label={t('slug')} hint={initial.storySlug?t('storySlugLocked'):undefined}><input disabled={editDisabled||!!initial.storySlug} value={article.slug} onChange={e=>update('slug',e.target.value)}/></Field></div></section></aside></div>
 {(canEdit||user.roles.includes('admin'))&&<PostizDeliveries articleId={initial.id}/>}
 <footer className='editor-controls article-workspace-controls'>
   <div className='article-workspace-status' data-guidance={guidance} data-compact-status={showCompactStatus} hidden={!showStatus}>
     {guidance&&<><strong>{t('articleNextStep')}</strong>
     <p aria-live='polite'>{t(guidance)}</p></>}
     <small role={autosaveNeedsAttention?'status':undefined} data-testid='article-autosave-status' data-state={autosaveState} className='article-autosave-status' hidden={!autosaveNeedsAttention}>
       {autosaveNeedsAttention&&t(autosaveState==='error'?'articleAutosaveFailed':'articleAutosaveConflict')}
     </small>
     {updateDateMissing&&<small id='story-update-date-required' className='muted'>{t('storyUpdateDateRequired')}</small>}
     {showSavedIndicator&&<SavedIndicator/>}
     {publicationMissing&&<button type='button' className='text-button article-readiness-jump' onClick={()=>jumpToTranslation(missingTranslations[0])}>
       {t('completeTranslations')}
     </button>}
   </div>
   <div className='article-workspace-actions'>
     {autosaveState==='error'&&canStartAutosave&&<Button type='button' variant='secondary' onClick={()=>{autosave.reset();startAutosave()}}>{t('articleAutosaveRetry')}</Button>}
     {aiBusy&&(!!jobs.error||reloadError!=null)&&<Button type='button' variant='secondary' disabled={jobs.isFetching||pending} onClick={()=>reloadError!=null?void reloadSaved():void jobs.refetch()}>{t('articleRetryProcessing')}</Button>}
     {processing&&canEdit&&!manualTakeover&&<Button type='button' variant='secondary' disabled={pending||serverChanged||conflict} onClick={()=>setConfirmTakeover(true)}>{t('articleManualTakeover')}</Button>}
     {workflow.secondary.length>0&&<div className='article-more-actions'>
       <Button type='button' variant='secondary' aria-expanded={moreActions} aria-controls='article-action-menu' onClick={()=>setMoreActions(value=>!value)}>{t('articleMoreActions')}<ChevronDown size={14}/></Button>
       {moreActions&&<div className='article-action-menu' id='article-action-menu'>
         {workflow.secondary.map(value=><Button key={value} type='button' variant={value==='reject'||value==='unpublish'?'danger':'secondary'}
           disabled={dirty||blocked||translationRequired(value)} aria-describedby={translationRequired(value)?readinessId:undefined} onClick={()=>beginAction(value)}>{actionLabel(value)}</Button>)}
       </div>}
     </div>}
     {primary==='save'||primary==='saveAndSubmit'
       ? <Button type='button' disabled={saveBlocked||updateDateMissing} aria-describedby={updateDateMissing?'story-update-date-required':undefined} onClick={()=>saveChanges(primary==='saveAndSubmit')}>
           <Save size={14}/>{save.isPending?t('saving'):t(primary==='save'?'save':'articleSaveAndSubmit')}
         </Button>
       : primary&&<Button type='button' disabled={blocked||translationRequired(primary)} aria-describedby={translationRequired(primary)?readinessId:undefined} onClick={()=>beginAction(primary)}>{actionLabel(primary)}</Button>}
     {!embedded&&!dirty&&canEdit&&primary!=='save'&&primary!=='saveAndSubmit'&&<Button type='button' variant='ghost' disabled>{t('save')}</Button>}
   </div>
 </footer>
 {confirmTakeover&&<Modal title={t('articleManualTakeover')} onClose={()=>setConfirmTakeover(false)}>
   <p>{t('articleManualTakeoverConfirm')}</p>
   <div className='form-actions'>
     <Button type='button' variant='secondary' onClick={()=>setConfirmTakeover(false)}>{t('cancel')}</Button>
     <Button type='button' disabled={!processing||!canEdit||pending||serverChanged||conflict} onClick={()=>{setManualTakeover(true);setConfirmTakeover(false)}}>{t('articleManualTakeover')}</Button>
   </div>
 </Modal>}
 {navigation.status==='blocked'&&<Modal title={t('articleUnsavedDialogTitle')} onClose={navigation.reset} disablePointerDismissal>
   <p className='panel-description'>{t(autosave.isPending?'articleNavigationSaving':dirty?'articleUnsavedDialogBody':'articleNavigationSaved')}</p>
   <div className='form-actions'><Button type='button' variant='secondary' onClick={navigation.reset}>{t('articleStay')}</Button><Button type='button' variant='danger' onClick={navigation.proceed}>{t('articleLeaveWithoutSaving')}</Button></div>
 </Modal>}
 {!wide&&livePreview&&<Modal title={t('livePreview')} onClose={togglePreview} wide>
   <ArticleLivePreview article={article} language={lang} label={t('livePreview')} publicWebsite={applicationUrls.web}/>
 </Modal>}
 {history&&<RevisionCompare article={article} onClose={()=>setHistory(false)}/>} {action&&<Modal title={t(action==='rework'?'requestRework':action)} onClose={()=>setAction(null)}><form className='form-stack' onSubmit={e=>{e.preventDefault();if(!blocked&&!dirty&&!translationRequired(action)&&!writeLock.current&&(primary===action||workflow.secondary.includes(action))){writeLock.current=true;act.mutate()}}}>{(action==='publish'||action==='schedule')&&<PublicationPostizOptions article={initial} value={postizTargets} onChange={setPostizTargets}/>}
 {action==='schedule'&&<Field label={t('scheduledAt')} hint={t('scheduleHint')}><input required type='datetime-local' min={new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)} value={schedule} onChange={e=>setSchedule(e.target.value)}/></Field>}<ReleaseKindField visible={releaseChoice} withdrawal={action==='unpublish'} value={releaseKind} onChange={setReleaseKind}/><Field label={t((action==='publish'||action==='schedule')&&initial.publishedRevision?'correctionNote':'note')} hint={(action==='publish'||action==='schedule')&&initial.publishedRevision?t('correctionHelp'):undefined}><textarea required={releaseChoice||action==='rework'||action==='reject'} value={note} placeholder={t('noteHint')} onChange={e=>setNote(e.target.value)}/></Field>{act.error&&<ErrorPanel error={act.error}/>} {serverChanged&&<p className='callout'>{t('conflict')}</p>}<div className='form-actions'><Button variant='secondary' type='button' onClick={()=>setAction(null)}>{t('cancel')}</Button><Button disabled={blocked||dirty||translationRequired(action)||!(primary===action||workflow.secondary.includes(action))} aria-describedby={translationRequired(action)?readinessId:undefined}>{actionLabel(action)}</Button></div></form></Modal>}</>
}



