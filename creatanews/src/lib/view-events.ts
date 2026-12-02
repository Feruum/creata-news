type EventIdentity={eventId:string;delivered:boolean}
type TabStorage=Pick<Storage,'getItem'|'setItem'>
const memory=new Map<string,EventIdentity>()
const keyFor=(articleId:string)=>`creata:view:${articleId}`
export function prepareViewEvent(storage:TabStorage|null,articleId:string,uuid=()=>crypto.randomUUID()):EventIdentity {
  const key=keyFor(articleId)
  try{const raw=storage?.getItem(key);if(raw){const value=JSON.parse(raw);if(typeof value.eventId==='string'&&value.eventId.length<=80&&typeof value.delivered==='boolean'){memory.set(key,value);return value}}}catch{}
  let value=memory.get(key)
  if(!value){value={eventId:uuid(),delivered:false};memory.set(key,value)}
  try{storage?.setItem(key,JSON.stringify(value))}catch{}
  return value
}
export function completeViewEvent(storage:TabStorage|null,articleId:string,eventId:string){const key=keyFor(articleId),current=memory.get(key);if(current?.eventId!==eventId)return;const value={eventId,delivered:true};memory.set(key,value);try{storage?.setItem(key,JSON.stringify(value))}catch{}}

// Identity is local to the tab and a calendar day in the editorial timezone.
// Call only on actual detail activation; no timer-generated midnight views.
const editorialDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'})
export function viewEventKey(input:{id:string;revision:number;locale:'ru'|'kk'|'en';targetKind:'article'|'graphic';actor:string},at=new Date()):string{
 return JSON.stringify(['v2',input.id,input.revision,input.locale,input.targetKind,input.actor,editorialDay.format(at)])
}
