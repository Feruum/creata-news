'use client'

import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowLeft,ArrowRight,Check,Compass,Plus,Rocket,Sparkles,X} from 'lucide-react'
import {useRouter} from 'next/navigation'
import type {Category,Locale,User} from '@/lib/models'
import {copy,localize,switchLocale} from '@/lib/i18n'
import {useAuth} from './auth-context'
import {groupInterestTopics,interestTopicLimit,selectInterestTopic,type InterestTopic} from './profile-interest-topics'
import {onboardingNameValid,onboardingPreferences,type OnboardingPreferences} from './profile-onboarding-preferences'
import styles from './profile-interests.module.css'

const labels={
  ru:{title:'Мои интересы',topics:'Что вам интересно?',topicsHint:'Выберите темы, за которыми хотите следить. Подстроим «Утро Creata» под вас.',stage:'На каком вы этапе?',stageHint:'Подскажите, что вам сейчас ближе.',count:'Выбрано',ecosystem:'Экосистема Creata',continue:'Продолжить',back:'Назад',save:'Сохранить интересы',skip:'Пропустить пока',cancel:'Отмена',edit:'Изменить интересы',empty:'Все темы',noCategories:'Темы пока недоступны.',step:'Шаг',of:'из',selected:'Ваши темы',descriptions:['Ищу идеи и узнаю новое','Пробую идеи и хочу начать','Развиваю продукт или проект']},
  kk:{title:'Менің қызығушылықтарым',topics:'Сізді не қызықтырады?',topicsHint:'Бақылағыңыз келетін тақырыптарды таңдаңыз. «Creata таңы» сізге бейімделеді.',stage:'Қай кезеңдесіз?',stageHint:'Қазір өзіңізге не жақын екенін айтыңыз.',count:'Таңдалды',ecosystem:'Creata экожүйесі',continue:'Жалғастыру',back:'Артқа',save:'Қызығушылықтарды сақтау',skip:'Әзірше өткізіп жіберу',cancel:'Бас тарту',edit:'Қызығушылықтарды өзгерту',empty:'Барлық тақырыптар',noCategories:'Тақырыптар әзірше қолжетімсіз.',step:'Қадам',of:'/',selected:'Сіздің тақырыптарыңыз',descriptions:['Идея іздеймін, жаңалық үйренемін','Идеяларды сынап, бастағым келеді','Өнімді немесе жобаны дамытып жүрмін']},
  en:{title:'My interests',topics:'What are you interested in?',topicsHint:'Choose the topics you want to follow. We’ll tailor Creata Morning to you.',stage:'Where are you right now?',stageHint:'Tell us what best describes your next step.',count:'Selected',ecosystem:'Creata ecosystem',continue:'Continue',back:'Back',save:'Save interests',skip:'Skip for now',cancel:'Cancel',edit:'Edit interests',empty:'All topics',noCategories:'Topics are currently unavailable.',step:'Step',of:'of',selected:'Your topics',descriptions:['Exploring ideas and learning','Testing ideas and getting started','Growing a product or project']},
} as const

const stages=[{id:'exploring',icon:Compass},{id:'trying',icon:Sparkles},{id:'building',icon:Rocket}] as const
const limit=interestTopicLimit
const limitHint={ru:'Достигнут лимит выбора. Снимите одну из выбранных тем, чтобы добавить другую.',kk:'Таңдау шегіне жеттіңіз. Басқа тақырып қосу үшін таңдалған тақырыптың бірін алып тастаңыз.',en:'Selection limit reached. Remove a selected topic to add another.'}
export type InterestPreferences=OnboardingPreferences

const identityCopy={
  ru:{heading:'Имя и язык',finish:'Готово',missingName:'Введите имя.',invalidName:'Сократите имя.'},
  kk:{heading:'Аты мен тілі',finish:'Дайын',missingName:'Атыңызды енгізіңіз.',invalidName:'Атыңызды қысқартыңыз.'},
  en:{heading:'Name and language',finish:'Finish',missingName:'Enter your name.',invalidName:'Use a shorter name.'},
} as const
const languageOptions=[{id:'ru',code:'RU',label:'Русский'},{id:'kk',code:'ҚАЗ',label:'Қазақша'},{id:'en',code:'EN',label:'English'}] as const
const welcome={ru:'Добро пожаловать в Creata',kk:'Creata-ға қош келдіңіз',en:'Welcome to Creata'}
const OnboardingContext=createContext<(() => void)|null>(null)

/** The reader's locale shell owns one dialog across every public route. */
export function InterestOnboardingProvider({locale,categories,children}:{locale:Locale;categories:Category[];children:ReactNode}){
  const {auth,loading,error,request,refresh}=useAuth()
  const router=useRouter()
  const user=auth.user
  const [requestedUser,setRequestedUser]=useState<string|null>(null)
  // Staff preview sessions should not be interrupted by reader onboarding.
  const firstRun=!!user&&user.roles.includes('reader')&&user.roles.every(role=>role==='reader')&&!user.interestsOnboarded
  const show=!!user&&!loading&&!error&&(firstRun||requestedUser===user.id)
  async function save(preferences:InterestPreferences){
    await request<User>('/account',{method:'PATCH',body:JSON.stringify(preferences)})
    await refresh()
    if(preferences.locale&&preferences.locale!==locale){const {pathname,search,hash}=window.location;router.replace(switchLocale(pathname+search+hash,preferences.locale))}
  }
  return <OnboardingContext.Provider value={()=>{if(user)setRequestedUser(user.id)}}>
    {children}
    {show&&<InterestDialog key={user.id} user={user} locale={locale} categories={categories} firstRun={firstRun} onSave={save} onClose={()=>setRequestedUser(null)}/>}
  </OnboardingContext.Provider>
}

export function ProfileInterests({user,locale,categories,disabled}:{user:User;locale:Locale;categories:Category[];disabled:boolean}){
  const t=labels[locale],common=copy[locale]
  const open=useContext(OnboardingContext)
  const selected=groupInterestTopics(categories).filter(category=>category.ids.some(id=>user.topics.includes(id)))
  return <section id='profile-interests' className={styles.panel} aria-labelledby='profile-interests-title'>
    <div className={styles.heading}>
      <div><h2 id='profile-interests-title'>{t.title}</h2><p>{common.stage}: {common[user.stage]}</p></div>
      <button type='button' className='button button-outline' onClick={()=>open?.()} disabled={disabled||!open}>{t.edit}</button>
    </div>
    <div className={styles.summary} aria-label={t.selected}>{selected.length?selected.map(category=><span key={category.id}>{localize(category.name,locale)}</span>):<span>{user.topics.length?t.noCategories:t.empty}</span>}</div>
  </section>
}

function InterestDialog({user,locale,categories,firstRun,onSave,onClose}:{user:User;locale:Locale;categories:Category[];firstRun:boolean;onSave:(preferences:InterestPreferences)=>Promise<void>;onClose:()=>void}){
  const [name,setName]=useState(user.name)
  const [preferredLocale,setPreferredLocale]=useState<Locale>(locale)
  const dialogLocale=firstRun?preferredLocale:locale
  const t=labels[dialogLocale],common=copy[dialogLocale],identity=identityCopy[dialogLocale]
  const [step,setStep]=useState<0|1|2>(firstRun?0:1)
  const stepNumber=firstRun?step+1:step,stepTotal=firstRun?3:2
  const validName=onboardingNameValid(name)
  const [topics,setTopics]=useState(user.topics)
  const [stage,setStage]=useState(user.stage)
  const [saving,setSaving]=useState(false)
  const [failed,setFailed]=useState(false)
  const pending=useRef(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const stepHeading=useRef<HTMLHeadingElement>(null)
  const scrollBody=useRef<HTMLDivElement>(null)
  const groups=groupInterestTopics(categories)
  const selectedCount=groups.filter(category=>category.ids.some(id=>topics.includes(id))).length
  const atLimit=groups.some(category=>!category.ids.some(id=>topics.includes(id))&&new Set([...topics,...category.ids]).size>limit)

  useEffect(()=>{
    const node=dialog.current
    if(!node)return
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null
    if(!node.open)node.showModal()
    stepHeading.current?.focus({preventScroll:true})
    return()=>{
      if(node.open)node.close()
      if(previous?.isConnected)previous.focus({preventScroll:true})
    }
  },[])

  function changeStep(next:0|1|2){
    setStep(next);setFailed(false)
    requestAnimationFrame(()=>{
      if(scrollBody.current)scrollBody.current.scrollTop=0
      stepHeading.current?.focus({preventScroll:true})
    })
  }

  async function finish(skip=false){
    if(pending.current)return
    pending.current=true;setSaving(true);setFailed(false)
    try{
      await onSave(onboardingPreferences(firstRun?{name,locale:preferredLocale}:undefined,{topics,stage},skip))
      onClose()
    }catch{setFailed(true)}finally{pending.current=false;setSaving(false)}
  }

  function dismiss(){
    if(pending.current)return
    if(firstRun)void finish(true)
    else onClose()
  }

  function topicTiles(items:InterestTopic[]){
    return <div className={styles.topics}>{items.map(category=>{
      const selected=category.ids.some(id=>topics.includes(id))
      const cannotAdd=!selected&&new Set([...topics,...category.ids]).size>limit
      return <label key={category.id} className={styles.topic}>
        <input type='checkbox' name='topics' value={category.id} checked={selected} disabled={saving||cannotAdd}
          onChange={event=>setTopics(current=>selectInterestTopic(current,category,event.target.checked))}/>
        <span>{localize(category.name,dialogLocale)}</span><span className={styles.indicator} aria-hidden='true'>{selected?<Check size={15}/>:<Plus size={15}/>}</span>
      </label>
    })}</div>
  }

  return <dialog ref={dialog} lang={dialogLocale} className={styles.dialog} aria-labelledby='interest-onboarding-title'
    onCancel={event=>{event.preventDefault();dismiss()}}>
    <header className={styles.dialogHeader}>
      <h2 id='interest-onboarding-title'>{firstRun?welcome[dialogLocale]:t.title}</h2>
      <div className={styles.headerActions}>
        <div className={styles.progress}><span>{t.step} {stepNumber} {t.of} {stepTotal}</span><div aria-hidden='true'>{Array.from({length:stepTotal},(_,index)=><i key={index} data-current={index<stepNumber}/>)}</div></div>
        <button type='button' className={styles.close} aria-label={common.close} disabled={saving} onClick={dismiss}><X size={20} aria-hidden='true'/></button>
      </div>
    </header>
    <div ref={scrollBody} className={styles.dialogBody}>
      <div className={styles.intro}>
        <h3 ref={stepHeading} tabIndex={-1}>{step===0?identity.heading:step===1?t.topics:t.stage}</h3>
        {step!==0&&<p>{step===1?t.topicsHint:t.stageHint}</p>}
      </div>
      {step===0?<div className={styles.identityFields}>
        <div className={styles.nameField}>
          <label htmlFor='onboarding-name'>{common.name}</label>
          <input id='onboarding-name' name='name' autoComplete='name' value={name} required maxLength={120} disabled={saving} aria-invalid={!validName} aria-describedby={!validName?'onboarding-name-error':undefined} onChange={event=>setName(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&validName){event.preventDefault();changeStep(1)}}}/>
          {!validName&&<p id='onboarding-name-error' className={styles.muted}>{name.trim()?identity.invalidName:identity.missingName}</p>}
        </div>
        <fieldset className={styles.fieldset}>
          <legend className={styles.languageLegend}>{common.language}</legend>
          <div className={styles.languageOptions}>{languageOptions.map(option=><label key={option.id} className={styles.languageOption}>
            <input type='radio' name='onboarding-locale' value={option.id} aria-label={option.label} checked={preferredLocale===option.id} disabled={saving} onChange={()=>setPreferredLocale(option.id)}/>
            <span className={styles.languageCode} aria-hidden='true'>{option.code}</span><span>{option.label}</span><span className={styles.indicator} aria-hidden='true'>{preferredLocale===option.id?<Check size={14}/>:null}</span>
          </label>)}</div>
        </fieldset>
      </div>:step===1?<fieldset className={styles.fieldset} aria-label={t.topics}>
        <div className={styles.count} aria-live='polite'>{t.count}: {selectedCount}</div>
        {groups.length?topicTiles(groups.filter(category=>!category.id.startsWith('eco-'))):<p className={styles.muted}>{t.noCategories}</p>}
        {groups.some(category=>category.id.startsWith('eco-'))&&<details className={styles.ecosystem}><summary>{t.ecosystem}</summary>{topicTiles(groups.filter(category=>category.id.startsWith('eco-')))}</details>}
        {atLimit&&<p className={styles.muted}>{limitHint[dialogLocale]}</p>}
      </fieldset>:<fieldset className={styles.fieldset} aria-label={t.stage}>
        <div className={styles.stages}>{stages.map(({id,icon:Icon},index)=><label key={id} className={styles.stage}>
          <input name='stage' type='radio' value={id} checked={stage===id} disabled={saving} onChange={()=>setStage(id)}/>
          <span className={styles.stageIcon}><Icon size={22} strokeWidth={1.7} aria-hidden='true'/></span>
          <span className={styles.stageText}><strong>{common[id]}</strong><span>{t.descriptions[index]}</span></span>
          <span className={styles.indicator} aria-hidden='true'>{stage===id?<Check size={15}/>:null}</span>
        </label>)}</div>
      </fieldset>}
    </div>
    {failed&&<p className={`inline-message error ${styles.dialogError}`} role='alert'>{common.operationFailed}</p>}
    <footer className={styles.actions}>
      <div className={styles.secondaryActions}>
        {(step===2||firstRun&&step===1)&&<button type='button' className='button button-outline' onClick={()=>changeStep(step===2?1:0)} disabled={saving}><ArrowLeft size={16} aria-hidden='true'/>{t.back}</button>}
        <button type='button' className={styles.skip} disabled={saving} onClick={dismiss}>{firstRun?t.skip:t.cancel}</button>
      </div>
      {step!==2?<button type='button' className='button button-accent' onClick={()=>changeStep(step===0?1:2)} disabled={saving||step===0&&!validName}>{t.continue}<ArrowRight size={17} aria-hidden='true'/></button>:<button type='button' className='button button-accent' onClick={()=>void finish()} disabled={saving}>{saving?common.saving:firstRun?identity.finish:t.save}<Check size={17} aria-hidden='true'/></button>}
    </footer>
  </dialog>
}
