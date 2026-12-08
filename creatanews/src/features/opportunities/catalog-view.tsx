import Link from 'next/link'
import type {Locale,Opportunity} from '@/lib/models'
import {copy,localePath,localize} from '@/lib/i18n'
import {regionLabel} from '@/lib/topics'
import {StateMessage} from '@/components/state-message'
import {opportunityType} from './opportunity-copy'
import {DeadlineNavigator} from './deadline-navigator'

type Filters={type?:string;country?:string;q?:string}
const labels={
  ru:{noMatches:'По выбранным фильтрам ничего не найдено',hint:'Измените или сбросьте фильтры, чтобы увидеть другие возможности.',clear:'Сбросить фильтры',apply:'Применить фильтры'},
  kk:{noMatches:'Таңдалған сүзгілер бойынша ештеңе табылмады',hint:'Басқа мүмкіндіктерді көру үшін сүзгілерді өзгертіңіз немесе тазалаңыз.',clear:'Сүзгілерді тазалау',apply:'Сүзгілерді қолдану'},
  en:{noMatches:'No opportunities match your filters',hint:'Change or clear the filters to see other opportunities.',clear:'Clear filters',apply:'Apply filters'},
}

export function OpportunityCatalog({locale,data,filters={},error=false,initialNow=Date.now()}:{
  locale:Locale;data:Opportunity[];filters?:Filters;error?:boolean;initialNow?:number
}){
  const t=copy[locale],text=labels[locale]
  const approved=data.filter(item=>item.status==='approved')
  const types=[...new Set(approved.map(item=>item.type).filter(Boolean))]
  const countries=[...new Set(approved.map(item=>item.country).filter(Boolean))]
  // Keep the exact stored/query value. Two imported spellings can translate
  // to the same visible country name but still represent distinct filters.
  if(filters.country&&!countries.includes(filters.country))countries.unshift(filters.country)
  const countryLabels=countries.map(value=>({value,label:regionLabel(value,locale)}))
  const labelCounts=new Map<string,number>()
  for(const {label} of countryLabels)labelCounts.set(label,(labelCounts.get(label)||0)+1)
  const active=Boolean(filters.type||filters.country||filters.q)
  const query=filters.q?.toLocaleLowerCase()
  const items=approved.filter(item=>
    (!filters.type||item.type===filters.type)&&
    (!filters.country||item.country===filters.country)&&
    (!query||`${localize(item.title,locale)} ${localize(item.description,locale)} ${item.organization}`.toLocaleLowerCase().includes(query)))

  return <section className='listing-section opportunity-catalog'>
    <div className='page-heading'><p className='eyebrow'>Creata News / {t.action}</p><h1>{t.opportunities}</h1><p>{t.opportunityEmptyText}</p></div>
    <form className='listing-toolbar' key={JSON.stringify([filters.type,filters.country,filters.q])}>
      <label className='sr-only' htmlFor='opp-type'>{t.type}</label>
      <select name='type' id='opp-type' defaultValue={filters.type||''}>
        <option value=''>{t.allTypes}</option>
        {filters.type&&!types.includes(filters.type)&&<option value={filters.type}>{opportunityType(filters.type,locale)}</option>}
        {types.map(type=><option key={type} value={type}>{opportunityType(type,locale)}</option>)}
      </select>
      <label className='sr-only' htmlFor='opp-country'>{t.country}</label>
      <select name='country' id='opp-country' defaultValue={filters.country||''}>
        <option value=''>{t.allRegions}</option>
        {countryLabels.map(({value,label})=><option key={value} value={value}>{(labelCounts.get(label)||0)>1?`${label} · ${value}`:label}</option>)}
      </select>
      {filters.q&&<input type='hidden' name='q' value={filters.q}/>}
      <button type='submit' className='button button-outline'>{text.apply}</button>
      {active&&<Link className='button button-outline' href={localePath(locale,'/opportunities')}>{text.clear}</Link>}
    </form>
    {error?<StateMessage locale={locale} error/>
      :items.length?<DeadlineNavigator items={items} locale={locale} initialNow={initialNow}/>
      :approved.length&&active?<StateMessage locale={locale} title={text.noMatches} text={text.hint}/>
      :<StateMessage locale={locale} title={t.opportunityEmpty} text={t.opportunityEmptyText}/>}
  </section>
}
