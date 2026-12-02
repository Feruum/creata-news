import { expect,test } from 'bun:test'
import { prepareViewEvent,completeViewEvent,viewEventKey } from './view-events'
function storage(){const data=new Map<string,string>();return{getItem:(key:string)=>data.get(key)||null,setItem:(key:string,value:string)=>{data.set(key,value)}}}
test('strict-mode remount and failed send reuse one event identity',()=>{
  const store=storage(),first=prepareViewEvent(store,'story-strict',()=> 'stable-first-id')
  const retry=prepareViewEvent(store,'story-strict',()=> 'must-not-be-used')
  expect(first).toEqual({eventId:'stable-first-id',delivered:false});expect(retry).toEqual(first)
  completeViewEvent(store,'story-strict',first.eventId)
  expect(prepareViewEvent(store,'story-strict',()=> 'also-not-used')).toEqual({eventId:'stable-first-id',delivered:true})
})
test('storage failures do not create new event ids within the same tab',()=>{
  const blocked={getItem:()=>{throw Error('blocked')},setItem:()=>{throw Error('blocked')}}
  expect(prepareViewEvent(blocked,'blocked-story',()=> 'fallback-id').eventId).toBe('fallback-id')
  expect(prepareViewEvent(blocked,'blocked-story',()=> 'wrong-id').eventId).toBe('fallback-id')
})

test('view identity is scoped to published revision, calendar day and actor',()=>{
 const input={id:'story-day',revision:2,locale:'en' as const,targetKind:'article' as const,actor:'reader-one'}
 const before=new Date('2026-11-30T18:59:59Z'),after=new Date('2026-11-30T19:00:00Z')
 const first=viewEventKey(input,before)
 expect(viewEventKey(input,new Date('2026-11-30T18:50:00Z'))).toBe(first)
 expect(viewEventKey(input,after)).not.toBe(first)
 expect(viewEventKey({...input,revision:3},before)).not.toBe(first)
 expect(viewEventKey({...input,actor:'anonymous'},before)).not.toBe(first)
})
