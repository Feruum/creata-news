import {InlineKeyboard,type Bot} from 'grammy'
import type {Delivery} from '@creata/contracts'
import type {ServiceAPI} from './api'
import {deliveryFailure,p0DeliveryFailure,splitMessage} from './digest'

export async function deliverOne(bot:Bot,api:ServiceAPI,workerId='creata-telegram',onlyChannel='',p0Mode=false){
 const{delivery}=await api.request<{delivery:Delivery|null}>('/internal/deliveries/claim',{workerId})
 if(!delivery)return {status:'idle' as const}
 if(onlyChannel&&delivery.chatId!==onlyChannel)throw new Error('Delivery is outside the configured Telegram channel')
 const versioned=delivery.authorizeRequired===true
 if(p0Mode&&!versioned)throw new Error('P0 worker refuses an unversioned delivery')
 const endpoint='/internal/deliveries/'+encodeURIComponent(delivery.id)
 const lease={leaseToken:delivery.leaseToken}
 if(versioned){
  if(!/^-100\d+$/.test(delivery.chatId)||!delivery.editionRevision||!delivery.text||delivery.text.length>3800)throw new Error('P0 delivery must contain one bounded channel message')
  const keyboard=new InlineKeyboard()
  for(const link of delivery.links||[])keyboard.url(link.label,link.url).row()
  // Never send when authorization is rejected, times out, or has an
  // ambiguous response. The one-use lease will expire conservatively.
  const authorization=await api.request<{ok:boolean}>(endpoint+'/authorize',lease)
  if(authorization.ok!==true)throw new Error('P0 delivery authorization not confirmed')
  let messageId:number
  try{
   const message=await bot.api.sendMessage(delivery.chatId,delivery.text,{link_preview_options:{is_disabled:true},...(delivery.links?.length?{reply_markup:keyboard}:{})})
   messageId=message.message_id
  }catch(error){
   await api.request(endpoint+'/fail',{...lease,...p0DeliveryFailure(error)})
   return {status:'failed' as const,id:delivery.id}
  }
  // A lost receipt is NOT a failed transport. Leave the authorized lease
  // unresolved; only a positive provider receipt can finalize it.
  if(!Number.isSafeInteger(messageId)||messageId<=0)throw new Error('Telegram returned no valid message receipt')
  await api.request(endpoint+'/complete',{...lease,messageId:String(messageId)})
  return {status:'sent' as const,id:delivery.id}
 }
 let sent=0,lastMessage=0
 try{
  const keyboard=new InlineKeyboard();for(const link of delivery.links||[])keyboard.url(link.label,link.url).row()
  const parts=splitMessage(delivery.text)
  for(let i=0;i<parts.length;i++){const result=await bot.api.sendMessage(delivery.chatId,parts[i],{link_preview_options:{is_disabled:true},...(i===parts.length-1&&delivery.links?.length?{reply_markup:keyboard}:{})});sent++;lastMessage=result.message_id}
  await api.request(endpoint+'/complete',{...lease,messageId:String(lastMessage)})
  return {status:'sent' as const,id:delivery.id}
 }catch(error){await api.request(endpoint+'/fail',{...lease,...deliveryFailure(error,sent)});return {status:'failed' as const,id:delivery.id}}
}
