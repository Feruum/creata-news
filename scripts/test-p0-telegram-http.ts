// Executed only by TestP0TelegramHTTPFixture against its disposable API and
// a local Telegram protocol simulator. No external service is contacted.
import assert from 'node:assert/strict'
import {createBot} from '../telegram-bot/src/creata/bot'
import {ServiceAPI} from '../telegram-bot/src/creata/api'
import {deliverOne} from '../telegram-bot/src/creata/delivery'
const apiOrigin=process.env.CREATA_TEST_API_ORIGIN||''
const url=new URL(apiOrigin)
if(process.env.CREATA_ENV!=='test'||url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/')throw Error('P0 HTTP fixture requires a local disposable API')
const service=new ServiceAPI(apiOrigin,process.env.CREATA_BOT_SERVICE_TOKEN||'')
const channel='-1001234'
let sends=0
const transport=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(request){
 const method=new URL(request.url).pathname.split('/').pop()
 if(method==='getMe')return Response.json({ok:true,result:{id:12345,is_bot:true,first_name:'Local fixture',username:'creata_fixture_bot'}})
 if(method!=='sendMessage')return new Response('Unexpected Telegram method',{status:400})
 const data=await request.json() as {chat_id:string;text:string}
 assert.equal(String(data.chat_id),channel)
 assert.ok(data.text.includes('Утро Creata'))
 assert.ok(data.text.length<=3800)
 sends++
 return Response.json({ok:true,result:{message_id:42,date:Math.floor(Date.now()/1000),chat:{id:Number(channel),type:'channel'},text:data.text}})
}})
const bot=createBot('12345:local-fixture-token',service,'http://localhost:3002',{client:{apiRoot:`http://127.0.0.1:${transport.port}`}},true)
try{
 await bot.init()
 assert.equal((await deliverOne(bot,service,'p0-http-fixture',channel,true)).status,'sent')
 assert.equal(sends,1)
 assert.equal((await deliverOne(bot,service,'p0-http-fixture',channel,true)).status,'idle')
 assert.equal(sends,1)
 console.log('P0 Telegram HTTP fixture: one authorized RU message, positive receipt, no duplicate.')
}finally{await transport.stop(true)}
