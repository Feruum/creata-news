import {expect,test} from 'bun:test'
import {ServiceAPI} from './api'
import {createBot} from './bot'
import {deliverOne} from './delivery'

const botInfo={id:12345,is_bot:true as const,first_name:'Fixture',username:'fixture_test_bot',can_join_groups:false,can_read_all_group_messages:false,supports_inline_queries:false,can_connect_to_business:false,has_main_web_app:false,has_topics_enabled:false,allows_users_to_create_topics:false,can_manage_bots:false,supports_join_request_queries:false}
const fixtureDraft={id:'fixture-delivery',chatId:'-1001234',text:'One fixture message',links:[],leaseToken:'fixture-lease',authorizeRequired:true,editionRevision:1}
function fixture(options:{deny?:boolean;text?:string;failure?:unknown;completionFails?:boolean;legacy?:boolean}={}){
 const calls:string[]=[],bodies:unknown[]=[]
 class API extends ServiceAPI{
  override async request<T>(path:string,body?:unknown):Promise<T>{
   calls.push(path);bodies.push(body)
   if(path.endsWith('/claim'))return {delivery:{...fixtureDraft,authorizeRequired:!options.legacy,text:options.text??fixtureDraft.text}} as T
   if(path.endsWith('/authorize')&&options.deny)throw new Error('Edition no longer current')
   if(path.endsWith('/complete')&&options.completionFails)throw new Error('Receipt API unavailable')
   return {ok:true} as T
  }
 }
 const api=new API('http://localhost','fixture-token')
 const bot=createBot('12345:fixture-token',api,'http://localhost',{botInfo},true)
 bot.api.config.use(async(_prev,method)=>{calls.push(method);if(options.failure)throw options.failure;return {ok:true,result:{message_id:42}} as never})
 return {api,bot,calls,bodies}
}
test('the P0 worker authorizes immediately before the sole transport handoff',async()=>{
 const f=fixture();expect((await deliverOne(f.bot,f.api,'fixture','-1001234')).status).toBe('sent')
 expect(f.calls).toEqual(['/internal/deliveries/claim','/internal/deliveries/fixture-delivery/authorize','sendMessage','/internal/deliveries/fixture-delivery/complete'])
 expect(f.bodies.at(-1)).toEqual({leaseToken:'fixture-lease',messageId:'42'})
})
test('authorization denial or oversized versioned delivery never contacts Telegram',async()=>{
 for(const opt of [{deny:true},{text:'x'.repeat(3801)}]){
  const f=fixture(opt);await expect(deliverOne(f.bot,f.api,'fixture','-1001234')).rejects.toThrow()
  expect(f.calls).not.toContain('sendMessage')
 }
})
test('confirmed transport with lost local receipt is never classified as a retry',async()=>{
 const f=fixture({completionFails:true})
 await expect(deliverOne(f.bot,f.api,'fixture','-1001234')).rejects.toThrow()
 expect(f.calls.filter(c=>c==='sendMessage')).toHaveLength(1)
 expect(f.calls.some(c=>c.endsWith('/fail'))).toBe(false)
})
test('a P0 worker refuses a legacy delivery lacking authorization flag',async()=>{
 const f=fixture({legacy:true});await expect(deliverOne(f.bot,f.api,'fixture','-1001234',true)).rejects.toThrow()
 expect(f.calls).not.toContain('sendMessage')
})
