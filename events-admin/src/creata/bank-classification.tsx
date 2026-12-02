import {useState} from 'react'
import {useMutation,useQueryClient} from '@tanstack/react-query'
import {useAdmin,useCategories} from './hooks'
import {localized} from './domain'
import {Button,ErrorPanel,Field} from './ui'
import type {Story} from './types'

const labels={
 ru:{title:'Классификация истории',save:'Сохранить классификацию',manual:'Проверено редактором',reload:'Обновить историю'},
 kk:{title:'Материал санаты',save:'Санатты сақтау',manual:'Редактор тексерді',reload:'Материалды жаңарту'},
 en:{title:'Story classification',save:'Save classification',manual:'Manually classified',reload:'Reload story'},
}
export function BankClassification({story,onSaved,onReload}:{story:Story;onSaved:(story:Story)=>void;onReload:()=>void}){
 const {session,locale,t,api}=useAdmin(),user=session?.user,l=labels[locale],categories=useCategories(),client=useQueryClient()
 const [category,setCategory]=useState(story.categoryId??''),[region,setRegion]=useState(story.region??'')
 const allowed=Boolean(user&&(user.roles.includes('admin')||user.roles.includes('chief_editor')||(user.roles.includes('editor')&&user.verticals.includes(story.categoryId??''))))
 const allowedCategories=categories.data?.items.filter(item=>user?.roles.includes('admin')||user?.roles.includes('chief_editor')||user?.verticals.includes(item.id))??[]
 const save=useMutation({mutationFn:()=>api<Story>(`/admin/bank/${encodeURIComponent(story.id)}/classification`,{method:'PATCH',body:JSON.stringify({categoryId:category,region:region.trim(),expectedUpdatedAt:story.updatedAt||story.createdAt})}),onSuccess:item=>{void client.invalidateQueries({queryKey:['bank']});onSaved(item)}})
 if(!allowed||story.articleId||story.graphicId||story.mergedInto||story.linkedArticleIds?.length)return null
 return <form className='form-stack' onSubmit={event=>{event.preventDefault();save.mutate()}}>
  <h3>{l.title}</h3>
  {story.classificationSource==='manual'&&<small>{l.manual}</small>}
  <Field label={t('topic')}><select required value={category} onChange={event=>setCategory(event.target.value)}>
   <option value=''>—</option>{allowedCategories.map(item=><option key={item.id} value={item.id}>{localized(item.name,locale)}</option>)}
  </select></Field>
  <Field label={t('region')}><input required maxLength={100} value={region} onChange={event=>setRegion(event.target.value)}/></Field>
  {save.error&&<ErrorPanel error={save.error} retry={onReload}/>}
  <Button type='submit' variant='secondary' disabled={save.isPending||!region.trim()||!category}>{l.save}</Button>
 </form>
}
