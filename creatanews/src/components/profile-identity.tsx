'use client'

import Image from 'next/image'
import {useRef,useState,type ChangeEvent} from 'react'
import {Camera,ImagePlus,Rocket,Trash2,UserRound} from 'lucide-react'
import type {Locale,User} from '@/lib/models'
import {copy} from '@/lib/i18n'
import {useAuth} from './auth-context'
import {prepareProfileImage,profileImageAccept,ProfileImageError,profileMediaSrc,type ProfileMediaSlot} from './profile-media'
import styles from './profile.module.css'

const identityCopy={
  ru:{profile:'Личный профиль',avatar:'Фото профиля',banner:'Обложка профиля',changeAvatar:'Изменить фото профиля',chooseAvatar:'Выбрать фото профиля',changeBanner:'Изменить обложку',addBanner:'Добавить обложку',removeAvatar:'Удалить фото профиля',removeBanner:'Удалить обложку',uploadAvatar:'Загружаем фото профиля…',uploadBanner:'Загружаем обложку…',removeBusy:'Удаляем изображение…',avatarSaved:'Фото профиля обновлено',bannerSaved:'Обложка обновлена',avatarRemoved:'Фото профиля удалено',bannerRemoved:'Обложка удалена',invalidType:'Выберите изображение JPG, PNG или WebP.',invalidImage:'Не удалось обработать изображение. Попробуйте другое фото.',tooLarge:'Изображение слишком большое. Выберите файл до 24 МБ.',launch:'Запустить стартап',review:'Публикация после проверки редакцией.'},
  kk:{profile:'Жеке профиль',avatar:'Профиль фотосы',banner:'Профиль мұқабасы',changeAvatar:'Профиль фотосын өзгерту',chooseAvatar:'Профиль фотосын таңдау',changeBanner:'Мұқабаны өзгерту',addBanner:'Мұқаба қосу',removeAvatar:'Профиль фотосын жою',removeBanner:'Мұқабаны жою',uploadAvatar:'Профиль фотосы жүктелуде…',uploadBanner:'Мұқаба жүктелуде…',removeBusy:'Сурет жойылуда…',avatarSaved:'Профиль фотосы жаңартылды',bannerSaved:'Мұқаба жаңартылды',avatarRemoved:'Профиль фотосы жойылды',bannerRemoved:'Мұқаба жойылды',invalidType:'JPG, PNG немесе WebP суретін таңдаңыз.',invalidImage:'Суретті өңдеу мүмкін болмады. Басқа суретті таңдаңыз.',tooLarge:'Сурет тым үлкен. 24 МБ-қа дейінгі файлды таңдаңыз.',launch:'Стартапты іске қосу',review:'Редакция тексергеннен кейін жарияланады.'},
  en:{profile:'Personal profile',avatar:'Profile photo',banner:'Profile cover',changeAvatar:'Change profile photo',chooseAvatar:'Choose profile photo',changeBanner:'Change cover',addBanner:'Add cover',removeAvatar:'Remove profile photo',removeBanner:'Remove cover',uploadAvatar:'Uploading profile photo…',uploadBanner:'Uploading cover…',removeBusy:'Removing image…',avatarSaved:'Profile photo updated',bannerSaved:'Cover updated',avatarRemoved:'Profile photo removed',bannerRemoved:'Cover removed',invalidType:'Choose a JPG, PNG or WebP image.',invalidImage:'Could not process this image. Choose another photo.',tooLarge:'The image is too large. Choose a file up to 24 MB.',launch:'Launch a startup',review:'Published after editorial review.'},
} satisfies Record<Locale,Record<string,string>>

function ProfileMediaImage({src,alt,avatar=false,onError}:{src:string;alt:string;avatar?:boolean;onError:()=>void}){
  return <Image src={src} alt={alt} fill unoptimized sizes={avatar?'128px':'(max-width: 760px) 100vw, 1080px'} className={avatar?styles.avatarImage:styles.coverImage} onError={onError}/>
}

export function ProfileIdentity({user,locale,disabled,onBusyChange,onLaunch}:{user:User;locale:Locale;disabled:boolean;onBusyChange:(busy:boolean)=>void;onLaunch:()=>void}){
  const {request,refresh,demo}=useAuth()
  const t=identityCopy[locale]
  const avatarInput=useRef<HTMLInputElement>(null),bannerInput=useRef<HTMLInputElement>(null)
  const avatarEdit=useRef<HTMLButtonElement>(null),bannerEdit=useRef<HTMLButtonElement>(null)
  const [busy,setBusy]=useState<{slot:ProfileMediaSlot;remove:boolean}|null>(null)
  const [preview,setPreview]=useState<{slot:ProfileMediaSlot;url:string}|null>(null)
  const [feedback,setFeedback]=useState<{error:boolean;message:string}|null>(null)
  const [failedAvatar,setFailedAvatar]=useState('')
  const [failedBanner,setFailedBanner]=useState('')
  const storedAvatar=profileMediaSrc('avatar',user.avatarUrl,demo),storedBanner=profileMediaSrc('banner',user.bannerUrl,demo)
  const avatar=preview?.slot==='avatar'?preview.url:storedAvatar
  const banner=preview?.slot==='banner'?preview.url:storedBanner
  const initials=user.name.trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]??'').join('').toLocaleUpperCase(locale)
  const blocked=disabled||busy!==null

  async function changeMedia(slot:ProfileMediaSlot,file?:File){
    if(blocked)return
    setBusy({slot,remove:!file});onBusyChange(true);setFeedback(null)
    let previewUrl:string|undefined
    let removed=false
    try{
      const endpoint=`/account/profile-media/${slot}`
      if(file){
        const prepared=await prepareProfileImage(slot,file)
        previewUrl=URL.createObjectURL(prepared)
        setPreview({slot,url:previewUrl})
        const body=new FormData()
        body.set('file',prepared)
        await request<User>(endpoint,{method:'POST',body})
      }else await request<User>(endpoint,{method:'DELETE'})
      await refresh()
      removed=!file
      setFeedback({error:false,message:slot==='avatar'?(file?t.avatarSaved:t.avatarRemoved):(file?t.bannerSaved:t.bannerRemoved)})
    }catch(error){
      const message=error instanceof ProfileImageError?(error.issue==='invalid-type'?t.invalidType:error.issue==='file-too-large'?t.tooLarge:t.invalidImage):copy[locale].operationFailed
      setFeedback({error:true,message})
    }finally{
      setPreview(null)
      if(previewUrl)URL.revokeObjectURL(previewUrl)
      setBusy(null);onBusyChange(false)
      if(removed)requestAnimationFrame(()=>(slot==='avatar'?avatarEdit:bannerEdit).current?.focus())
    }
  }

  function select(slot:ProfileMediaSlot,event:ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0]
    event.target.value=''
    if(file)void changeMedia(slot,file)
  }

  return <header className={styles.identity}>
    <div className={styles.cover}>
      {banner&&banner!==failedBanner?<ProfileMediaImage src={banner} alt={t.banner} onError={()=>setFailedBanner(banner)}/>:<button className={`${styles.defaultCover} ${styles.coverPicker}`} type='button' aria-label={t.addBanner} title={t.addBanner} disabled={blocked} onClick={()=>bannerInput.current?.click()}/>}
      <div className={styles.coverActions}>
        <button ref={bannerEdit} className={styles.mediaButton} type='button' onClick={()=>bannerInput.current?.click()} disabled={blocked}>
          <ImagePlus size={17} aria-hidden='true'/><span>{t.changeBanner}</span>
        </button>
        {storedBanner&&<button className={styles.mediaIcon} type='button' aria-label={t.removeBanner} title={t.removeBanner} onClick={()=>void changeMedia('banner')} disabled={blocked}>
          <Trash2 size={17} aria-hidden='true'/>
        </button>}
      </div>
      <input id='profile-banner-input' ref={bannerInput} type='file' accept={profileImageAccept} aria-label={t.changeBanner} onChange={event=>select('banner',event)} hidden disabled={blocked}/>
    </div>
    <div className={styles.identityBody}>
      <div className={styles.identityPerson}>
        <div className={styles.avatarShell}>
          <button className={styles.avatar} type='button' aria-label={t.chooseAvatar} title={t.chooseAvatar} disabled={blocked} onClick={()=>avatarInput.current?.click()}>
            {avatar&&avatar!==failedAvatar?<ProfileMediaImage src={avatar} alt={t.avatar} avatar onError={()=>setFailedAvatar(avatar)}/>:<span aria-hidden='true'>{initials||<UserRound size={44}/>}</span>}
          </button>
          <button ref={avatarEdit} className={styles.avatarEdit} type='button' aria-label={t.changeAvatar} title={t.changeAvatar} onClick={()=>avatarInput.current?.click()} disabled={blocked}>
            <Camera size={19} aria-hidden='true'/>
          </button>
          <input id='profile-avatar-input' ref={avatarInput} type='file' accept={profileImageAccept} aria-label={t.changeAvatar} onChange={event=>select('avatar',event)} hidden disabled={blocked}/>
        </div>
        <div className={styles.identityName}>
          <p>{t.profile}</p>
          <h1 id='profile-heading'>{user.name}</h1>
          {storedAvatar&&<button type='button' className={styles.removeAvatar} onClick={()=>void changeMedia('avatar')} disabled={blocked}><Trash2 size={14} aria-hidden='true'/>{t.removeAvatar}</button>}
        </div>
      </div>
      <div className={styles.identityLaunch}>
        <button className='button button-accent' type='button' onClick={onLaunch}><Rocket size={17} aria-hidden='true'/>{t.launch}</button>
        <p>{t.review}</p>
      </div>
    </div>
    {(busy||feedback)&&<div className={styles.mediaFeedback}>
      {busy?<p className='inline-message' role='status'>{busy.remove?t.removeBusy:busy.slot==='avatar'?t.uploadAvatar:t.uploadBanner}</p>:feedback&&<p className={`inline-message${feedback.error?' error':''}`} role={feedback.error?'alert':'status'}>{feedback.message}</p>}
    </div>}
  </header>
}
