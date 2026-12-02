import type {Opportunity} from '@/lib/models'
type DeadlineItem=Pick<Opportunity,'deadline'|'deadlineTimezone'|'status'|'verifiedAt'>
const fallbackZone='Asia/Qyzylorda'

function calendarKey(deadline:string,zone?:string){
 const date=new Date(deadline)
 const parts=(timeZone:string)=>new Intl.DateTimeFormat('en-CA-u-ca-gregory-nu-latn',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date)
 let fields
 try{fields=parts(zone||fallbackZone)}catch{fields=parts(fallbackZone)}
 const part=(type:Intl.DateTimeFormatPartTypes)=>fields.find(field=>field.type===type)!.value
 return `${part('year')}-${part('month')}-${part('day')}`
}

/** Group by the announced local calendar date, with actual instants ordering each group. */
export function groupUpcomingDeadlines<T extends DeadlineItem>(items:readonly T[],now:number){
 const groups=new Map<string,{key:string;items:T[]}>()
 const upcoming=items.filter(item=>item.status==='approved'&&Number.isFinite(Date.parse(item.deadline))&&Date.parse(item.deadline)>now&&(!item.verifiedAt||Date.parse(item.verifiedAt)+7*86400000>now))
  .sort((a,b)=>Date.parse(a.deadline)-Date.parse(b.deadline))
 for(const item of upcoming){
  const key=calendarKey(item.deadline,item.deadlineTimezone)
  const group=groups.get(key)
  if(group)group.items.push(item)
  else groups.set(key,{key,items:[item]})
 }
 return [...groups.values()].sort((a,b)=>a.key.localeCompare(b.key))
}
