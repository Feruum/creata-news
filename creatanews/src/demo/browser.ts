import {ApiError,storyDevelopmentVisible,type LaunchComment,type User} from '@creata/contracts'
import source from './reader-data.json'
import { prepareProfileMedia, profileMediaSlot, updateProfileMedia } from './profile-media'
import {followedStoryRequest,type FollowedStoryState} from '@creata/demo-pipeline'
import {createDemoPipeline} from './pipeline'
type Store=Pick<Storage,'getItem'|'setItem'>
type Comment=LaunchComment&{clientId:string}
type State=FollowedStoryState&{user:User;loggedOut:boolean;articles:string[];opportunities:string[];votes:string[];comments:Comment[]}
const key='creata:demo:v1',memory=new Map<string,string>()
const fallback:Store={getItem:key=>memory.get(key)??null,setItem:(key,value)=>{memory.set(key,value)}}
function browserStore():Store{try{const storage=window.localStorage;storage.getItem(key);return storage}catch{return fallback}}
function initial():State{return{user:{id:'demo-reader',name:'Creata demo reader',locale:'ru',stage:'exploring',topics:['ai','creative'],interestsOnboarded:true,frequency:'daily',paused:false,roles:['reader'],verticals:[],telegramLinked:false},loggedOut:false,articles:[],opportunities:[],followedStoryIds:[],seenStoryUpdateIds:{},votes:[],comments:[]}}
function unavailable(status=404,message='Demo resource not found'):never{throw new ApiError(status,message,'demo_only')}
export function createDemoRequest(customStorage?:Store,storyEnabled=storyDevelopmentVisible){
 const storage=customStorage??browserStore()
 // A store can switch to memory on its first failed read. Keep that fallback
 // local to this adapter, so a fresh adapter can retry recovered storage.
 let engine:ReturnType<typeof createDemoPipeline>|undefined
 const getPipeline=()=>{
  if(!engine){
   const pending=createDemoPipeline(storage,storyEnabled);engine=pending
   void pending.catch(()=>{if(engine===pending)engine=undefined})
  }
  return engine
 }
 return async function request<T=unknown>(path:string,init:RequestInit={}):Promise<T>{
  const url=new URL(path,'https://creata.demo'),parts=url.pathname.split('/').filter(Boolean),method=(init.method||'GET').toUpperCase()
  let body
  try{body=typeof init.body==='string'?JSON.parse(init.body):{}}catch{return unavailable(400,'Invalid JSON request')}
  const readState=()=>{let next=initial();try{const saved=JSON.parse(storage.getItem(key)||'null');if(saved?.user&&Array.isArray(saved.articles)&&Array.isArray(saved.opportunities)&&Array.isArray(saved.votes)&&Array.isArray(saved.comments))next={...next,...saved,followedStoryIds:Array.isArray(saved.followedStoryIds)?saved.followedStoryIds:[]}}catch{};next.user={...next.user,roles:['reader'],verticals:[],telegramLinked:false};return next}
  let state=readState()
  if(parts[0]==='account'&&state.loggedOut)return unavailable(401,'Open the demo profile first')
  const needsPipeline=parts[0]==='public'&&parts[1]==='launches'&&parts[3]==='comments'||
   parts[0]==='account'&&(['launch-submissions','launches'].includes(parts[1])||parts[1]==='saved'&&method!=='DELETE'||parts[1]==='followed-stories'&&storyEnabled)
  const pipeline=needsPipeline?await getPipeline():undefined
  if(init.signal?.aborted)throw new DOMException('Aborted','AbortError')
  if(needsPipeline)state=readState() // The lazy chunk may have loaded during logout or another account edit.
  const save=()=>storage.setItem(key,JSON.stringify(state))
  let result:unknown
  if(url.pathname==='/auth/me')result={user:state.loggedOut?null:state.user,providers:{google:false,telegram:false},devAuth:false}
  else if(url.pathname==='/auth/logout'&&method==='POST'){state.loggedOut=true;save();result={ok:true}}
  else if(url.pathname==='/auth/demo-login'&&method==='POST'){state.loggedOut=false;save();result={ok:true}}
  else if(parts[0]==='public'&&parts[1]==='launches'&&parts[3]==='comments'){
   const launch=pipeline!.getSnapshot().launches.find(item=>item.slug===parts[2]);if(!launch)return unavailable()
   const items=state.comments.filter(item=>item.launchId===launch.id),offset=Math.max(0,Number(url.searchParams.get('offset'))||0)
   result={items:items.slice(offset,offset+20),total:items.length}
  }else{
   if(parts[0]!=='account')return unavailable()
   if(state.loggedOut)return unavailable(401,'Open the demo profile first')
   if(url.pathname==='/account'&&method==='GET')result=state.user
   else if(url.pathname==='/account'&&method==='PATCH'){
    if(body.interestsOnboarded!==undefined&&typeof body.interestsOnboarded!=='boolean')return unavailable(400,'interestsOnboarded must be a boolean')
    if(body.name!==undefined&&(typeof body.name!=='string'||!body.name.trim()||body.name.length>120))return unavailable(400,'Enter a name')
    if(body.name!==undefined)state.user.name=body.name.trim()
    if(['ru','kk','en'].includes(body.locale))state.user.locale=body.locale
    if(['exploring','trying','building'].includes(body.stage))state.user.stage=body.stage
    if(['daily','weekly'].includes(body.frequency))state.user.frequency=body.frequency
    if(typeof body.paused==='boolean')state.user.paused=body.paused
    if(typeof body.interestsOnboarded==='boolean')state.user.interestsOnboarded=body.interestsOnboarded
    if(Array.isArray(body.topics))state.user.topics=body.topics.filter((id:unknown)=>source.categories.some(category=>category.id===id))
    save();result=state.user
   }else if(parts[1]==='profile-media'&&parts.length===3){
    const slot=profileMediaSlot(parts[2])
    let image:string|undefined
    if(method==='POST'){
     image=await prepareProfileMedia(slot,init.body)
     // File reading is asynchronous. Re-read the browser account before mutating.
     if(init.signal?.aborted)throw new DOMException('Aborted','AbortError')
     state=readState()
     if(state.loggedOut)return unavailable(401,'Open the demo profile first')
    }else if(method!=='DELETE')return unavailable()
    state.user=updateProfileMedia(state.user,slot,image)
    try{save()}catch{throw new ApiError(507,'Browser storage is full; choose a smaller image','demo_only')}
    result=state.user
   }else if(url.pathname==='/account/saved'&&method==='GET'){
    const articles=pipeline!.getPublishedArticles().filter(item=>state.articles.includes(item.id))
    const opportunities=pipeline!.getSnapshot().opportunities.filter(item=>item.status==='approved'&&state.opportunities.includes(item.id))
    const unavailableOpportunities=state.opportunities.filter(id=>!opportunities.some(item=>item.id===id)).map(id=>({id,status:'unavailable'}))
    result={articles,opportunities,unavailableOpportunities}
   }
   else if(parts[1]==='saved'&&parts.length===4&&['POST','DELETE'].includes(method)){
    const type=parts[2],id=decodeURIComponent(parts[3]);if(type!=='article'&&type!=='opportunity')return unavailable()
    const field=type==='article'?'articles':'opportunities'
    if(method==='POST'){
     const items=type==='article'?pipeline!.getPublishedArticles():pipeline!.getSnapshot().opportunities.filter(item=>item.status==='approved')
     if(!items.some(item=>item.id===id))return unavailable()
     state[field]=[...new Set([...state[field],id])]
    }else state[field]=state[field].filter(item=>item!==id) // DELETE removes the save, even if its publication is gone.
    save();result={ok:true}
   }else if(parts[1]==='followed-stories'){
    if(!storyEnabled)return unavailable()
    result=followedStoryRequest(pipeline!.getPublishedArticles(),state,method,parts.slice(2).map(decodeURIComponent),body)
    if(method!=='GET')save()
   }else if(parts[1]==='launch-submissions')return pipeline!.requestReaderLaunchSubmissions<T>(path,init)
   else if(url.pathname==='/account/launch-votes')result={items:state.votes}
   else if(parts[1]==='launches'){
    const launch=pipeline!.getSnapshot().launches.find(item=>item.id===parts[2]);if(!launch)return unavailable()
    if(parts[3]==='vote'&&method==='POST'){
     state.votes=body.voted?[...new Set([...state.votes,launch.id])]:state.votes.filter(id=>id!==launch.id);save()
     result={voted:state.votes.includes(launch.id),votes:(launch.votes||0)+(state.votes.includes(launch.id)?1:0)}
    }else if(parts[3]==='comments'&&method==='POST'){
     if(typeof body.body!=='string'||!body.body.trim()||body.body.length>2000||typeof body.clientId!=='string')return unavailable(400,'Enter a comment')
     const existing=state.comments.find(item=>item.launchId===launch.id&&item.clientId===body.clientId)
     const comment=existing||{id:crypto.randomUUID(),launchId:launch.id,authorName:state.user.name,body:body.body.trim(),createdAt:new Date().toISOString(),canDelete:true,clientId:body.clientId}
     if(!existing)state.comments.push(comment);save();result=comment
    }else if(parts[3]==='comments'&&parts[4]&&method==='DELETE'){state.comments=state.comments.filter(item=>item.id!==parts[4]||item.launchId!==launch.id);save();result={ok:true}}
    else return unavailable()
   }else return unavailable(403,'External services are disabled in the frontend demo')
  }
  return structuredClone(result) as T
 }
}
