import { expect, test } from 'bun:test'
import type { User } from '@creata/contracts'
import { createDemoRequest } from './browser'

const fixture=new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPwdvkAAAJdAYC2xi5rAAAAAElFTkSuQmCC','base64'))
const storage=()=>{const values=new Map<string,string>();return{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)}}}
const upload=(bytes:Uint8Array=fixture,type='image/png')=>{const form=new FormData();form.set('file',new File([new Uint8Array(bytes)],'profile.png',{type}));return {method:'POST',body:form}}

test('profile avatar and banner persist in the browser demo, independently and without becoming editable by account PATCH',async()=>{
 const store=storage(),request=createDemoRequest(store)
 const uploaded=await request<User>('/account/profile-media/avatar',upload())
 expect(uploaded.avatarUrl).toMatch(/^data:image\/png;base64,/)
 const banner=await request<User>('/account/profile-media/banner',upload())
 expect(banner.bannerUrl).toMatch(/^data:image\/png;base64,/)
 const restarted=createDemoRequest(store)
 expect(await restarted('/auth/me')).toMatchObject({user:{avatarUrl:uploaded.avatarUrl,bannerUrl:banner.bannerUrl}})
 await restarted('/account',{method:'PATCH',body:JSON.stringify({name:'Founder',avatarUrl:'https://external.example/profile.png'})})
 expect(await restarted('/auth/me')).toMatchObject({user:{name:'Founder',avatarUrl:uploaded.avatarUrl}})
 const removed=await restarted<User>('/account/profile-media/avatar',{method:'DELETE'})
 expect(removed.avatarUrl).toBeUndefined()
 expect(removed.bannerUrl).toBe(banner.bannerUrl)
 await restarted('/auth/logout',{method:'POST'})
 await expect(restarted('/account/profile-media/banner',upload())).rejects.toMatchObject({status:401})
 expect(await createDemoRequest(storage())('/auth/me')).toMatchObject({user:{id:'demo-reader'}})
})

test('demo profile upload rejects invalid files and only supports the two profile slots',async()=>{
 const request=createDemoRequest(storage())
 await expect(request('/account/profile-media/avatar',upload(new Uint8Array([1,2,3])))).rejects.toMatchObject({status:400})
 await expect(request('/account/profile-media/banner',upload(fixture,'image/svg+xml'))).rejects.toMatchObject({status:400})
 await expect(request('/account/profile-media/other',upload())).rejects.toMatchObject({status:404})
 const oversized=new Uint8Array(fixture)
 new DataView(oversized.buffer).setUint32(16,4097)
 await expect(request('/account/profile-media/banner',upload(oversized))).rejects.toMatchObject({status:400})
 await expect(request('/account/profile-media/avatar',upload(new Uint8Array(2*1024*1024+1)))).rejects.toMatchObject({status:413})
})

test('a full browser store does not replace an existing profile image',async()=>{
 const original=storage()
 let full=false
 const request=createDemoRequest({getItem:original.getItem,setItem:(key,value)=>{if(full)throw new Error('QuotaExceededError');original.setItem(key,value)}})
 const prior=await request<User>('/account/profile-media/avatar',upload())
 full=true
 await expect(request('/account/profile-media/banner',upload())).rejects.toMatchObject({status:507})
 expect(await request('/account')).toEqual(prior)
})
