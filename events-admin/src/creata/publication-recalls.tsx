import {useState} from 'react'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import type {schemas,List} from '@creata/contracts'
import {useAdmin} from './hooks'
import {Button,ErrorPanel,Field,Loading,Modal} from './ui'

type Recall=schemas['PublicationRecallTask']
const copy = {
 ru:{title:'Отзыв внешних публикаций',pending:'Ожидает подтверждения',done:'Подтверждено',resolve:'Подтвердить результат',outcome:'Результат',choose:'Выберите результат',removed:'Удалено',corrected:'Исправлено',not_sent:'Не было отправлено',proof:'Доказательство (ссылка или запись оператора)',hint:'Подтвердите только после фактической проверки внешней копии. Этот экран не удаляет публикации в сторонних сервисах.',empty:'Нет задач отзыва.'},
 kk:{title:'Сыртқы жарияланымдарды қайтарып алу',pending:'Растау күтілуде',done:'Расталды',resolve:'Нәтижені растау',outcome:'Нәтиже',choose:'Нәтижені таңдаңыз',removed:'Жойылды',corrected:'Түзетілді',not_sent:'Жіберілмеді',proof:'Дәлел (сілтеме немесе оператор жазбасы)',hint:'Сыртқы көшірмені нақты тексергеннен кейін растаңыз. Бұл экран сыртқы қызметтерден жарияланымды жоймайды.',empty:'Қайтарып алу тапсырмалары жоқ.'},
 en:{title:'External publication recalls',pending:'Awaiting confirmation',done:'Confirmed',resolve:'Confirm outcome',outcome:'Outcome',choose:'Choose an outcome',removed:'Removed',corrected:'Corrected',not_sent:'Not sent',proof:'Evidence (link or operator record)',hint:'Confirm only after checking the external copy. This screen does not remove posts on external services.',empty:'No recall tasks.'},
}
export function PublicationRecalls(){
 const {api,locale,t,session}=useAdmin(),client=useQueryClient(),l=copy[locale]
 const enabled=!!session?.capabilities?.p0ReleaseMode
 const [selected,setSelected]=useState<Recall|null>(null),[outcome,setOutcome]=useState(''),[proof,setProof]=useState('')
 const query=useQuery({queryKey:['publication-recalls'],queryFn:()=>api<List<Recall>>('/admin/publication-recalls'),enabled,refetchInterval:30_000})
 const resolve=useMutation({mutationFn:()=>api<Recall>(`/admin/publication-recalls/${encodeURIComponent(selected!.id)}/resolve`,{method:'POST',body:JSON.stringify({outcome,proof:proof.trim()})}),onSuccess:()=>{setSelected(null);void client.invalidateQueries({queryKey:['publication-recalls']});void client.invalidateQueries({queryKey:['audit']})}})
 if(!enabled)return null
 return <section className='panel section-spacing'>
 <h2>{l.title} ({query.data?.items.filter(item=>item.status==='pending').length??'—'})</h2>
 <p>{l.hint}</p>{query.isPending?<Loading/>:query.error?<ErrorPanel error={query.error} retry={()=>void query.refetch()}/>:!query.data?.items.length?<p>{l.empty}</p>:<ul>
 {query.data.items.map(item=><li key={item.id}><strong>{item.provider} · v{item.revision}</strong> · {item.status==='pending'?l.pending:l.done}
 <p className='mono'>{item.articleId} / {item.deliveryId}</p><p>{item.reason}</p>
 {item.status==='pending'?<Button type='button' variant='secondary' onClick={()=>{resolve.reset();setOutcome('');setProof('');setSelected(item)}}>{l.resolve}</Button>:<p>{item.outcome?l[item.outcome]:l.done} · {item.resolvedAt}</p>}</li>)}</ul>}
 {selected&&<Modal title={l.resolve} onClose={()=>setSelected(null)}><form className='form-stack' onSubmit={event=>{event.preventDefault();resolve.mutate()}}>
 <p>{l.hint}</p><Field label={l.outcome}><select required value={outcome} onChange={event=>setOutcome(event.target.value)}><option value=''>{l.choose}</option>{(['removed','corrected','not_sent'] as const).map(x=><option value={x} key={x}>{l[x]}</option>)}</select></Field>
 <Field label={l.proof}><textarea required maxLength={4000} value={proof} onChange={event=>setProof(event.target.value)}/></Field>
 {resolve.error&&<ErrorPanel error={resolve.error}/>}<div className='form-actions'><Button variant='secondary' type='button' onClick={()=>setSelected(null)}>{t('cancel')}</Button><Button disabled={resolve.isPending||!proof.trim()||!outcome}>{l.resolve}</Button></div></form></Modal>}
 </section>
}
