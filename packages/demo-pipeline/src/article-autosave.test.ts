import { expect, test } from 'bun:test'
import type { Article } from '@creata/contracts'
import { createPipelineDemo } from './index'

const text = (value: string) => ({ ru: value, kk: value, en: value })
const published: Article = { id:'published', slug:'published', authorId:'author', categoryId:'ai', layer:'world', title:text('Published'), lead:text('Lead'), body:text('Body'), summary:text('Brief'), actions:text('Actions'), sources:[], tags:[], reviewNotes:[], region:'KZ', status:'published', revision:1, createdAt:'2026-11-30T00:00:00Z', updatedAt:'2026-11-30T00:00:00Z', publishedAt:'2026-11-30T00:00:00Z' }
const setup=()=>createPipelineDemo({articles:[published],categories:[{id:'ai',slug:'ai',name:text('AI')}],opportunities:[]},new Map(),()=>Date.parse('2026-11-30T10:00:00Z'))
const input = (method:string,body:unknown) => ({method,body:JSON.stringify(body)})

test('autosave preserves an unsubmitted draft and review; manual workflow actions are explicit', async()=>{
 const demo=setup()
 const article=await demo.request<Article>('/admin/articles',input('POST',{title:text('Draft'),body:text('Body'),categoryId:'ai'}))
 const path=`/admin/articles/${article.id}`
 const saved=await demo.request<Article>(path,input('PATCH',{expectedRevision:1,autosave:true,body:text('Autosave')}))
 expect(saved).toMatchObject({status:'new',revision:2,body:text('Autosave')})
 await expect(demo.request(path,input('PATCH',{expectedRevision:1,autosave:true,body:text('Stale')}))).rejects.toMatchObject({status:409})
 await expect(demo.request(path,input('PATCH',{expectedRevision:2,autosave:'true'}))).rejects.toMatchObject({status:400})
 await demo.request(`${path}/actions`,input('POST',{action:'submit',expectedRevision:2}))
 const reviewed=await demo.request<Article>(path,input('PATCH',{expectedRevision:2,autosave:true,body:text('Updated review')}))
 expect(reviewed).toMatchObject({status:'review',revision:3})
 await demo.request(`${path}/actions`,input('POST',{action:'approve',expectedRevision:3}))
 await expect(demo.request(path,input('PATCH',{expectedRevision:3,autosave:true,body:text('Unsafe')}))).rejects.toMatchObject({status:409})
 await demo.request(`${path}/actions`,input('POST',{action:'schedule',expectedRevision:3,scheduledAt:'2026-12-01T00:00:00Z'}))
 await expect(demo.request(path,input('PATCH',{expectedRevision:3,autosave:true}))).rejects.toMatchObject({status:409})
 expect(await demo.request(path)).toMatchObject({status:'scheduled',approvedRevision:3,scheduledAt:'2026-12-01T00:00:00.000Z'})
 await expect(demo.request('/admin/articles/published',input('PATCH',{expectedRevision:1,autosave:true}))).rejects.toMatchObject({status:409})
})

test('autosave cannot supersede an active Hermes draft; manual takeover still can', async()=>{
 const demo=setup()
 const bank=await demo.request<{items:{id:string}[]}>('/admin/bank')
 const article=await demo.request<Article>(`/admin/bank/${bank.items[0].id}/draft`,input('POST',{}))
 const path=`/admin/articles/${article.id}`
 expect(article.status).toBe('writing')
 await expect(demo.request(path,input('PATCH',{expectedRevision:article.revision,autosave:true,body:text('Unsafe')}))).rejects.toMatchObject({status:409})
 const saved=await demo.request<Article>(path,input('PATCH',{expectedRevision:article.revision,body:text('Explicit manual takeover')}))
 expect(saved.revision).toBe(article.revision+1)
})
