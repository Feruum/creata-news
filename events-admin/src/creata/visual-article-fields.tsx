import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { articlePhotoLayout, htmlArticleSource, storyDevelopmentVisible, type MediaAsset } from '@creata/contracts'
import { BookOpenText, ChevronDown, Code2, Heading2, ImagePlus, Library, Pencil, Search, Trash2 } from 'lucide-react'
import { useAdmin } from './hooks'
import {applicationUrls} from './demo'
import { ArticleBodyField } from './article-body-field'
import { ArticleHtmlImport } from './article-html-import'
import { ArticleHtmlFrame } from '@creata/brand/article-html-frame'
import { ArticlePhotoFigure } from './article-photos'
import { Button, Empty, ErrorPanel, Field, Loading, Modal } from './ui'
import { tr } from './i18n'
import type { Article, List, Locale, Media } from './types'
import { coverFromAsset, coverSelectable, insertVisualHeading, insertVisualPhoto, parseVisualBody, removeVisualPhoto, replaceVisualBodyText, safeCoverUrl, editorialMediaPreviewURL, sourceOffset, type VisualBodyBlock } from './visual-article-model'
import './visual-article-fields.css'

const words = {
  ru: {visual:'Визуальный редактор',bodyMode:'Режим редактирования текста',source:'Исходный текст',editHint:'Нажмите на текст, чтобы редактировать',chooseCover:'Выбрать из медиатеки',editCover:'Настройки изображения',addCover:'Добавить обложку',coverHint:'Обложка будет показана перед текстом статьи.',rightsReview:'Требуется проверка прав',confirmRights:'Подтвердить проверку прав',incompleteRights:'Не указаны автор или права использования',pickTitle:'Выбрать обложку из медиатеки',useCover:'Выбрать обложку',selectedCover:'Текущая обложка',emptyMedia:'Подходящих изображений нет',moreImages:'Показать ещё',readOnly:'Просмотр статьи',noCover:'Без обложки',imageError:'Изображение недоступно'},
  kk: {visual:'Визуалды редактор',bodyMode:'Мәтінді өңдеу режимі',source:'Бастапқы мәтін',editHint:'Өңдеу үшін мәтінді басыңыз',chooseCover:'Медиатекадан таңдау',editCover:'Сурет баптаулары',addCover:'Мұқаба қосу',coverHint:'Мұқаба мақала мәтінінің алдында көрсетіледі.',rightsReview:'Құқықтарды тексеру қажет',confirmRights:'Құқықтар тексерілгенін растау',incompleteRights:'Автор немесе пайдалану құқықтары көрсетілмеген',pickTitle:'Медиатекадан мұқаба таңдау',useCover:'Мұқабаны таңдау',selectedCover:'Қазіргі мұқаба',emptyMedia:'Сәйкес суреттер жоқ',moreImages:'Тағы көрсету',readOnly:'Мақаланы қарау',noCover:'Мұқабасыз',imageError:'Сурет қолжетімсіз'},
  en: {visual:'Visual editor',bodyMode:'Body editing mode',source:'Source text',editHint:'Select any text to edit it',chooseCover:'Choose from library',editCover:'Image settings',addCover:'Add cover',coverHint:'The cover appears before the article text.',rightsReview:'Rights review required',confirmRights:'Confirm rights review',incompleteRights:'Image credit or usage rights are missing',pickTitle:'Choose a cover from the library',useCover:'Use as cover',selectedCover:'Current cover',emptyMedia:'No matching images',moreImages:'Show more',readOnly:'Article view',noCover:'No cover image',imageError:'Image unavailable'},
} as const

const photoCopy = {
  ru: {photo:'Фото', insert:'Вставить фото в текст', use:'Вставить фото', upload:'Загрузить фото', file:'Файл изображения', fromLibrary:'Из медиатеки', remove:'Удалить фото', more:'Ещё', replaceCover:'Заменить обложку', optionalSummary:'Краткое содержание (необязательно)', hint:'Поставьте курсор между абзацами или в абзаце, после которого будет фото.', tooLong:'Фото не помещается в текст. Выберите изображение меньшего размера.', stale:'Текст статьи изменился. Закройте окно и вставьте фото снова.', pending:'Фото загружено. Его можно вставить после проверки прав редактором.'},
  kk: {photo:'Сурет', insert:'Мәтінге сурет қосу', use:'Сурет қосу', upload:'Сурет жүктеу', file:'Сурет файлы', fromLibrary:'Медиатекадан', remove:'Суретті жою', more:'Тағы', replaceCover:'Мұқабаны ауыстыру', optionalSummary:'Қысқаша мазмұны (міндетті емес)', hint:'Курсорды абзацтардың арасына немесе сурет қойылатын абзацқа орналастырыңыз.', tooLong:'Сурет мәтінге сыймайды. Кішігірім суретті таңдаңыз.', stale:'Мақала мәтіні өзгерді. Терезені жауып, суретті қайта қосыңыз.', pending:'Сурет жүктелді. Редактор құқықтарды тексергеннен кейін оны қосуға болады.'},
  en: {photo:'Photo', insert:'Insert photo into text', use:'Insert photo', upload:'Upload photo', file:'Image file', fromLibrary:'From library', remove:'Remove photo', more:'More', replaceCover:'Replace cover', optionalSummary:'Summary (optional)', hint:'Place the cursor between paragraphs or in the paragraph the photo should follow.', tooLong:'The photo does not fit in the body. Choose a smaller image.', stale:'The article body changed. Close this window and insert the photo again.', pending:'Photo uploaded. You can insert it after an editor reviews the usage rights.'},
} as const

type TextKey='title'|'lead'|'body'|'summary'|'actions'
export type VisualArticleFieldsProps={
  article:Article
  language:Locale
  disabled:boolean
  onTextChange:(key:TextKey,value:string)=>void
  onMediaFocus?:()=>void
  onMediaChange:(media:Media)=>void
}

function ArticleTextarea({value, className='', ...props}:ComponentProps<'textarea'> & {value:string}) {
  const ref=useRef<HTMLTextAreaElement>(null)
  // Modern browsers use field-sizing. The fallback also grows wrapped lines
  // and responds to width changes instead of imposing a nested scroll area.
  useLayoutEffect(()=>{
    const input=ref.current
    if(!input||CSS.supports('field-sizing','content'))return
    const fit=()=>{input.style.height='auto';input.style.height=`${input.scrollHeight+2}px`}
    fit()
    const observer=new ResizeObserver(fit)
    if(input.parentElement)observer.observe(input.parentElement)
    return()=>observer.disconnect()
  },[value])
  return <textarea ref={ref} {...props} value={value} className={`visual-article-textarea ${className}`}/>
}

function VisualText({label,value,disabled,onChange,kind,placeholder}: {label:string;value:string;disabled:boolean;onChange:(value:string)=>void;kind:'title'|'lead'|'summary'|'actions';placeholder?:string}){
  return <label className={`visual-article-field visual-article-${kind}`}>
    <span className='visual-article-field-label'>{label}{!disabled&&<Pencil size={12} aria-hidden='true'/>}</span>
    <ArticleTextarea aria-label={label} value={value} disabled={disabled} placeholder={placeholder||label} onChange={event=>onChange(event.target.value)} rows={kind==='title'?1:2}/>
  </label>
}

function VisualBody({value,language,disabled,authorOnly,onChange}: {value:string;language:Locale;disabled:boolean;authorOnly:boolean;onChange:(value:string)=>void}){
  const {t,locale}=useAdmin(),w=words[locale],p=photoCopy[locale]
  const [showSource,setSourceMode]=useState(false),sourceMode=showSource&&!authorOnly
  const [photoPicker,setPhotoPicker]=useState<{body:string;caret:number;language:Locale}|null>(null)
  const html=htmlArticleSource(value)
  const blocks=useMemo(()=>html===null?parseVisualBody(value):[],[value,html])
  const lastCaret=useRef<number|null>(null),pendingHeading=useRef<number|null>(null),pendingPhoto=useRef<number|null>(null)
  const root=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{lastCaret.current=null;pendingHeading.current=null;pendingPhoto.current=null},[language])
  useLayoutEffect(()=>{
    if(pendingHeading.current===null||html!==null||sourceMode)return
    const input=root.current?.querySelector<HTMLTextAreaElement>(`[data-body-start="${pendingHeading.current}"][data-body-kind="heading"]`)
    if(input){input.focus();input.setSelectionRange(0,input.value.length);pendingHeading.current=null}
  },[value,sourceMode,html])
  useLayoutEffect(()=>{
    if(pendingPhoto.current===null||photoPicker||html!==null||sourceMode)return
    const start=pendingPhoto.current
    const frame=requestAnimationFrame(()=>{
      const input=root.current?.querySelector<HTMLTextAreaElement>(`[data-body-start="${start}"][data-body-kind="prose"]`)
      if(input){input.focus();input.setSelectionRange(0,0);pendingPhoto.current=null}
    })
    return()=>cancelAnimationFrame(frame)
  },[value,photoPicker,sourceMode,html])
  const trackCaret=(block:VisualBodyBlock,target:HTMLTextAreaElement)=>{
    const raw=block.text.replace(/\r\n/g,'\n')===target.value?block.text:/\r\n/.test(block.text)&&!/(?<!\r)\n/.test(block.text)?target.value.replace(/\n/g,'\r\n'):target.value
    lastCaret.current=block.kind==='heading'?block.end+(value.slice(block.end,block.end+2)==='\r\n'?2:value[block.end]==='\n'?1:0):block.start+block.prefix.length+sourceOffset(raw,target.selectionStart)
  }
  function insertHeading(){
    const result=insertVisualHeading(value,lastCaret.current??value.length,tr('subheading',language))
    pendingHeading.current=result.headingStart
    onChange(result.body)
  }
  const pickerStale=!!photoPicker&&(photoPicker.body!==value||photoPicker.language!==language)
  function insertPhoto(asset:MediaAsset) {
    if(disabled||!photoPicker||pickerStale||html!==null)return p.stale
    const media=coverSelectable(asset)?coverFromAsset(asset):null
    if(!media)return w.rightsReview
    const result=insertVisualPhoto(value,photoPicker.caret,{assetId:asset.id,...media})
    if(new TextEncoder().encode(result.body).length>200_000)return p.tooLong
    pendingPhoto.current=result.nextProseStart
    onChange(result.body)
  }
  const htmlImport=<ArticleHtmlImport key={language} value={value} language={language} disabled={disabled} onImport={body=>{lastCaret.current=null;pendingHeading.current=null;pendingPhoto.current=null;setSourceMode(false);onChange(body)}}/>
  let proseIndex=0,headingIndex=0
  return <div className='visual-body' ref={root}>
    <header className='visual-body-toolbar'>
      <span className='visual-article-field-label'>{t('body')}</span>
      <div className='visual-body-actions'>
        {html===null&&!sourceMode&&!disabled&&<>
          <Button type='button' variant='secondary' className='small' onClick={insertHeading}><Heading2 size={15} aria-hidden='true'/>{t('addSubheading')}</Button>
          <Button type='button' variant='secondary' className='small' title={p.hint} aria-label={p.insert} onClick={()=>setPhotoPicker({body:value,caret:lastCaret.current??value.length,language})}><ImagePlus size={15} aria-hidden='true'/>{p.photo}</Button>
        </>}
        {authorOnly&&html===null?<details className='visual-body-more'><summary>{p.more}<ChevronDown size={13} aria-hidden='true'/></summary>{htmlImport}</details>:htmlImport}
        {html===null&&!authorOnly&&<div className='visual-mode-switch' role='group' aria-label={w.bodyMode}>
          <button type='button' aria-pressed={!sourceMode} title={w.visual} onClick={()=>{lastCaret.current=null;setSourceMode(false)}}><BookOpenText size={15} aria-hidden='true'/><span>{w.visual}</span></button>
          <button type='button' aria-pressed={sourceMode} title={w.source} onClick={()=>{lastCaret.current=null;setSourceMode(true)}}><Code2 size={15} aria-hidden='true'/><span>{w.source}</span></button>
        </div>}
      </div>
    </header>
    {html!==null?<div className='visual-body-html'><ArticleHtmlFrame source={html} title={tr('body',language)} language={language}/></div>:sourceMode?<ArticleBodyField disabled={disabled} language={language} value={value} onChange={onChange}/>:<div className='visual-body-content'>
      {blocks.map((block,index)=>{
        if(block.kind==='photo'&&block.photo){
          const photo=block.photo
          return <div className='visual-body-block visual-body-photo' key={`photo-${index}`}>
            <figure className='article-photo'><CoverImage key={photo.url} src={photo.url} caption={photo.caption}/>
              <figcaption>{[photo.caption,photo.credit,photo.rights].filter(Boolean).join(' · ')}</figcaption>
            </figure>
            {!disabled&&<Button type='button' variant='ghost' className='small' aria-label={`${p.remove} · ${photo.caption||photo.credit}`} onClick={()=>{lastCaret.current=null;onChange(removeVisualPhoto(value,block))}}><Trash2 size={14} aria-hidden='true'/>{p.remove}</Button>}
          </div>
        }
        const heading=block.kind==='heading',label=heading?`${t('subheading')} ${++headingIndex}`:++proseIndex===1?t('body'):`${t('body')} · ${proseIndex}`
        return <div className={`visual-body-block visual-body-${block.kind}`} key={`${block.kind}-${index}`}>
          <ArticleTextarea aria-label={label} disabled={disabled} rows={heading?1:Math.max(2,Math.min(8,block.text.split('\n').length))} placeholder={heading?tr('subheading',language):tr('body',language)}
            value={block.text} data-body-start={block.start} data-body-kind={block.kind}
            onFocus={event=>trackCaret(block,event.currentTarget)} onSelect={event=>trackCaret(block,event.currentTarget)}
            onChange={event=>{trackCaret(block,event.currentTarget);onChange(replaceVisualBodyText(value,block,event.target.value))}}/>
        </div>
      })}
    </div>}
    {photoPicker&&<CoverLibrary purpose='inline' disabled={disabled||pickerStale} warning={pickerStale?p.stale:undefined} onChange={insertPhoto} onClose={()=>setPhotoPicker(null)}/>}
  </div>
}

function CoverImage({src,caption,priority=false}: {src:string;caption:string;priority?:boolean}) {
  const {locale}=useAdmin(),[failed,setFailed]=useState(false)
  if(failed)return <span className='visual-cover-empty'><ImagePlus size={28}/><span>{words[locale].imageError}</span></span>
  return <img src={editorialMediaPreviewURL(src,applicationUrls.web)} alt={caption} loading={priority?'eager':'lazy'} referrerPolicy='no-referrer' onError={()=>setFailed(true)}/>
}

function CoverLibrary({disabled,current,purpose='cover',warning,onChange,onClose}: {disabled:boolean;current?:string;purpose?:'cover'|'inline';warning?:string;onChange:(asset:MediaAsset)=>string|void;onClose:()=>void}){
  const {api,t,locale,session}=useAdmin(),w=words[locale],p=photoCopy[locale],client=useQueryClient()
  const canReview=!!session?.user?.roles.some(role=>['admin','chief_editor','editor'].includes(role))
  const canUpload=!!session?.user?.roles.some(role=>['chief_editor','editor','author'].includes(role))
  const inline=purpose==='inline'
  const [search,setSearch]=useState(''),[limit,setLimit]=useState(20)
  const [uploading,setUploading]=useState(false),[file,setFile]=useState<File|null>(null)
  const [credit,setCredit]=useState(''),[rights,setRights]=useState(''),[caption,setCaption]=useState('')
  const [notice,setNotice]=useState(''),[selectionError,setSelectionError]=useState('')
  const query=useQuery({queryKey:['media-library'],queryFn:()=>api<List<MediaAsset>>('/admin/media'),staleTime:0})
  const review=useMutation({mutationFn:(asset:MediaAsset)=>api<MediaAsset>(`/admin/media/${encodeURIComponent(asset.id)}`,{method:'PATCH',body:JSON.stringify({expectedRevision:asset.revision,confirmRights:true})}),onSuccess:asset=>{
    client.setQueryData<List<MediaAsset>>(['media-library'],data=>data?{...data,items:data.items.map(item=>item.id===asset.id?{...item,...asset}:item)}:data)
    void client.invalidateQueries({queryKey:['media-library']})
  }})
  function choose(asset:MediaAsset){
    if(disabled||!coverSelectable(asset))return
    const error=onChange(asset)
    if(error)setSelectionError(error)
    else onClose()
  }
  // Same rights-bearing multipart upload as the media-library page. Newly
  // uploaded assets must pass the same eligibility check as existing ones.
  const upload=useMutation({mutationFn:()=>{
    if(!file||!credit.trim()||!rights.trim())throw Error(t('uploadHint'))
    const body=new FormData()
    body.set('file',file);body.set('credit',credit.trim());body.set('rights',rights.trim());body.set('caption',caption.trim())
    return api<MediaAsset>('/admin/media',{method:'POST',body})
  },onSuccess:asset=>{
    client.setQueryData<List<MediaAsset>>(['media-library'],data=>({items:[asset,...(data?.items??[]).filter(item=>item.id!==asset.id)],total:(data?.total??data?.items.length??0)+1}))
    void client.invalidateQueries({queryKey:['media-library']})
    setUploading(false);setFile(null);setCaption('');setCredit('');setRights('')
    setSearch(asset.caption||asset.credit);setLimit(20)
    if(coverSelectable(asset))choose(asset)
    else setNotice(p.pending)
  }})
  const options=useMemo(()=>{
    const needle=search.trim().toLocaleLowerCase()
    return (query.data?.items??[]).flatMap(asset=>{
      const cover=coverFromAsset(asset)
      if(!cover)return []
      if(needle&&![asset.caption,asset.credit,asset.legacyPath,asset.url.startsWith('data:')?'':asset.url].join(' ').toLocaleLowerCase().includes(needle))return []
      return [{asset,cover}]
    })
  },[query.data,search])
  return <Modal title={inline?p.insert:w.pickTitle} onClose={onClose} closeDisabled={upload.isPending||review.isPending} wide>
    {warning&&<p className='callout' role='alert'>{warning}</p>}
    {selectionError&&<p className='callout' role='alert'>{selectionError}</p>}
    {uploading?<form className='form-stack visual-media-upload' onSubmit={event=>{event.preventDefault();if(!disabled&&!upload.isPending)upload.mutate()}}>
      <Field label={p.file}><input type='file' accept='image/jpeg,image/png,image/webp,image/gif' required disabled={disabled||upload.isPending} onChange={event=>setFile(event.target.files?.[0]??null)}/></Field>
      <Field label={t('caption')}><input value={caption} disabled={disabled||upload.isPending} onChange={event=>setCaption(event.target.value)}/></Field>
      <Field label={t('credit')}><input required value={credit} disabled={disabled||upload.isPending} onChange={event=>setCredit(event.target.value)}/></Field>
      <Field label={t('rights')} hint={t('rightsHint')}><input required value={rights} disabled={disabled||upload.isPending} onChange={event=>setRights(event.target.value)}/></Field>
      {upload.error&&<ErrorPanel error={upload.error}/>}
      <div className='form-actions'><Button variant='secondary' type='button' disabled={upload.isPending} onClick={()=>{setUploading(false);upload.reset();setFile(null)}}>{p.fromLibrary}</Button><Button disabled={disabled||upload.isPending||!file||!credit.trim()||!rights.trim()}>{upload.isPending?t('saving'):p.upload}</Button></div>
    </form>:<>
    {notice&&<p className='panel-description' role='status'>{notice}</p>}
    <div className='visual-media-toolbar'>
      <label className='visual-media-search'><Search size={16} aria-hidden='true'/><input type='search' aria-label={t('search')} placeholder={t('search')} value={search} onChange={event=>{setSearch(event.target.value);setLimit(20);setSelectionError('')}}/></label>
      {canUpload&&<Button type='button' disabled={disabled} onClick={()=>{setUploading(true);setSelectionError('');setNotice('')}}><ImagePlus size={16} aria-hidden='true'/>{p.upload}</Button>}
    </div>
    {review.error&&<ErrorPanel error={review.error} retry={()=>{review.reset();void query.refetch()}}/>}
    {query.isPending?<Loading/>:query.error?<ErrorPanel error={query.error} retry={()=>void query.refetch()}/>:options.length===0?<Empty title={w.emptyMedia}/>:<div className='visual-media-options'>
      {options.slice(0,limit).map(({asset,cover})=>{const complete=!!asset.credit?.trim()&&!!asset.rights?.trim(),selected=cover.url===current;return <article key={asset.id} className='visual-media-option' data-current={selected}>
        <span className='visual-media-image'><CoverImage key={cover.url} src={safeCoverUrl(cover.url)!} caption={cover.caption}/></span>
        <span className='visual-media-description'><strong>{cover.caption||cover.credit||asset.legacyPath||asset.id}</strong><span>{cover.credit}</span><span>{cover.rights}</span>{!complete?<span className='visual-media-review'>{w.incompleteRights}</span>:asset.needsRightsReview&&<span className='visual-media-review'>{w.rightsReview}</span>}</span>
        {asset.needsRightsReview&&complete&&canReview&&<Button type='button' variant='secondary' disabled={disabled||review.isPending} onClick={()=>review.mutate(asset)}>{w.confirmRights}</Button>}
        <Button type='button' variant={selected?'secondary':'primary'} disabled={disabled||review.isPending||!coverSelectable(asset)} aria-label={`${inline?p.use:selected?w.selectedCover:w.useCover} · ${cover.caption||asset.id}`} onClick={()=>choose(asset)}>{inline?p.use:selected?w.selectedCover:w.useCover}</Button>
      </article>})}
    </div>}
    {!query.error&&limit<options.length&&<Button variant='secondary' type='button' className='visual-media-more' onClick={()=>setLimit(value=>value+20)}>{w.moreImages}<ChevronDown size={16}/></Button>}
    </>}
  </Modal>
}

export function VisualArticleFields({article,language,disabled,onTextChange,onMediaFocus,onMediaChange}:VisualArticleFieldsProps){
  const {t,locale,session}=useAdmin(),w=words[locale],p=photoCopy[locale],text=(key:TextKey)=>article[key]?.[language]||''
  const roles=session?.user?.roles??[]
  const authorOnly=roles.includes('author')&&!roles.some(role=>['admin','chief_editor','editor'].includes(role))
  const {cover,inline}=articlePhotoLayout(article)
  const media=article.media?.url?article.media:undefined,src=media?safeCoverUrl(media.url):null
  const [libraryOpen,setLibraryOpen]=useState(false)
  return <section className='visual-article-canvas' data-testid='visual-article-canvas' lang={language} aria-label={disabled?w.readOnly:w.visual}>
    <VisualText label={t('title')} kind='title' value={text('title')} placeholder={tr('untitled',language)} disabled={disabled} onChange={value=>onTextChange('title',value)}/>
    <VisualText label={t('lead')} kind='lead' value={text('lead')} disabled={disabled} onChange={value=>onTextChange('lead',value)}/>
    <section className='visual-article-cover' data-empty={!media&&!cover} aria-label={t('cover')}>
      <div className='visual-cover-header'><span className='visual-article-field-label'>{t('cover')}{!media&&!cover&&<span className='visual-cover-empty-label'>· {w.noCover}</span>}</span>{!disabled&&<div className='visual-cover-actions'><Button type='button' variant='secondary' className='small' onClick={()=>setLibraryOpen(true)}><Library size={15} aria-hidden='true'/>{authorOnly?media||cover?p.replaceCover:w.addCover:w.chooseCover}</Button>{onMediaFocus&&!authorOnly&&<Button type='button' variant='ghost' className='small' onClick={onMediaFocus}><ImagePlus size={15} aria-hidden='true'/>{media||cover?w.editCover:w.addCover}</Button>}</div>}</div>
      {src&&media?<figure className='visual-cover-figure'><CoverImage key={src} src={src} caption={media.caption} priority/><figcaption>{[media.caption,media.credit,media.rights].filter(Boolean).join(' · ')}</figcaption></figure>:cover?<ArticlePhotoFigure photo={cover} language={language} priority/>:media?<div className='visual-cover-empty'><ImagePlus size={24} aria-hidden='true'/><strong>{w.imageError}</strong></div>:null}
    </section>
    {!authorOnly&&<VisualText label={t('summary')} kind='summary' value={text('summary')} disabled={disabled} onChange={value=>onTextChange('summary',value)}/>}
    <VisualBody value={text('body')} language={language} disabled={disabled} authorOnly={authorOnly} onChange={value=>onTextChange('body',value)}/>
    {authorOnly&&<details className='visual-article-optional'><summary>{p.optionalSummary}</summary><VisualText label={t('summary')} kind='summary' value={text('summary')} disabled={disabled} onChange={value=>onTextChange('summary',value)}/></details>}
    {inline.length>0&&<div className='visual-article-inline-photos'>{inline.map(photo=><ArticlePhotoFigure key={photo.url} photo={photo} language={language}/>)}</div>}
    {storyDevelopmentVisible&&<VisualText label={t('actions')} kind='actions' value={text('actions')} disabled={disabled} onChange={value=>onTextChange('actions',value)}/>}
    {libraryOpen&&<CoverLibrary current={media?.url} disabled={disabled} onChange={asset=>{const cover=coverFromAsset(asset);if(cover)onMediaChange(cover)}} onClose={()=>setLibraryOpen(false)}/>}
  </section>
}
