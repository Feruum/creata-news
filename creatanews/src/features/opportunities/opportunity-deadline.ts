import type {Locale,Opportunity} from '@/lib/models'
import {formatDate} from '@/lib/i18n'

export function opportunityDeadline(item:Pick<Opportunity,'deadline'|'deadlineTimezone'>,locale:Locale){
 const date=new Date(item.deadline)
 if(item.deadlineTimezone&&Number.isFinite(date.valueOf())){
  try{
   // ICU/CLDR locale coverage differs between server and browser (notably kk).
   // Use the shared deterministic localized date, numeric Gregorian clock parts
   // and the verified source timezone instead of ICU's localized date style.
   const clock=new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn',{timeZone:item.deadlineTimezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date)
   const hour=clock.find(part=>part.type==='hour')!.value
   const minute=clock.find(part=>part.type==='minute')!.value
   return formatDate(item.deadline,locale,false,true,item.deadlineTimezone)+`, ${hour}:${minute} · ${item.deadlineTimezone}`
  }catch{/* legacy invalid metadata */}
 }
 return formatDate(item.deadline,locale,false,false)
}
