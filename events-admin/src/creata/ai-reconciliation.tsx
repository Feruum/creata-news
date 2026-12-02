import {useState} from 'react'
import {useMutation,useQueryClient} from '@tanstack/react-query'
import type {Job} from './types'
import {useAdmin} from './hooks'
import {Button,ErrorPanel,Field} from './ui'

const labels={
 ru:{title:'Согласование платного вызова AI',hint:'Результат вызова неизвестен. Повтор запрещён, пока оператор не проверит фактическое списание у провайдера.',outcome:'Результат проверки',not_charged:'Подтверждено отсутствие списания',charged:'Списание подтверждено',proof:'Доказательство (запись или ссылка)',cost:'Фактическая стоимость, USD',input:'Входные токены',output:'Выходные токены',confirm:'Сохранить подтверждение'},
 kk:{title:'AI ақылы сұрауын растау',hint:'Сұрау нәтижесі белгісіз. Провайдердегі нақты төлем тексерілмейінше қайталауға болмайды.',outcome:'Тексеру нәтижесі',not_charged:'Төлем алынбағаны расталды',charged:'Төлем расталды',proof:'Дәлел (жазба немесе сілтеме)',cost:'Нақты құны, USD',input:'Кіріс токендері',output:'Шығыс токендері',confirm:'Растауды сақтау'},
 en:{title:'Reconcile paid AI request',hint:'The provider outcome is unknown. Retry is blocked until an operator verifies the actual charge.',outcome:'Verification outcome',not_charged:'Confirmed not charged',charged:'Charge confirmed',proof:'Evidence (record or link)',cost:'Actual cost, USD',input:'Input tokens',output:'Output tokens',confirm:'Save reconciliation'},
}
export function AIReconciliation({job,onSaved}:{job:Job;onSaved:(job:Job)=>void}){
 const {api,locale,session}=useAdmin(),l=labels[locale],client=useQueryClient()
 const [outcome,setOutcome]=useState<'charged'|'not_charged'>('not_charged'),[proof,setProof]=useState(''),[cost,setCost]=useState(''),[input,setInput]=useState(''),[output,setOutput]=useState('')
 const save=useMutation({mutationFn:()=>api<Job>(`/admin/jobs/${encodeURIComponent(job.id)}/reconcile-ai`,{method:'POST',body:JSON.stringify({reservationId:job.aiReservationId,outcome,proof:proof.trim(),...(outcome==='charged'?{actualCostUsd:Number(cost),inputTokens:Number(input),outputTokens:Number(output)}:{})})}),onSuccess:result=>{onSaved(result);void client.invalidateQueries({queryKey:['jobs']});void client.invalidateQueries({queryKey:['analytics']})}})
 if(!job.requiresAIReconciliation||!job.aiReservationId||!session?.user?.roles.includes('admin'))return null
 return <section className='panel section-spacing'><h3>{l.title}</h3><p className='callout'>{l.hint}</p><p className='mono'>{job.aiReservationId}</p><form className='form-stack' onSubmit={e=>{e.preventDefault();save.mutate()}}>
 <Field label={l.outcome}><select value={outcome} onChange={e=>setOutcome(e.target.value as typeof outcome)}><option value='not_charged'>{l.not_charged}</option><option value='charged'>{l.charged}</option></select></Field>
 {outcome==='charged'&&<div className='form-grid'><Field label={l.cost}><input type='number' min='0' step='any' required value={cost} onChange={e=>setCost(e.target.value)}/></Field><Field label={l.input}><input type='number' min='0' step='1' required value={input} onChange={e=>setInput(e.target.value)}/></Field><Field label={l.output}><input type='number' min='0' step='1' required value={output} onChange={e=>setOutput(e.target.value)}/></Field></div>}
 <Field label={l.proof}><textarea maxLength={4000} required value={proof} onChange={e=>setProof(e.target.value)}/></Field>{save.error&&<ErrorPanel error={save.error}/>}<Button disabled={save.isPending||!proof.trim()||(outcome==='charged'&&[cost,input,output].some(v=>v===''))}>{l.confirm}</Button>
 </form></section>
}
