import {expect,test} from 'bun:test'
import type {User} from '@creata/contracts'
import {createDemoRequest} from './browser'

test('demo onboarding completion persists without resetting topics or stage',async()=>{
  const data=new Map<string,string>()
  const store={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value)}}
  const request=createDemoRequest(store)
  await request('/account',{method:'PATCH',body:JSON.stringify({interestsOnboarded:false})})
  const prior=await request<User>('/account')
  await request('/account',{method:'PATCH',body:JSON.stringify({interestsOnboarded:true})})
  expect(await createDemoRequest(store)('/account')).toEqual({...prior,interestsOnboarded:true})
  await expect(request('/account',{method:'PATCH',body:JSON.stringify({interestsOnboarded:'true'})})).rejects.toMatchObject({status:400})
})
