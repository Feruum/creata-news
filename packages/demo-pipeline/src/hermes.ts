import type { Article, BankSubmission, Job, ResearchBrief, Source, Story } from '@creata/contracts'
import { clone, fail, find, list, localized, pick, requireRole, validUrl, type Body, type Context, type DemoState, type DemoStory } from './model'
import { canEdit, createArticle, publishArticle, remember, storyPermalinkConflicts, storyPermalinkMessage } from './editorial'
import { isFollowableStory } from './story-content'

const phases=['classification','research','draft','review'] as const
const active=(j:Job)=>['queued','running'].includes(j.status)
export function enqueue(c:Context,kind:Job['kind'],payload:Body):Job {
 const existing=c.state.jobs.find(j=>j.kind===kind&&active(j)&&((payload.articleId&&j.payload.articleId===payload.articleId)||(payload.sourceId&&j.payload.sourceId===payload.sourceId)||(!payload.sourceId&&payload.url&&j.payload.url===payload.url)))
 if(existing)return existing
 const job:Job={id:c.id('job'),kind,status:'queued',payload:{...clone(payload),simulated:true},attempts:1,createdAt:c.iso,updatedAt:c.iso,progress:{phase:kind==='draft'||kind==='rework'?'classification':kind,status:'queued',updatedAt:c.iso},checkpoints:{}}
 c.state.jobs.unshift(job);c.audit('job_queued',job.id,{kind,simulated:true});return job
}
function researchFor(article:Article,story?:Story):ResearchBrief {const refs=article.sources;return {facts:refs.map(source=>({claim:story?.text?.slice(0,200)||article.lead.ru||'Демонстрационный материал: факт требует редакционной проверки.',sourceUrls:[source.url],numbers:[],dates:[]})),conflicts:[],singleSourceClaims:refs.length<2?['Демонстрация: материал основан на одном источнике. Проверьте его перед реальной публикацией.']:[],retrievedEvidence:story?.evidence?.map(e=>clone(e))??refs.map(source=>({...source,text:article.lead.ru||'Локально подготовленная демонстрационная выдержка; внешний сайт не запрашивался.'})),unavailableSources:[]}}
function finishDraft(c:Context,j:Job) {
 const article=c.state.articles.find(a=>a.id===j.payload.articleId);if(!article){j.status='failed';j.error='Материал для задания отсутствует';return}
 if(j.payload.baseRevision!==undefined&&article.revision!==j.payload.baseRevision){j.status='failed';j.error='Материал изменён после запуска Hermes. Обновления сохранены; повторный запуск требует новой редакции.';return}
 const story=c.state.stories.find(s=>s.id===j.payload.storyId);const sample=c.state.articles.find(a=>a.status==='published'&&a.categoryId===article.categoryId)??Object.values(c.state.publications)[0]
 const base=sample??article;const note=String(j.payload.note??'');const simulated=localized('Демонстрационный черновик Hermes. Тексты и исследования смоделированы локально; проверьте факты в первоисточниках.','Hermes демо қолжазбасы. Мәтіндер мен зерттеу жергілікті үлгіленген; деректерді түпнұсқадан тексеріңіз.','Hermes demo draft. Text and research are simulated locally; verify every claim against the original sources.')
 if(j.kind==='rework')article.body={ru:`${article.body.ru}\n\nРедакционная доработка (демо): ${note}\n${simulated.ru}`,kk:`${article.body.kk}\n\nРедакторлық түзету (демо): ${note}\n${simulated.kk}`,en:`${article.body.en}\n\nEditorial revision (demo): ${note}\n${simulated.en}`}
 else {article.lead=clone(base.lead);article.body={ru:`${base.body.ru}\n\n${simulated.ru}`,kk:`${base.body.kk||base.lead.kk}\n\n${simulated.kk}`,en:`${base.body.en||base.lead.en}\n\n${simulated.en}`};article.summary=clone(base.summary);article.actions=localized('Изучите первоисточник, проверьте условия и сохраните связанные возможности.','Түпнұсқаны қарап, шарттарын тексеріп, байланысты мүмкіндіктерді сақтаңыз.','Read the original source, check eligibility and save the related opportunities.')}
 if(!article.sources.length)article.sources=clone(story?.sources?.length?story.sources:base.sources)
 if(!article.media)article.media=clone(base.media);article.author=c.state.authors.find(a=>a.id===article.authorId)??c.state.authors[0];article.researchBrief=researchFor(article,story);article.opportunityIds=c.state.opportunities.filter(o=>o.status==='approved'&&(!o.categoryId||o.categoryId===article.categoryId)).map(o=>o.id);article.reviewNotes=[...article.reviewNotes,'Демо Hermes: перед реальной публикацией требуется проверка редактора.'];article.status='review';article.revision++;article.approvedRevision=undefined
 if(j.payload.graphic||article.format==='graphic'){article.format='graphic';article.graphic={type:'bar',unit:'demo index',period:'2024–2026 · simulated',sourceUrl:article.sources[0]?.url||'https://example.org',sourceName:'Demo · unverified',methodology:localized('Данные сгенерированы для демонстрации интерфейса; они не отражают реальную статистику.','Көрсеткіштер интерфейс демонстрациясы үшін жасалған.','Values are generated for the demo interface and do not represent real statistics.'),verified:false,labels:['2024','2025','2026'].map(x=>localized(x)),series:[{name:localized('Демонстрационный ряд','Демо қатар','Demo series'),values:[24,42,61]}]}}
 remember(c,article,note);j.result={articleId:article.id,article:clone(article),simulated:true,costUsd:0.0042};j.checkpoints??={};j.checkpoints.research={status:'succeeded',output:clone(article.researchBrief) as unknown as Body,completedAt:c.iso};j.checkpoints.draft={status:'succeeded',output:{articleId:article.id,locales:['ru','kk','en'],simulated:true},completedAt:c.iso};j.checkpoints.review={status:'succeeded',output:{reviewNotes:article.reviewNotes,humanApprovalRequired:true,simulated:true},completedAt:c.iso};c.state.settings.ai.spentTodayUsd=Number((c.state.settings.ai.spentTodayUsd+0.0042).toFixed(6))
}
function finishCollect(c:Context,j:Job) {
 const source=c.state.sources.find(s=>s.id===j.payload.sourceId)??(j.payload.source as Source|undefined);const url=String(j.payload.url??source?.url??'');if(!url){j.status='failed';j.error='Источник удалён. Создайте новое задание.';return}
 const existing=c.state.stories.filter(s=>s.url===url);if(existing.length){j.result={storyIds:existing.map(s=>s.id),collected:0,existing:true,simulated:true};return}
 const sample=Object.values(c.state.publications).find(a=>a.categoryId===source?.topics[0])??Object.values(c.state.publications)[0];const topic=String((j.payload.topics as string[]|undefined)?.[0]??source?.topics[0]??sample?.categoryId??c.state.categories[0]?.id??'ai');const title=sample?`${sample.title.ru} · демо-сюжет`:`Демо-сюжет: ${new URL(url).hostname}`
 const story:Story={id:`demo-collected-${j.id}`,title,text:`Демонстрационный сбор по ссылке ${url}. Внешний сайт не запрашивался.\n\n${sample?.lead.ru??'Редактор проверит первоисточник, контекст и пользу материала для аудитории.'}`,url,sourceId:source?.id??'manual',sourceType:source?.type??'manual',locale:(j.payload.locale as Story['locale'])??source?.locale??'ru',categoryId:topic,region:sample?.region??'KZ',tags:clone(sample?.tags??['demo']),score:87,reason:'Демо-оценка 87/100: релевантная рубрика, источник и практическая польза. Оценка смоделирована.',status:'classified',sources:[{url,title:source?.name??new URL(url).hostname}],createdAt:c.iso,evidence:[{url,title:source?.name??title,text:'Локально подготовленная демо-выдержка. Реальный сбор и проверка источника не выполнялись.',sourceId:source?.id}]};c.state.stories.unshift(story);j.result={storyIds:[story.id],collected:1,simulated:true};j.checkpoints={classification:{status:'succeeded',output:{score:story.score,categoryId:topic,reason:story.reason,simulated:true},completedAt:c.iso}}
}
/** Project elapsed jobs from persisted inputs. Readers never write or emit events. */
export function advanceJobs(c:Context) {
 for(const j of [...c.state.jobs].reverse()) {
  if(!active(j))continue
  const elapsed=Math.max(0,c.time-Date.parse(j.updatedAt));const start=Date.parse(j.updatedAt)
  if(elapsed<1000)continue
  j.status='running';const isDraft=['draft','rework'].includes(j.kind);const phase=isDraft?phases[Math.min(3,Math.floor(elapsed/2500))]:j.kind;j.progress={phase,status:'running',updatedAt:new Date(Math.min(c.time,start+10000)).toISOString()};j.checkpoints??={}
  if(isDraft){for(let index=0;index<4;index++){if(elapsed<index*2500)continue;const name=phases[index];j.checkpoints[name]={status:elapsed>=(index+1)*2500?'succeeded':'running',output:{simulated:true,...(name==='classification'?{score:87,reason:'Демонстрационная классификация',categoryId:c.state.articles.find(a=>a.id===j.payload.articleId)?.categoryId}:{})},usage:[{reservationId:`demo:${j.id}:${name}`,costUsd:0.00105,inputTokens:900,outputTokens:240}],updatedAt:new Date(start+index*2500).toISOString()}}}
  if(elapsed<10000)continue
  const completed=new Date(start+10000).toISOString();const completedContext={...c,iso:completed};j.status='succeeded'
  if(isDraft)finishDraft(completedContext,j);else if(j.kind==='collect')finishCollect(completedContext,j);else j.result={simulated:true,reachable:true,message:'Демонстрационная проверка: формат ссылки принят. Сеть не использовалась.'}
  j.progress={phase:isDraft?'review':j.kind,status:j.status,updatedAt:completed};j.updatedAt=completed
  const source=c.state.sources.find(s=>s.id===j.payload.sourceId);if(source){source.lastRunAt=completed;source.nextRunAt=new Date(start+10000+source.intervalMinutes*60000).toISOString();source.lastError=j.error}
 }
 for(const a of c.state.articles){
  if(a.scheduledAt&&Date.parse(a.scheduledAt)<=c.time&&a.status==='scheduled'&&a.approvedRevision===a.revision){
   const scheduled={...c,iso:a.scheduledAt}
   if(storyPermalinkConflicts(c,a)){
    a.status='review'
    a.approvedRevision=undefined
    a.scheduledAt=undefined
    a.reviewNotes=[...a.reviewNotes,storyPermalinkMessage]
    remember(scheduled,a)
    continue
   }
   if(a.storyUpdates?.length)a.updatedAt=scheduled.iso
   publishArticle(scheduled,a)
   if(isFollowableStory(a))remember(scheduled,a)
  }
 }
}
function sourceValid(body:Body) {if(body.trust!==undefined&&!['unreviewed','trusted','restricted'].includes(body.trust))fail(400,'Invalid source trust');if(body.trust==='restricted'&&body.active)fail(400,'Restricted source must be inactive');if(body.region!==undefined&&(typeof body.region!=='string'||[...body.region.trim()].length>100))fail(400,'Invalid source region');if(typeof body.region==='string')body.region=body.region.trim();if(!String(body.name??'').trim())fail(400,'Укажите название источника');validUrl(body.url);if(!['rss','website','telegram'].includes(body.type))fail(400,'Неизвестный тип источника');if(body.type==='telegram'&&!['t.me','telegram.me'].includes(new URL(body.url).hostname))fail(400,'Используйте публичную ссылку t.me');if(!Number.isInteger(body.intervalMinutes)||body.intervalMinutes<15||body.intervalMinutes>1440)fail(400,'Интервал должен быть от 15 до 1440 минут')}
const storyVersion=(story:DemoStory)=>story.updatedAt??story.createdAt
function touchStory(c:Context,story:DemoStory) {story.updatedAt=new Date(Math.max(c.time,Date.parse(storyVersion(story))+1)).toISOString()}
function splitEvidence<T extends {url:string}>(left:T[],right:T[],beforeLeft:T[],beforeRight:T[]) {
 const originalLeft=new Set(beforeLeft.map(item=>item.url)),originalRight=new Set(beforeRight.map(item=>item.url));const kept=left.filter(item=>!originalRight.has(item.url)||originalLeft.has(item.url)),donor=left.filter(item=>originalRight.has(item.url)&&!originalLeft.has(item.url));return {left:kept,right:[...right,...donor.filter(item=>!right.some(x=>x.url===item.url))]}
}
function evidence(s:DemoState,id:string) {const story=find(s.stories,id);return {story,rawItems:(story.evidence??[]).map((e,i)=>({id:`${id}:raw:${i}`,...e})),linkedArticleIds:s.jobs.filter(j=>j.payload.storyId===id).map(j=>String(j.payload.articleId)).filter(Boolean),version:storyVersion(story)}}
const intakeRoles=['author','editor','chief_editor']
const stopped=(j:Job)=>['failed','not_configured','cancelled'].includes(j.status)
type ManualSource=Source&{oneoff:true;singlePage:true;createdBy:string}
function manualSource(j:Job,userId:string):ManualSource|undefined {
 const source=j.payload.source as ManualSource|undefined
 return j.kind==='collect'&&j.payload.actorId===userId&&source?.oneoff===true&&source.singlePage===true&&source.createdBy===userId?source:undefined
}
function manualUrl(input:unknown) {
 const u=new URL(validUrl(input))
 u.hash=''
 for(const key of [...u.searchParams.keys()])if(key.toLowerCase().startsWith('utm_')||key==='fbclid'||key==='gclid')u.searchParams.delete(key)
 u.searchParams.sort()
 return u.href
}
function activeSubmission(c:Context,url:string,locale:string,topics:unknown[]) {
 return c.state.jobs.find(j=>{const source=manualSource(j,c.state.session.user!.id);return source&&source.url===url&&source.locale===locale&&JSON.stringify(source.topics)===JSON.stringify(topics)&&active(j)})
}
function canDraft(c:Context,story:Story) {
 const user=c.state.session.user!
 return user.roles.includes('chief_editor')||user.roles.includes('author')||user.roles.includes('editor')&&user.verticals.includes(story.categoryId||'ai')
}
function canonicalStory(s:DemoState,id:string) {
 const visited=new Set<string>()
 while(!visited.has(id)) {
  visited.add(id)
  const story=s.stories.find(item=>item.id===id)
  if(!story)return undefined
  if(!story.mergedInto)return story.status==='merged'?undefined:story
  id=story.mergedInto
 }
}
function submissionReceipt(c:Context,j:Job,source:ManualSource):BankSubmission {
 const receipt:BankSubmission={id:j.id,url:source.url,createdAt:j.createdAt,updatedAt:j.updatedAt,state:j.status==='succeeded'?'no_result':j.status,canRetry:stopped(j)}
 if(j.status!=='succeeded')return receipt
 const ids=Array.isArray(j.result?.storyIds)?[...new Set(j.result.storyIds.filter((id):id is string=>typeof id==='string'))]:[]
 const stories=new Map<string,DemoStory>()
 let unresolved=0
 for(const id of ids) {
  const story=canonicalStory(c.state,id)
  if(story)stories.set(story.id,story)
  else unresolved++
 }
 if(stories.size+unresolved>1)return {...receipt,state:'multiple'}
 const story=[...stories.values()][0]
 if(!story)return receipt
 const allIds=new Set([story.id,...(story.mergedStoryIds??[])])
 const linked=new Set(c.state.jobs.filter(j=>allIds.has(String(j.payload.storyId))&&typeof j.payload.articleId==='string').map(j=>String(j.payload.articleId)))
 if(linked.size>1)return {...receipt,state:'multiple'}
 if(linked.size===1) {
  const a=c.state.articles.find(a=>a.id===[...linked][0])
  if(!a||!canEdit(c,a)&&!c.state.session.user!.roles.includes('admin'))return {...receipt,state:'restricted'}
  const writing=['writing','rework'].includes(a.status)
  const draftJob=c.state.jobs.find(j=>['draft','rework'].includes(j.kind)&&j.payload.articleId===a.id&&j.payload.baseRevision===a.revision)
  const state=writing&&draftJob?(active(draftJob)?'drafting':stopped(draftJob)?'draft_failed':'article'):'article'
  return {...receipt,state,storyId:story.id,articleId:a.id,format:a.format==='graphic'?'graphic':'article',title:a.title[c.state.session.user!.locale]||a.title.ru,updatedAt:[receipt.updatedAt,story.updatedAt??story.createdAt,a.updatedAt,draftJob?.updatedAt??''].sort().at(-1)!}
 }
 // The browser demo already models the completed classification in the
 // collect job itself, even for seeded stories marked 'new' in older storage.
 // Unlike the live score-threshold pipeline, the simulated collection leaves
 // the story ready for the next explicit demo draft action.
 if(!story.categoryId||!(story.status==='classified'||story.status==='new'&&story.score>0)) {
  const classification=c.state.jobs.find(j=>j.kind==='classify'&&j.payload.storyId===story.id)
  return {...receipt,state:classification&&active(classification)?'classifying':'selection_failed'}
 }
 if(!canDraft(c,story))return {...receipt,state:'restricted'}
 return {...receipt,state:'ready',storyId:story.id,title:story.title,updatedAt:[receipt.updatedAt,story.updatedAt??story.createdAt].sort().at(-1)!}
}
function manualSubmissions(c:Context,method:string,path:string[]) {
 requireRole(c.state,intakeRoles)
 const userId=c.state.session.user!.id
 if(method==='GET')return list(c.state.jobs.filter(j=>manualSource(j,userId)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,20).map(j=>submissionReceipt(c,j,manualSource(j,userId)!)))
 const j=c.state.jobs.find(j=>j.id===path[3]&&manualSource(j,userId))
 if(!j)fail(404,'Заявка не найдена')
 const source=manualSource(j,userId)!
 if(!stopped(j))fail(409,'Повторить можно только остановленный сбор')
 if(activeSubmission(c,source.url,source.locale,source.topics))fail(409,'Эта ссылка уже собирается')
 j.status='queued';j.attempts=0;j.error=undefined;j.updatedAt=c.iso;j.progress={phase:'collect',status:'queued',updatedAt:c.iso}
 c.audit('bank.collect.retry',j.id)
 return submissionReceipt(c,j,source)
}
function queueManual(c:Context,body:Body) {
 requireRole(c.state,intakeRoles)
 const user=c.state.session.user!,url=manualUrl(body.url),locale=body.locale||user.locale
 if(!['ru','kk','en'].includes(locale))fail(400,'Неподдерживаемый язык источника')
 const topics=Array.isArray(body.topics)?body.topics:[]
 if(topics.length>12)fail(400,'Слишком много тем источника')
 const existing=activeSubmission(c,url,locale,topics)
 if(existing)return existing
 const source:ManualSource={id:c.id('source'),name:'Editorial link · '+new URL(url).hostname,type:'website',url,locale,topics,intervalMinutes:1440,active:false,oneoff:true,singlePage:true,createdBy:user.id}
 // Retain the one-off source snapshot inside the persisted job; it is not a scheduled demo source.
 return enqueue(c,'collect',{sourceId:source.id,source,actorId:user.id,url,locale,topics})
}

export function hermes(c:Context,method:string,p:string[],body:Body):unknown|undefined {
 if(p[0]!=='admin')return;const s=c.state
 if(p[1]==='sources') {
  if(method==='GET'&&p.length===2)return list(s.sources)
  if(method==='POST'&&p.length===2){requireRole(s,['admin','chief_editor','editor']);const source:Source={id:c.id('source'),name:'',url:'',type:'rss',intervalMinutes:30,locale:'ru',topics:[],active:true,region:'',trust:'unreviewed',...pick(body,['name','type','url','locale','topics','intervalMinutes','active','region','trust'])};sourceValid(source);s.sources.push(source);c.audit('source_created',source.id);return source}
  if(p[2]){const source=find(s.sources,p[2]);if(method==='PATCH'&&p.length===3){requireRole(s,['admin','chief_editor','editor']);const updated={...source,...pick(body,['name','type','url','locale','topics','intervalMinutes','active','region','trust'])};sourceValid(updated);Object.assign(source,updated);c.audit('source_updated',source.id);return source}if(method==='DELETE'&&p.length===3){requireRole(s,['admin','chief_editor']);s.sources=s.sources.filter(x=>x.id!==source.id);s.deleted.push(`sources:${source.id}`);c.audit('source_deleted',source.id);return {deleted:true}}if(method==='POST'&&['run','check','test'].includes(p[3])){requireRole(s,['admin','chief_editor','editor']);if(source.trust==='restricted')fail(403,'Restricted source');return enqueue(c,p[3]==='run'?'collect':'check',{sourceId:source.id,source:clone(source),locale:source.locale,topics:source.topics})}}
 }
 if(['jobs','runs'].includes(p[1])) {
  requireRole(s,['admin'])
  if(method==='GET'&&p.length===2)return list(p[1]==='runs'?s.jobs.filter(j=>['check','collect'].includes(j.kind)):s.jobs)
  if(p[2]){const j=find(s.jobs,p[2]);if(method==='GET'&&p.length===3)return j;if(method==='POST'&&p[3]==='retry'){requireRole(s,['admin','chief_editor','editor']);if(['queued','running','succeeded'].includes(j.status))return j;j.status='queued';j.attempts++;j.error=undefined;j.updatedAt=c.iso;j.progress={phase:j.kind,status:'queued',updatedAt:c.iso};j.checkpoints={};c.audit('job_retried',j.id);return j}if(method==='POST'&&p[3]==='cancel'){requireRole(s,['admin','chief_editor','editor']);if(active(j)){j.status='cancelled';j.updatedAt=c.iso;j.progress={phase:j.kind,status:'cancelled',updatedAt:c.iso};c.audit('job_cancelled',j.id)}return j}if(method==='POST'&&p[3]==='fail'){requireRole(s,['admin','chief_editor']);if(active(j)){j.status='failed';j.error=String(body.error||'Демонстрационная ошибка, созданная редактором');j.updatedAt=c.iso;c.audit('job_demo_failed',j.id)}return j}}
 }
 if(p[1]!=='bank')return
 if(method==='GET'&&p.length===2)return list(s.stories.filter(story=>story.status!=='merged'))
 if(method==='POST'&&p[2]==='collect')return queueManual(c,body)
 if(p[2]==='submissions')return manualSubmissions(c,method,p)
 if(method==='GET'&&p[2]==='similar'){const items=[];const stories=s.stories.filter(s=>s.status!=='merged');for(let i=0;i<stories.length;i++)for(let j=i+1;j<stories.length;j++){const l=stories[i],r=stories[j];if(l.categoryId===r.categoryId||l.sources.some(x=>r.sources.some(y=>x.url===y.url)))items.push({leftId:l.id,rightId:r.id,leftTitle:l.title,rightTitle:r.title,leftUpdatedAt:evidence(s,l.id).version,rightUpdatedAt:evidence(s,r.id).version,score:l.url===r.url?0.94:0.76,reasons:['Демо: совпадает рубрика или ссылка на источник']})}return list(items)}
 if(p[2]==='merges'){
  if(method==='GET'&&p.length===3)return list(s.merges)
  if(method==='POST'&&['undo','split'].includes(p[4])){
   requireRole(s,['admin','chief_editor','editor']);const merge=find(s.merges,p[3]);const left=find(s.stories,merge.leftId),right=find(s.stories,merge.rightId)
   if(merge.status!=='merged'||left.status==='merged'||left.mergedInto||right.status!=='merged'||right.mergedInto&&right.mergedInto!==left.id)fail(409,'Объединение изменилось. Обновите сравнение.')
   if(p[4]==='split'&&(body.expectedLeftVersion!==storyVersion(left)||body.expectedRightVersion!==storyVersion(right)))fail(409,'Сюжеты изменились. Обновите сравнение.')
   if(p[4]==='undo'&&(merge.afterLeftVersion&&merge.afterLeftVersion!==storyVersion(left)||merge.afterRightVersion&&merge.afterRightVersion!==storyVersion(right)))fail(409,'После объединения сюжеты изменились. Используйте разделение с сохранением изменений.')
   // Return donor-only evidence to the donor while retaining evidence added later.
   const sources=splitEvidence(left.sources,right.sources,merge.leftBefore.sources,merge.rightBefore.sources);left.sources=sources.left;right.sources=sources.right
   const proofs=splitEvidence(left.evidence??[],right.evidence??[],merge.leftBefore.evidence??[],merge.rightBefore.evidence??[]);left.evidence=proofs.left;right.evidence=proofs.right
   left.mergedStoryIds=(left.mergedStoryIds??[]).filter(id=>id!==right.id&&!(merge.rightBefore.mergedStoryIds??[]).includes(id));delete right.mergedInto;right.status=merge.rightBefore.status;touchStory(c,left);touchStory(c,right);merge.status=p[4]==='split'?'split':'undone';c.audit(`stories_${merge.status}`,merge.id);return merge
  }
 }
 if(!p[2])return
 const story=find(s.stories,p[2]);
 if(method==='PATCH'&&p[3]==='classification'){
  requireRole(s,['admin','chief_editor','editor'])
  const user=s.session.user!, category=String(body.categoryId??''),region=String(body.region??'').trim()
  if(!user.roles.some(role=>role==='admin'||role==='chief_editor')&&(!user.verticals.includes(story.categoryId??'')||!user.verticals.includes(category)))fail(403,'Classification access denied')
  if(body.expectedUpdatedAt!==storyVersion(story)||story.mergedInto||story.articleId||story.graphicId||story.linkedArticleIds?.length||story.status==='drafted')fail(409,'Story changed or already promoted')
  if(!region||[...region].length>100||!s.categories.some(item=>item.id===category))fail(400,'Invalid classification')
  story.categoryId=category;story.region=region;story.classificationSource='manual';touchStory(c,story);c.audit('story.classification',story.id);return story
 }
if(method==='GET'&&p[3]==='evidence')return evidence(s,story.id)
 if(method==='POST'&&['draft','graphic'].includes(p[3])) {requireRole(s,['chief_editor','editor','author','admin']);if(story.status==='merged'||story.mergedInto)fail(409,'Сюжет объединён. Откройте основной сюжет.');const existing=s.jobs.find(j=>j.payload.storyId===story.id&&Boolean(j.payload.graphic)===(p[3]==='graphic'));if(existing&&s.articles.some(a=>a.id===existing.payload.articleId)){const article=find(s.articles,String(existing.payload.articleId));if(!canEdit(c,article))fail(403,'Недостаточно прав');return article}if(!canDraft(c,story))fail(403,'Недостаточно прав');const sample=Object.values(s.publications).find(a=>a.categoryId===story.categoryId)??Object.values(s.publications)[0];const a=createArticle(c,{title:sample?.title??localized(story.title,'Демо сюжет: '+story.title,'Demo story: '+story.title),categoryId:story.categoryId,region:story.region,tags:story.tags,sources:story.sources,media:sample?.media,format:p[3]==='graphic'?'graphic':'article'});a.status='writing';enqueue(c,'draft',{articleId:a.id,baseRevision:a.revision,storyId:story.id,story:clone(story),graphic:p[3]==='graphic'});story.status='drafted';touchStory(c,story);return a}
 if(method==='POST'&&p[3]==='merge'){
  requireRole(s,['admin','chief_editor','editor']);const other=find(s.stories,body.otherId);if(other.id===story.id)fail(400,'Выберите два разных сюжета');if(story.status==='merged'||other.status==='merged'||story.mergedInto||other.mergedInto||body.expectedUpdatedAt!==storyVersion(story)||body.otherExpectedUpdatedAt!==storyVersion(other))fail(409,'Сюжеты изменились. Обновите сравнение.')
  const merge={id:c.id('merge'),leftId:story.id,rightId:other.id,status:'merged',createdAt:c.iso,leftBefore:clone(story),rightBefore:clone(other),afterLeftVersion:'',afterRightVersion:''};s.merges.unshift(merge);story.sources=[...story.sources,...other.sources.filter(x=>!story.sources.some(y=>y.url===x.url))];story.evidence=[...(story.evidence??[]),...(other.evidence??[])];story.mergedStoryIds=[...new Set([...(story.mergedStoryIds??[]),other.id,...(other.mergedStoryIds??[])])];other.status='merged';other.mergedInto=story.id;touchStory(c,story);touchStory(c,other);merge.afterLeftVersion=storyVersion(story);merge.afterRightVersion=storyVersion(other);c.audit('stories_merged',merge.id);return merge
 }
}
