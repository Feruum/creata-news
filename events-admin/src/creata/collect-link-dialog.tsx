import { useId, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useAdmin, useCategories } from './hooks'
import { validateSource } from './domain'
import { CategoryChecks } from './category-checks'
import { Button, ErrorPanel, Field, Modal } from './ui'
import type { Locale } from './types'

export function CollectLinkDialog({onClose}:{onClose:()=>void}) {
 const {api,t,locale,toast}=useAdmin(),client=useQueryClient(),categories=useCategories()
 const [url,setUrl]=useState(''),[lang,setLang]=useState<Locale>(locale),[topics,setTopics]=useState<string[]>([])
 const [error,setError]=useState<ReturnType<typeof validateSource>>(null)
 const input=useRef<HTMLInputElement>(null),errorId=useId()
 const validate=()=>validateSource({name:'manual',type:'website',url,intervalMinutes:15})
 const mutation=useMutation({
  mutationFn:()=>api('/admin/bank/collect',{method:'POST',body:JSON.stringify({url,locale:lang,topics})}),
  onSuccess:()=>{void client.invalidateQueries({queryKey:['bank']});toast(t('sourceQueued'));onClose()},
 })
 const close=()=>{if(!mutation.isPending)onClose()}

 return <Modal fixedActions title={t('submitLink')} onClose={close} closeDisabled={mutation.isPending}>
  <form className='modal-form' onSubmit={event=>{
   event.preventDefault()
   if(mutation.isPending)return
   const issue=validate()
   setError(issue)
   if(issue){input.current?.focus();input.current?.scrollIntoView({block:'nearest'});return}
   mutation.mutate()
  }}>
   <div className='modal-fields form-stack'>
    <p className='panel-description'>{t('submitLinkHelp')}</p>
    <Field label={t('url')}><input ref={input} required type='url' value={url} disabled={mutation.isPending}
      aria-invalid={error?true:undefined} aria-describedby={error?errorId:undefined}
      onInvalid={()=>setError(validate()??'invalidUrl')}
      onChange={e=>{setUrl(e.target.value);setError(null)}} placeholder='https://example.com/story'/></Field>
    <Field label={t('language')}><select value={lang} disabled={mutation.isPending} onChange={e=>setLang(e.target.value as Locale)}><option value='ru'>RU</option><option value='kk'>ҚАЗ</option><option value='en'>EN</option></select></Field>
    <div className='field'><span>{t('topic')}</span><CategoryChecks label={t('topic')} items={categories.data?.items??[]} selectedIds={topics}
      onToggle={id=>setTopics(v=>v.includes(id)?v.filter(x=>x!==id):[...v,id])} disabled={mutation.isPending}/></div>
   </div>
   <div className='form-actions'>
    {error&&<p id={errorId} className='form-error source-form-validation' role='alert'>{t(error)}</p>}
    {mutation.error&&<ErrorPanel error={mutation.error}/>}
    <Button type='button' variant='secondary' onClick={close} disabled={mutation.isPending}>{t('cancel')}</Button>
    <Button disabled={mutation.isPending}>{t('submitLink')}</Button>
   </div>
  </form>
 </Modal>
}
