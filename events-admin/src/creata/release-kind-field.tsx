import { useAdmin } from './hooks'
import { Field } from './ui'

const labels = {
 ru:{label:'Тип изменения',choose:'Выберите тип',ordinary:'Обычное изменение',mandatory:'Обязательный отзыв (права, согласие, опасная ошибка)',substantial:'Существенное исправление',hint:'Обязательный отзыв снимает затронутые выпуски; внешние копии требуют отдельной проверки.'},
 kk:{label:'Өзгеріс түрі',choose:'Түрін таңдаңыз',ordinary:'Қалыпты өзгеріс',mandatory:'Міндетті қайтарып алу (құқық, келісім, қауіпті қате)',substantial:'Елеулі түзету',hint:'Міндетті қайтарып алу тиісті шығарылымдарды алып тастайды; сыртқы көшірмелер бөлек тексеріледі.'},
 en:{label:'Change type',choose:'Choose a type',ordinary:'Ordinary change',mandatory:'Mandatory recall (rights, consent, dangerous error)',substantial:'Substantial correction',hint:'Mandatory recall withdraws affected issues; external copies require separate confirmation.'},
}
export function ReleaseKindField({visible,withdrawal,value,onChange}:{visible:boolean;withdrawal:boolean;value:string;onChange:(value:string)=>void}) {
 const {locale}=useAdmin(), l=labels[locale]
 if(!visible)return null
 return <Field label={l.label} hint={withdrawal?l.hint:undefined}>
  <select required value={value} onChange={event=>onChange(event.target.value)}>
   <option value=''>{l.choose}</option>
   <option value='ordinary'>{l.ordinary}</option>
   {withdrawal?<option value='mandatory'>{l.mandatory}</option>:<option value='substantial'>{l.substantial}</option>}
  </select>
 </Field>
}
