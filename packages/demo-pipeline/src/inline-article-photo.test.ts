import { expect, test } from 'bun:test'
import type { Article, MediaAsset } from '@creata/contracts'
import { createPipelineDemo } from './index'

const text=(value:string)=>({ru:value,kk:value,en:value})
const input=(method:string,body:unknown)=>({method,body:JSON.stringify(body)})

test('demo inline photos obey rights approval and are retained as referenced assets',async()=>{
 const demo=createPipelineDemo({articles:[],categories:[{id:'ai',slug:'ai',name:text('AI')}],opportunities:[]},new Map())
 const form=new FormData()
 form.set('file',new File(['image fixture'],'park.png',{type:'image/png'}));form.set('caption','Park');form.set('credit','Photographer');form.set('rights','Permission')
 const media=await demo.request<MediaAsset>('/admin/media',{method:'POST',body:form})
 const photo={assetId:media.id,url:media.url,caption:media.caption??'',credit:media.credit,rights:media.rights}
 const body=text(`First\n<!--creata-inline-photo:v1 ${JSON.stringify(photo)}-->\nSecond`)
 await demo.request('/auth/dev-login',input('POST',{role:'author'}))
 const draft=await demo.request<Article>('/admin/articles',input('POST',{title:text('Draft'),body:text('Copy'),categoryId:'ai'}))
 const path='/admin/articles/'+draft.id
 const patch=input('PATCH',{expectedRevision:1,autosave:true,body})
 await expect(demo.request(path,patch)).rejects.toMatchObject({status:400})
 await expect(demo.request('/admin/media/'+media.id,input('PATCH',{expectedRevision:media.revision,confirmRights:true}))).rejects.toMatchObject({status:403})
 await demo.request('/auth/dev-login',input('POST',{role:'chief_editor'}))
 await demo.request('/admin/media/'+media.id,input('PATCH',{expectedRevision:media.revision,confirmRights:true}))
 await demo.request('/auth/dev-login',input('POST',{role:'author'}))
 expect(await demo.request(path,patch)).toMatchObject({body,revision:2})
 const library=await demo.request<{items:MediaAsset[]}>('/admin/media')
 expect(library.items.find(asset=>asset.id===media.id)?.references).toContainEqual({kind:'article',id:draft.id})
 await demo.request('/auth/dev-login',input('POST',{role:'chief_editor'}))
 await expect(demo.request('/admin/media/'+media.id,input('DELETE',{expectedRevision:media.revision+1}))).rejects.toMatchObject({status:409})

 // Correct library metadata without invalidating the existing article.
 await demo.request('/admin/media/'+media.id,input('PATCH',{expectedRevision:media.revision+1,caption:'Corrected park caption',credit:'Corrected credit'}))
 await demo.request('/auth/dev-login',input('POST',{role:'author'}))
 await expect(demo.request('/admin/articles',input('POST',{title:text('New draft'),body,categoryId:'ai'}))).rejects.toMatchObject({status:400})
 const wrong={...photo,caption:'Different caption'}
 const modified=text(`First\n<!--creata-inline-photo:v1 ${JSON.stringify(wrong)}-->\nSecond`)
 await expect(demo.request(path,input('PATCH',{expectedRevision:2,autosave:true,body:modified}))).rejects.toMatchObject({status:400})
 const edited=text(body.ru.replace('First','Edited first'))
 expect(await demo.request(path,input('PATCH',{expectedRevision:2,autosave:true,body:edited}))).toMatchObject({body:edited,revision:3})
 await demo.request('/auth/dev-login',input('POST',{role:'chief_editor'}))
 await demo.request(path+'/actions',input('POST',{expectedRevision:3,action:'approve'}))
 await demo.request(path+'/actions',input('POST',{expectedRevision:3,action:'publish'}))
 expect(await demo.request('/public/articles/'+draft.slug)).toMatchObject({body:edited})
})
